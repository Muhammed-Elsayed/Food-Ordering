const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { setup } = require('./app-harness.cjs');

test('an attempt is stored in Redis for 10 minutes and taken by the callback', async () => {
  const app = setup();
  const flow = await app.login();
  const key = `oauth:${flow.state}`;
  assert.deepEqual(app.redis.keys(), [key]);
  assert.equal(app.redis.ttl(key), 600);
  const attempt = JSON.parse(app.redis.get(key));
  assert.deepEqual(Object.keys(attempt).sort(), ['browserBinding', 'codeVerifier', 'nonce']);
  assert.equal(`oauth_browser=${attempt.browserBinding}`, flow.cookie);
  assert.equal(createHash('sha256').update(attempt.codeVerifier).digest('base64url'), flow.challenge);
  assert.equal(attempt.nonce, new URL(flow.url).searchParams.get('nonce'));
  assert.equal(flow.cookieConfig.maxAge, 600_000);

  assert.equal((await app.callback(flow)).statusCode, 200);
  assert.deepEqual(app.redis.keys(), []);
});

test('Redis deletes an attempt when its TTL runs out', async () => {
  const app = setup();
  const flow = await app.login();
  app.advance(599);
  assert.equal(app.redis.ttl(`oauth:${flow.state}`), 1);
  app.advance(1);
  assert.deepEqual(app.redis.keys(), []);
  assert.equal((await app.callback(flow)).statusCode, 400);
  assert.equal(app.requests.length, 0);
});

test('a callback from another browser uses up the attempt', async () => {
  const app = setup();
  const flow = await app.login();
  assert.equal((await app.callback({ ...flow, cookie: 'oauth_browser=wrong' })).statusCode, 400);
  assert.deepEqual(app.redis.keys(), []);
  assert.equal((await app.callback(flow)).statusCode, 400);
  assert.equal(app.requests.length, 0);
});

test('a stored value in another shape counts as a missing attempt', async () => {
  const app = setup();
  const flow = await app.login();
  for (const value of ['not json', '{"codeVerifier":"x"}', 'null']) {
    app.redis.set(`oauth:${flow.state}`, value);
    assert.equal((await app.callback(flow)).statusCode, 400);
  }
  assert.equal(app.requests.length, 0);
});

test('while Redis is down, Google login answers 503 and the rest of the API works', async () => {
  for (const options of [{ redisDown: true }, { redisFails: true }]) {
    const app = setup(undefined, options);
    const start = await app.login();
    assert.equal(start.statusCode, 503);
    assert.equal(start.body.error, 'ServiceUnavailableError');
    assert.equal(start.url, undefined);
    assert.equal(start.cookieValue, undefined);
    const callback = await app.callback({ state: 'any-state', cookie: 'oauth_browser=any' });
    assert.equal(callback.statusCode, 503);
    assert.doesNotMatch(JSON.stringify([start.body, callback.body]), /private|redis:\/\//);
    assert.equal(app.requests.length, 0);
    assert.equal((await app.get('/categories')).statusCode, 200);
  }
});

test('without REDIS_URL, Google login says which setting is missing', async () => {
  const app = setup(undefined, { missingRedisUrl: true });
  const res = await app.login();
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, 'MissingConfigError');
  assert.match(res.body.message, /REDIS_URL/);
});

test('one address can start at most 20 Google logins per 15 minutes', async () => {
  const app = setup();
  for (let i = 0; i < 20; i++) assert.equal((await app.login()).statusCode, 200);
  const res = await app.login();
  assert.equal(res.statusCode, 429);
  assert.equal(app.redis.keys().length, 20);
});
