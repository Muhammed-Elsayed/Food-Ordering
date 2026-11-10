const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./app-harness.cjs');

test('health check answers without a token and allows any origin', async () => {
  const res = await setup().get('/health');
  assert.equal(res.statusCode, 200);
  assert.deepEqual({ ...res.body }, { status: 'ok' }); // copied out of the app's vm context
  assert.equal(res.headers['Access-Control-Allow-Origin'], '*');
});

test('trusts no proxy by default, the configured number of hops otherwise, and hides X-Powered-By', () => {
  const app = setup();
  assert.equal(app.settings['trust proxy'], 0);
  assert.equal(app.settings['x-powered-by'], false);
  assert.equal(setup(undefined, { trustProxyHops: '1' }).settings['trust proxy'], 1);
  for (const trustProxyHops of ['true', '-1', '1.5', 'abc']) {
    assert.throws(() => setup(undefined, { trustProxyHops }), /TRUST_PROXY_HOPS/);
  }
});

test('JWT and OTP secrets shorter than 32 characters are refused like missing ones', async () => {
  const app = setup(undefined, { users: [], shortSecrets: true });
  const register = await app.register({
    email: 'cook@example.com', password: 'correct horse battery staple', firstName: 'Cook', lastName: 'Tester',
  });
  assert.equal(register.statusCode, 503);
  assert.match(register.body.message, /OTP_SECRET_KEY.*at least 32/);
  const google = await app.callback(await app.login());
  assert.equal(google.statusCode, 503);
  assert.match(google.body.message, /JWT_SECRET_KEY.*at least 32/);
});
