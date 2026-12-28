const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { setup } = require('./app-harness.cjs');

test('health check answers without a token and allows any origin', async () => {
  const res = await setup().get('/health');
  assert.equal(res.statusCode, 200);
  assert.deepEqual({ ...res.body }, { status: 'ok' }); // copied out of the app's vm context
  assert.equal(res.headers['Access-Control-Allow-Origin'], '*');
});

test('trusts no proxy by default, the configured number of hops otherwise, and hides X-Powered-By', () => {
  const app = setup();
  // false, not 0: only then does express-rate-limit report an unexpected X-Forwarded-For.
  assert.equal(app.settings['trust proxy'], false);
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

// Runs the real server from an empty folder, so it cannot read the project's .env.
function start(env) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [path.resolve('dist/index.js')], {
    cwd: os.tmpdir(), env, encoding: 'utf8', timeout: 20_000,
  });
  return { status, output: stdout + stderr };
}
const secrets = { JWT_SECRET_KEY: 'j'.repeat(32), OTP_SECRET_KEY: 'o'.repeat(32) };

test('the server refuses to start with missing or short secrets or an invalid port', () => {
  const { status, output } = start({ JWT_SECRET_KEY: 'short', PORT: 'abc' });
  assert.equal(status, 1);
  for (const name of ['PORT', 'JWT_SECRET_KEY', 'OTP_SECRET_KEY']) assert.match(output, new RegExp(`- ${name} must be`));
  assert.doesNotMatch(output, /listening/);
});

test('the server refuses to start in production while emails are only printed', () => {
  const { status, output } = start({ ...secrets, NODE_ENV: 'production' });
  assert.equal(status, 1);
  assert.match(output, /Email delivery is not set up/);
});

test('NUL characters anywhere in the body or the URL are a 400', async () => {
  const app = setup();
  const requests = [
    ['POST', '/auth/login', { body: { email: 'a\0@example.com', password: 'correct horse' } }],
    ['POST', '/orders', { body: { address: { notes: ['x\0'] } } }],
    ['GET', '/restaurants/a%00b', {}],
  ];
  for (const [method, url, options] of requests) {
    const res = await app.call(method, url, options);
    assert.equal(res.statusCode, 400, url);
    assert.match(res.body.message, /invalid character/);
  }
});

test('a malformed escape in the path is a 400', () => {
  const { errorHandler } = require('../dist/middleware/error-handler.js');
  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; } };
  errorHandler(new URIError("Failed to decode param '%ZZ'"), {}, res, () => {});
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'BadRequestError');
});
