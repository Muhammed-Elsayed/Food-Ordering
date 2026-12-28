const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { setup, jwtSecret, linkedUser } = require('./app-harness.cjs');

const password = 'correct horse battery';
const registration = {
  email: ' Cook@Example.com ', password, firstName: ' Sara ', lastName: 'Adel', phone: '+20 (100) 123-4567',
};
const email = 'cook@example.com';
const wrongCode = code => (code === '00000000' ? '11111111' : '00000000');
const unknownId = '0f0e0d0c-0b0a-4908-8706-050403020100';

test('register emails a code and creates the account only once the code is verified', async () => {
  const app = setup(undefined, { users: [] });
  const res = await app.register(registration);
  assert.equal(res.statusCode, 202);
  assert.equal(res.body.email, email);
  assert.equal(res.body.expiresIn, 600);
  assert.equal(app.users.length, 0);

  const code = app.lastCode(email);
  assert.match(code, /^\d{8}$/);
  const [pending] = app.pendingRegistrations;
  assert.equal(res.body.registrationId, pending.id);
  assert.match(pending.id, /^[0-9a-f-]{36}$/);
  assert.match(pending.passwordHash, /^\$argon2id\$/);
  assert.match(pending.codeHash, /^[0-9a-f]{64}$/);
  assert.equal(app.emailCodes.length, 0);
  assert.doesNotMatch(JSON.stringify([res.body, pending]), new RegExp(`${code}|${password}`));

  const verified = await app.verify({ registrationId: res.body.registrationId, code });
  assert.equal(verified.statusCode, 201);
  const [created] = app.users;
  assert.deepEqual({ ...verified.body.user }, {
    id: created.id, email, firstName: 'Sara', lastName: 'Adel',
    phone: '+201001234567', phoneVerified: false, emailVerified: true,
  });
  assert.equal(created.passwordHash, pending.passwordHash);
  assert.equal(created.googleSub, null);
  assert.equal(app.pendingRegistrations.length, 0);
  assert.equal(verified.body.expiresIn, 900);
  assert.equal(verified.body.refreshTokenExpiresIn, 86400);
  assert.equal(typeof verified.body.refreshToken, 'string');
  const payload = jwt.verify(verified.body.accessToken, jwtSecret, { algorithms: ['HS256'], audience: 'access' });
  assert.equal(payload.sub, created.id);
  assert.equal(payload.sid, app.sessions[0].id);
  assert.equal((await app.me(`Bearer ${verified.body.accessToken}`)).statusCode, 200);
});

test('the code email says when the sign-up started and that we never ask for the code', async () => {
  const app = setup(undefined, { users: [] });
  await app.register(registration);
  const [line] = app.emails;
  assert.match(line, /sign-up started on \d{1,2} \w{3}, \d{2}:\d{2} \(Cairo time\)/);
  assert.match(line, /Only enter it on the screen where you signed up/);
  assert.match(line, /will never ask you for this code/);
});

test('phone is optional at registration', async () => {
  for (const phone of [undefined, null, '', '   ']) {
    const app = setup(undefined, { users: [] });
    assert.equal((await app.signUp({ ...registration, phone })).statusCode, 201, String(phone));
    assert.equal(app.users[0].phone, null);
  }
});

test('register reports every invalid field and stores nothing', async () => {
  const app = setup(undefined, { users: [] });
  const res = await app.register({ email: 'not-an-email', password: 'short', firstName: '  ', phone: '0100 123 4567' });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(Object.keys(res.body.fields).sort(), ['email', 'firstName', 'lastName', 'password', 'phone']);
  for (const body of [undefined, 'text', { ...registration, password: 'x'.repeat(129) },
    { ...registration, firstName: 'x'.repeat(51) }, { ...registration, phone: 201001234567 }]) {
    assert.equal((await app.register(body)).statusCode, 400);
  }
  assert.equal(app.pendingRegistrations.length, 0);
  assert.equal(app.emails.length, 0);
});

test('an email registered either way cannot be registered again, and no code is sent', async () => {
  const app = setup(undefined, { users: [] });
  await app.signUp(registration);
  const again = await app.register({ ...registration, email: 'COOK@example.com', password: 'another password' });
  assert.equal(again.statusCode, 409);
  assert.equal(again.body.signInMethod, 'password');
  assert.equal(app.emails.length, 1);

  const googleApp = setup();
  const res = await googleApp.register({ ...registration, email: linkedUser.email });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.signInMethod, 'google');
  assert.equal(googleApp.emails.length, 0);
  assert.equal(googleApp.pendingRegistrations.length, 0);
});

// The audit's account takeover: a second sign-up used to overwrite the password behind the
// code the owner had already received.
test('a second sign-up for the same email cannot change the owner\'s sign-up', async () => {
  const app = setup(undefined, { users: [] });
  const owner = await app.register(registration, '198.51.100.1');
  const ownerCode = app.lastCode(email);
  const attacker = await app.register({ ...registration, password: 'attacker password' }, '203.0.113.66');
  assert.equal(attacker.statusCode, 202);
  const attackerCode = app.lastCode(email);
  assert.notEqual(attacker.body.registrationId, owner.body.registrationId);
  assert.equal(app.pendingRegistrations.length, 2);

  // Each code verifies only its own sign-up (the owner may type the wrong email's code).
  if (attackerCode !== ownerCode) {
    const mixedUp = await app.verify({ registrationId: owner.body.registrationId, code: attackerCode });
    assert.equal(mixedUp.statusCode, 400);
    assert.match(mixedUp.body.message, /wrong/);
  }
  const verified = await app.verify({ registrationId: owner.body.registrationId, code: ownerCode }, '198.51.100.1');
  assert.equal(verified.statusCode, 201);

  assert.equal((await app.passwordLogin({ email, password: 'attacker password' }, '203.0.113.66')).statusCode, 401);
  assert.equal((await app.passwordLogin({ email, password }, '198.51.100.1')).statusCode, 200);
  // Every other sign-up for the email is gone, so the attacker's can never finish.
  assert.equal(app.pendingRegistrations.length, 0);
  const late = await app.verify({ registrationId: attacker.body.registrationId, code: attackerCode });
  assert.equal(late.statusCode, 400);
  assert.match(late.body.message, /expired/);
  assert.equal(app.users.length, 1);
});

test('a code from another email\'s sign-up does not work', async () => {
  const app = setup(undefined, { users: [] });
  const first = await app.register(registration);
  await app.register({ ...registration, email: 'other@example.com' });
  const otherCode = app.lastCode('other@example.com');
  if (otherCode !== app.lastCode(email)) {
    assert.equal((await app.verify({ registrationId: first.body.registrationId, code: otherCode })).statusCode, 400);
  }
});

test('five wrong codes end the sign-up, and resending does not give more tries', async () => {
  const app = setup(undefined, { users: [] });
  const { registrationId } = (await app.register(registration)).body;
  const code = app.lastCode(email);
  for (let left = 4; left >= 2; left--) {
    const res = await app.verify({ registrationId, code: wrongCode(code) });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.attemptsLeft, left);
  }
  app.advance(61);
  assert.equal((await app.resend({ registrationId })).statusCode, 202);
  const newCode = app.lastCode(email);
  for (let left = 1; left >= 0; left--) {
    assert.equal((await app.verify({ registrationId, code: wrongCode(newCode) })).body.attemptsLeft, left);
  }
  const res = await app.verify({ registrationId, code: newCode });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /Too many wrong codes. Register again/);
  assert.equal(app.users.length, 0);
});

test('resend waits 60 seconds, replaces the code, and works until the sign-up is an hour old', async () => {
  const app = setup(undefined, { users: [] });
  const { registrationId } = (await app.register(registration)).body;
  const first = app.lastCode(email);

  const tooSoon = await app.resend({ registrationId });
  assert.equal(tooSoon.statusCode, 429);
  assert.match(tooSoon.body.message, /Wait 60 seconds/);

  app.advance(61);
  const resent = await app.resend({ registrationId });
  assert.equal(resent.statusCode, 202);
  assert.deepEqual({ ...resent.body, message: undefined }, { message: undefined, registrationId, email, expiresIn: 600 });
  const second = app.lastCode(email);
  if (second !== first) assert.equal((await app.verify({ registrationId, code: first })).statusCode, 400);

  // The code expires after 10 minutes; the sign-up can still get a new one.
  app.advance(10 * 60);
  const expired = await app.verify({ registrationId, code: second });
  assert.equal(expired.statusCode, 400);
  assert.match(expired.body.message, /code has expired/);
  assert.equal((await app.resend({ registrationId })).statusCode, 202);
  assert.equal((await app.verify({ registrationId, code: app.lastCode(email) })).statusCode, 201);
});

test('a sign-up gets at most 3 new codes', async () => {
  const app = setup(undefined, { users: [] });
  const { registrationId } = (await app.register(registration)).body;
  for (let n = 1; n <= 3; n++) {
    app.advance(61);
    assert.equal((await app.resend({ registrationId }, `198.51.100.${n}`)).statusCode, 202);
  }
  app.advance(61);
  const res = await app.resend({ registrationId });
  assert.equal(res.statusCode, 429);
  assert.match(res.body.message, /No more codes for this sign-up/);
  assert.equal(app.emails.length, 4);
  assert.equal((await app.verify({ registrationId, code: app.lastCode(email) })).statusCode, 201);
});

test('after an hour a sign-up can no longer be finished, and the next sign-up clears it', async () => {
  const app = setup(undefined, { users: [] });
  const { registrationId } = (await app.register(registration)).body;
  const code = app.lastCode(email);
  app.advance(60 * 60);
  for (const res of [await app.resend({ registrationId }), await app.verify({ registrationId, code })]) {
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /sign-up has expired/);
  }
  assert.equal(app.pendingRegistrations.length, 1);
  const next = await app.register(registration);
  assert.deepEqual(app.pendingRegistrations.map(row => row.id), [next.body.registrationId]);
});

test('a new sign-up clears old unfinished sign-ups of other emails, but not recent ones', async () => {
  const app = setup(undefined, { users: [] });
  await app.register({ ...registration, email: 'old@example.com' });
  app.advance(30 * 60);
  await app.register({ ...registration, email: 'recent@example.com' });
  app.advance(30 * 60);
  await app.register(registration);
  assert.deepEqual(app.pendingRegistrations.map(row => row.email), ['recent@example.com', email]);
});

test('verify and resend need a registrationId from register and a well-formed code', async () => {
  const app = setup(undefined, { users: [] });
  await app.register(registration);
  // An id that was never issued gets the same answer as an expired one, whatever the email.
  for (const res of [await app.verify({ registrationId: unknownId, code: '12345678' }), await app.resend({ registrationId: unknownId })]) {
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /sign-up has expired/);
  }
  // The email alone no longer identifies a sign-up.
  const byEmail = await app.resend({ email });
  assert.equal(byEmail.statusCode, 400);
  assert.ok(byEmail.body.fields.registrationId);
  for (const registrationId of [undefined, '', 'not-a-uuid', 42]) {
    assert.ok((await app.verify({ registrationId, code: '12345678' })).body.fields.registrationId, String(registrationId));
  }
  for (const code of [undefined, '', '123456', '1234567', '123456789', 'abcdefgh', 12345678]) {
    const res = await app.verify({ registrationId: unknownId, code });
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.fields.code, String(code));
  }
});

test('if Google takes the email after the code was sent, verifying returns 409', async () => {
  const app = setup(undefined, { users: [] });
  const { registrationId } = (await app.register({ ...registration, email: linkedUser.email })).body;
  assert.equal((await app.callback(await app.login())).statusCode, 201);
  const res = await app.verify({ registrationId, code: app.lastCode(linkedUser.email) });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.signInMethod, 'google');
  assert.equal(app.users.length, 1);
  assert.equal(app.pendingRegistrations.length, 0);
});

test('a missing OTP secret is a 503 and stores nothing', async () => {
  const app = setup(undefined, { users: [], missingOtpSecret: true });
  const res = await app.register(registration);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, 'MissingConfigError');
  assert.equal(app.pendingRegistrations.length, 0);
  assert.equal(app.emails.length, 0);
});

test('password login works on several devices at once', async () => {
  const app = setup(undefined, { users: [] });
  const first = (await app.signUp(registration)).body.accessToken;
  const res = await app.passwordLogin({ email: 'COOK@example.com ', password });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.user.email, email);
  assert.equal(app.sessions.length, 2);
  assert.equal((await app.me(`Bearer ${first}`)).statusCode, 200);
  assert.equal((await app.me(`Bearer ${res.body.accessToken}`)).statusCode, 200);
});

test('wrong passwords and unknown emails get the same 401', async () => {
  const app = setup(undefined, { users: [] });
  await app.signUp(registration);
  const wrong = await app.passwordLogin({ email, password: 'wrong password' });
  const unknown = await app.passwordLogin({ email: 'nobody@example.com', password });
  assert.equal(wrong.statusCode, 401);
  assert.deepEqual(unknown.body, wrong.body);
  assert.equal(app.sessions.length, 1);
  for (const body of [undefined, {}, { email }, { email, password: 'x'.repeat(129) }]) {
    assert.equal((await app.passwordLogin(body)).statusCode, 400);
  }
});

test('a Google account cannot log in with a password', async () => {
  const app = setup();
  const res = await app.passwordLogin({ email: linkedUser.email, password });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.signInMethod, 'google');
  assert.equal(res.body.accessToken, undefined);
  assert.equal(app.sessions.length, 0);
});

test('a disabled account is refused only after the correct password', async () => {
  const app = setup(undefined, { users: [] });
  await app.signUp(registration);
  app.users[0].isActive = false;
  assert.equal((await app.passwordLogin({ email, password: 'wrong password' })).statusCode, 401);
  assert.equal((await app.passwordLogin({ email, password })).statusCode, 403);
  assert.equal(app.sessions.length, 1);
});
