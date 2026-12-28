// Builds docs/api/openapi.json and docs/api/food-ordering.postman_collection.json.
// Run with `npm run docs:api` after changing an endpoint.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const outDir = path.resolve(__dirname, "../docs/api");
const ref = name => ({ $ref: `#/components/schemas/${name}` });
const json = (schema, examples) => ({
  'application/json': {
    schema,
    ...(examples && { examples: Object.fromEntries(Object.entries(examples).map(([k, v]) => [k, { value: v }])) }),
  },
});
const err = (error, message, extra = {}) => ({ error, message, ...extra });

const user = {
  id: 'b6c1f0a2-3d4e-4f5a-8b9c-0d1e2f3a4b5c', email: 'sara@example.com', firstName: 'Sara', lastName: 'Adel',
  phone: '+201001234567', phoneVerified: false, emailVerified: true,
};
const session = {
  accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJiNmMxZjBhMiIsInNpZCI6IjdhOGIifQ.signature',
  refreshToken: 'q3VwX2hMZ0JkY3pPa2xYc2Z0bXJ0aE5uYlRvd1ZtY0c',
  tokenType: 'Bearer', expiresIn: 900, refreshTokenExpiresIn: 86400, user,
};

const option = (id, name, extraPrice, isAvailable = true) => ({ id, name, extraPrice, isAvailable });
const sizeGroup = {
  id: '4b1d2c3e-0000-4000-8000-000000000040', name: 'Size', minSelect: 1, maxSelect: 1,
  options: [option('4b1d2c3e-0000-4000-8000-000000000051', 'Medium', 0), option('4b1d2c3e-0000-4000-8000-000000000050', 'Large', 6000)],
};
const pizzaHut = {
  id: '4b1d2c3e-0000-4000-8000-000000000010', slug: 'pizza-hut', name: 'Pizza Hut', description: 'Pizza, sides, and drinks.',
  logoUrl: 'https://cdn.example.com/restaurants/pizza-hut/logo.png', coverUrl: null,
  categories: [{ slug: 'pizza', name: 'Pizza' }], currency: 'EGP', deliveryFee: 2500, minimumOrder: 15000,
  deliveryMinutes: { min: 30, max: 45 }, isOpen: true,
};
const buffaloBurger = {
  ...pizzaHut, id: '4b1d2c3e-0000-4000-8000-000000000011', slug: 'buffalo-burger', name: 'Buffalo Burger',
  description: 'Burgers, fries, and shakes.', logoUrl: 'https://cdn.example.com/restaurants/buffalo-burger/logo.png',
  categories: [{ slug: 'burger', name: 'Burger' }], deliveryFee: 2000, minimumOrder: 0, deliveryMinutes: { min: 25, max: 40 },
};

// Same ids as prisma/seed.ts, so the Postman requests work against a seeded database.
const seedId = key => {
  const hex = createHash('sha256').update(`food-ordering-seed:${key}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const cartLine = {
  id: '9d6f1c2a-7b3e-4c5d-8e9f-0a1b2c3d4e5f', menuItemId: '4b1d2c3e-0000-4000-8000-000000000031', name: 'Margherita',
  imageUrl: 'https://cdn.example.com/items/margherita.jpg', quantity: 2, note: 'Extra crispy',
  options: [
    { id: '4b1d2c3e-0000-4000-8000-000000000050', groupName: 'Size', name: 'Large', extraPrice: 6000 },
    { id: '4b1d2c3e-0000-4000-8000-000000000052', groupName: 'Extra toppings', name: 'Olives', extraPrice: 1500 },
  ],
  unitPrice: 21500, lineTotal: 43000, isAvailable: true,
};
const cartExample = {
  restaurant: {
    id: pizzaHut.id, slug: pizzaHut.slug, name: pizzaHut.name, logoUrl: pizzaHut.logoUrl, isOpen: true,
    deliveryMinutes: { min: 30, max: 45 },
  },
  currency: 'EGP', items: [cartLine], itemCount: 2, subtotal: 43000, deliveryFee: 2500, total: 45500,
  minimumOrder: 15000, issues: [], canCheckout: true,
};
const cartWithIssues = {
  ...cartExample,
  restaurant: { ...cartExample.restaurant, isOpen: false },
  items: [{ ...cartLine, isAvailable: false }],
  issues: [
    { code: 'restaurant_closed', message: 'Pizza Hut is closed right now.' },
    { code: 'option_unavailable', message: 'Olives for Margherita is sold out. Remove it and add it again.', cartItemId: cartLine.id },
  ],
  canCheckout: false,
};
const checkoutAddress = {
  area: 'Maadi', street: '9 Road 233', building: '12', floor: '3', apartment: '7', landmark: 'Next to the bakery',
  notes: null, latitude: 29.9602, longitude: 31.2569,
};
const orderExample = {
  id: '5e8a7c6b-1d2f-4a3b-9c8d-7e6f5a4b3c2d', number: 1001, status: 'placed',
  restaurant: { id: pizzaHut.id, slug: pizzaHut.slug, name: pizzaHut.name, logoUrl: pizzaHut.logoUrl },
  items: [{
    id: '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e', menuItemId: cartLine.menuItemId, name: 'Margherita', itemPrice: 14000,
    unitPrice: 21500, quantity: 2, lineTotal: 43000, note: 'Extra crispy',
    options: cartLine.options.map(({ id, ...option }) => option),
  }],
  currency: 'EGP', subtotal: 43000, deliveryFee: 2500, total: 45500, paymentMethod: 'cash', address: checkoutAddress,
  phone: '+201012345678', note: 'Ring twice, please.', placedAt: '2026-11-24T18:30:00.000Z', cancelledAt: null, rejectReason: null, canCancel: true,
};
const { restaurant: _restaurant, canCancel: _canCancel, ...sharedOrder } = orderExample;
const merchantOrderExample = {
  ...sharedOrder, status: 'accepted',
  history: [
    { status: 'placed', at: '2026-11-24T18:30:00.000Z', by: 'Sara Adel' },
    { status: 'accepted', at: '2026-11-24T18:31:20.000Z', by: 'Ali Hassan' },
  ],
};
const cartResponse = (description, examples) => ({ description, content: json(ref('CartResponse'), examples) });
const orderResponse = (description, example = orderExample) => ({ description, content: json(ref('OrderResponse'), { order: { order: example } }) });
const merchantOrderResponse = description => ({ description, content: json(ref('MerchantOrderResponse'), { order: { order: merchantOrderExample } }) });
const notInCart = { description: 'No line with this id in your cart.', content: json(ref('Error'), { notInCart: err('NotFoundError', 'This item is not in your cart.') }) };
const orderNotFound = { description: 'No order with this id is yours.', content: json(ref('Error'), { notFound: err('NotFoundError', 'This order does not exist.') }) };
const notMember = err('NotFoundError', 'This restaurant does not exist.');
const merchantNotFound = {
  description: 'You are not on this restaurant\'s team, or it has no such order.',
  content: json(ref('Error'), { notMember, noOrder: err('NotFoundError', 'This order does not exist.') }),
};
const uuidParam = name => ({ name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } });

const rateLimitHeaders = {
  'Retry-After': { description: 'Seconds until the limit resets.', schema: { type: 'integer' } },
  RateLimit: { description: 'e.g. `limit=5, remaining=0, reset=900`', schema: { type: 'string' } },
  'RateLimit-Policy': { description: 'e.g. `5;w=900`', schema: { type: 'string' } },
};
const tooMany = message => ({
  description: 'Rate limited.', headers: rateLimitHeaders,
  content: json(ref('Error'), { rateLimited: err('TooManyRequestsError', message) }),
});
const badJson = err('BadRequestError', 'The request body must be valid JSON of at most 10 KB.');
const validation = fields => ({
  description: 'Invalid body. `fields` names every invalid field.',
  content: json(ref('ValidationError'), {
    invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields }), invalidJson: badJson,
  }),
});
const unauthorizedToken = {
  description: 'Missing, invalid, or expired access token, or the session has ended.',
  content: json(ref('Error'), {
    missingToken: err('MissingTokenError', 'Missing authentication token, please login first'),
    expiredOrInvalid: err('InvalidTokenError', 'The provided token is invalid or expired, please login first'),
    sessionEnded: err('UnauthorizedError', 'Your session has ended. Log in again.'),
  }),
};
const missingConfig = key => ({
  description: 'Server is missing a secret in its configuration.',
  content: json(ref('Error'), { missingConfig: err('MissingConfigError', `Set ${key} in .env, then restart.`) }),
});
const sessionResponse = description => ({ description, content: json(ref('AuthSession'), { session }) });
const body = (schema, example) => ({ required: true, content: json(ref(schema), { example }) });
const registrationId = 'f13d2acc-5fb7-4244-b958-fdf53f324f7b';
const signUpResponse = message => ({
  description: 'Code sent. In development it is printed to the server console. Keep `registrationId` for verify and resend.',
  content: json(ref('SignUpStarted'), { codeSent: { message, registrationId, email: 'sara@example.com', expiresIn: 600 } }),
});
const signUpExpired = err('BadRequestError', 'This sign-up has expired. Register again.');
const pendingResponse = message => ({
  description: 'Code sent. In development it is printed to the server console.',
  content: json(ref('CodeSent'), { codeSent: { message, email: 'sara@example.com', expiresIn: 600 } }),
});

const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Food Ordering API',
    version: '1.0.0',
    license: { name: 'ISC' },
    description: [
      'Accounts, authentication, restaurant browsing, the cart, and cash orders for the Food Ordering backend.',
      '',
      '**Money.** Prices, fees, and minimum orders are whole numbers in the smallest unit of the',
      "restaurant's `currency` (piasters for EGP): `12500` is 125.00 EGP.",
      '',
      '**Tokens.** Every login, verified sign-up, and refresh returns an `accessToken` (15 minutes) and a',
      '`refreshToken` (1 day, rotated on every use). Send the access token as `Authorization: Bearer <token>`.',
      'When a request returns 401 `InvalidTokenError`, call `POST /auth/refresh` once and retry.',
      '',
      '**Errors** have the shape `{ "error": "...", "message": "..." }`, sometimes with `fields`,',
      '`signInMethod`, or `attemptsLeft`. The two Google routes answer their own failures with `{ "message": "..." }`.',
      '',
      '**Email codes** are not emailed yet: the server prints them to its console.',
      '',
      '**Ordering.** Build the cart with `/cart/items`, show `GET /cart`, then `POST /orders` with the delivery',
      'details and the `total` the customer saw as `expectedTotal`. The server prices everything itself.',
      '',
      '**Restaurant teams** use `/merchant`. Members have a role (`owner`, `manager`, or `staff`) per restaurant and',
      'are added with `npm run member:add`. Order screens can poll the order list every few seconds.',
    ].join('\n'),
  },
  servers: [{ url: 'http://localhost:3000', description: 'Local development' }],
  tags: [
    { name: 'Health', description: 'Is the server up?' },
    { name: 'Sign-up', description: 'Email and password sign-up, confirmed with an 8-digit code.' },
    { name: 'Login and sessions', description: 'Password login, refresh, logout, and the current user.' },
    {
      name: 'Password',
      description: 'Change the password while logged in, or reset a forgotten one with an emailed code.',
    },
    { name: 'Google', description: 'Browser-only flow: open `/auth/google` in a browser, not in an API client.' },
    { name: 'Browse', description: 'Categories, restaurants, and menus. Public: no login needed.' },
    {
      name: 'Cart',
      description: 'One cart per customer, from one restaurant, priced at today\'s menu every time it is read. Login required.',
    },
    { name: 'Orders', description: 'Checkout (cash only for now), order history, and cancelling. Login required.' },
    { name: 'Merchant', description: 'For a restaurant\'s team: see incoming orders and move them along. Login and membership required.' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'], summary: 'Health check', operationId: 'health', security: [],
        description: 'Liveness only; does not touch the database.',
        responses: { 200: { description: 'The server is up.', content: json(ref('Health'), { ok: { status: 'ok' } }) } },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Sign-up'], summary: 'Start sign-up', operationId: 'register', security: [],
        description: [
          'Validates the details and emails an 8-digit code (valid 10 minutes). No account exists until',
          '`/auth/register/verify` succeeds. Returns a `registrationId`: the client keeps it (in memory, never',
          'from a URL) and sends it to verify and resend. Each sign-up is separate: registering the same email',
          'again starts another sign-up and never changes this one, and a code only verifies its own sign-up.',
          '',
          'Rate limits: 10 per hour per IP, 5 per hour per email.',
        ].join('\n'),
        requestBody: body('RegisterRequest', {
          email: 'sara@example.com', password: 'correct horse battery', firstName: 'Sara', lastName: 'Adel', phone: '+201001234567',
        }),
        responses: {
          202: signUpResponse('We sent a code to your email.'),
          400: validation({
            email: 'Enter a valid email address.', password: 'Use 8 to 128 characters.',
            firstName: 'Enter 1 to 50 characters.', lastName: 'Enter 1 to 50 characters.',
            phone: 'Use international format, for example +201001234567.',
          }),
          409: {
            description: 'The email already has an account. `signInMethod` says how to log in.',
            content: json(ref('ConflictError'), {
              password: err('ConflictError', 'This email is already registered. Log in with your email and password.', { signInMethod: 'password' }),
              google: err('ConflictError', 'This email is already registered with Google. Use Continue with Google.', { signInMethod: 'google' }),
            }),
          },
          429: tooMany('Too many sign-up attempts for this email. Try again later.'),
          503: missingConfig('OTP_SECRET_KEY'),
        },
      },
    },
    '/auth/register/verify': {
      post: {
        tags: ['Sign-up'], summary: 'Verify the code and create the account', operationId: 'verifyRegistration', security: [],
        description: [
          'Creates the account with the details of this sign-up, `emailVerified: true`, and logs it in. Any',
          'other sign-up for the same email is deleted. Five wrong codes end the sign-up (resending does not',
          'reset the count). An expired code can be replaced with `/auth/register/resend`.',
          '',
          'Rate limit: 30 per 15 minutes per IP.',
        ].join('\n'),
        requestBody: body('VerifyRegistrationRequest', { registrationId, code: '55119846' }),
        responses: {
          201: sessionResponse('Account created and logged in.'),
          400: {
            description: 'Invalid body, wrong or expired code, or the sign-up expired (also for unknown ids).',
            content: json({ anyOf: [ref('ValidationError'), ref('WrongCodeError'), ref('Error')] }, {
              wrongCode: err('BadRequestError', 'The code is wrong.', { attemptsLeft: 4 }),
              expired: err('BadRequestError', 'This code has expired. Ask for a new one.'),
              tooManyWrongCodes: err('BadRequestError', 'Too many wrong codes. Register again.'),
              signUpExpired,
              invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields: { code: 'Enter the 8-digit code from the email.' } }),
            }),
          },
          409: {
            description: 'The email got an account after the code was sent (for example with Google).',
            content: json(ref('ConflictError'), {
              google: err('ConflictError', 'This email is already registered with Google. Use Continue with Google.', { signInMethod: 'google' }),
            }),
          },
          429: tooMany('Too many verification attempts from your network. Try again later.'),
        },
      },
    },
    '/auth/register/resend': {
      post: {
        tags: ['Sign-up'], summary: 'Send a new code', operationId: 'resendCode', security: [],
        description: [
          'Replaces the code of this sign-up (the wrong-code count carries over). Allowed once every 60 seconds,',
          'at most 3 times per sign-up, while the sign-up is less than an hour old.',
          '',
          'Rate limit: 10 per hour per IP.',
        ].join('\n'),
        requestBody: body('RegistrationIdRequest', { registrationId }),
        responses: {
          202: signUpResponse('We sent a new code to your email.'),
          400: {
            description: 'Invalid registrationId, or the sign-up expired (also for unknown ids).',
            content: json({ anyOf: [ref('ValidationError'), ref('Error')] }, {
              signUpExpired,
              invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields: { registrationId: 'Send the registrationId returned when you registered.' } }),
            }),
          },
          429: {
            description: 'Asked again within 60 seconds, 3 codes already resent, or rate limited.', headers: rateLimitHeaders,
            content: json(ref('Error'), {
              cooldown: err('TooManyRequestsError', 'Wait 42 seconds before asking for another code.'),
              noMoreCodes: err('TooManyRequestsError', 'No more codes for this sign-up. Register again.'),
              rateLimited: err('TooManyRequestsError', 'Too many code requests from your network. Try again later.'),
            }),
          },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Login and sessions'], summary: 'Log in with email and password', operationId: 'login', security: [],
        description: 'Creates a new session for this device; other devices stay logged in.\n\nRate limits: 20 per 15 minutes per IP, 5 failed per 15 minutes per email.',
        requestBody: body('LoginRequest', { email: 'sara@example.com', password: 'correct horse battery' }),
        responses: {
          200: sessionResponse('Logged in.'),
          400: validation({ email: 'Enter a valid email address.', password: 'Enter your password.' }),
          401: { description: 'Unknown email or wrong password (same answer for both).', content: json(ref('Error'), { invalid: err('UnauthorizedError', 'Invalid email or password.') }) },
          403: { description: 'Correct password, but the account is disabled.', content: json(ref('Error'), { disabled: err('ForbiddenError', 'This account is disabled.') }) },
          409: {
            description: 'The email belongs to a Google account.',
            content: json(ref('ConflictError'), { google: err('ConflictError', 'This email is already registered with Google. Use Continue with Google.', { signInMethod: 'google' }) }),
          },
          429: tooMany('Too many failed logins for this email. Try again later.'),
        },
      },
    },
    '/auth/password/change': {
      post: {
        tags: ['Password'], summary: 'Change the password (logged in)', operationId: 'changePassword',
        description: [
          'Checks the current password, sets the new one, keeps this device logged in, ends every other',
          'session, and emails the owner. The current tokens keep working. No email code is needed: the',
          'current password is the proof (use the Forgot password flow if it is unknown).',
          '',
          'A wrong current password is a 400 on `fields.currentPassword`, never a 401, so clients do not',
          'mistake it for an expired token.',
          '',
          'Rate limits: 20 per 15 minutes per IP, 5 wrong current passwords per 15 minutes per user.',
        ].join('\n'),
        requestBody: body('ChangePasswordRequest', { currentPassword: 'correct horse battery', newPassword: 'a brand new password' }),
        responses: {
          204: { description: 'Password changed. Other devices are signed out.' },
          400: validation({ currentPassword: 'Your current password is wrong.', newPassword: 'Use 8 to 128 characters.' }),
          401: unauthorizedToken,
          409: {
            description: 'A Google account (no password), or the password changed during the request.',
            content: json({ anyOf: [ref('ConflictError'), ref('Error')] }, {
              google: err('ConflictError', 'This account signs in with Google, so it has no password to change.', { signInMethod: 'google' }),
              changedMeanwhile: err('ConflictError', 'Your password changed while this request was running. Try again.'),
            }),
          },
          429: tooMany('Too many wrong current passwords. Try again later.'),
        },
      },
    },
    '/auth/password/forgot': {
      post: {
        tags: ['Password'], summary: 'Email a reset code', operationId: 'forgotPassword', security: [],
        description: [
          'Always answers 202 with the same body, so it never reveals which emails have accounts.',
          'Active password accounts get an 8-digit code (valid 10 minutes); Google accounts get a reminder to',
          'use Continue with Google; unknown or disabled accounts get nothing. Asking again within 60 seconds',
          'sends nothing new: use the code already sent.',
          '',
          'Rate limits: 10 per hour per IP, 5 per hour per email.',
        ].join('\n'),
        requestBody: body('EmailRequest', { email: 'sara@example.com' }),
        responses: {
          202: pendingResponse('If this email has a password account, we sent it a code.'),
          400: validation({ email: 'Enter a valid email address.' }),
          429: tooMany('Too many password reset requests for this email. Try again later.'),
        },
      },
    },
    '/auth/password/verify-code': {
      post: {
        tags: ['Password'], summary: 'Exchange the code for a reset token', operationId: 'verifyResetCode', security: [],
        description: [
          'Every failure (wrong, expired, or used-up code, or an email without a code) gets the same 400.',
          'Five wrong codes end the code. On success the code is used up.',
          '',
          'Rate limit: 30 per 15 minutes per IP.',
        ].join('\n'),
        requestBody: body('VerifyRequest', { email: 'sara@example.com', code: '55119846' }),
        responses: {
          200: {
            description: 'Code accepted. Send the reset token to `/auth/password/reset` within 10 minutes.',
            content: json(ref('ResetToken'), { resetToken: { resetToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJiNmMxIn0.signature', expiresIn: 600 } }),
          },
          400: {
            description: 'The code is not valid, or the body is invalid.',
            content: json({ anyOf: [ref('ValidationError'), ref('Error')] }, {
              invalidCode: err('BadRequestError', 'This code is wrong or has expired.'),
              invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields: { code: 'Enter the 8-digit code from the email.' } }),
            }),
          },
          429: tooMany('Too many code attempts from your network. Try again later.'),
        },
      },
    },
    '/auth/password/reset': {
      post: {
        tags: ['Password'], summary: 'Set the new password and log in', operationId: 'resetPassword', security: [],
        description: [
          'Sets the new password, marks the email as verified, ends every session on every device, and logs',
          'this device in. The owner gets an email about the change. The reset token works once.',
          '',
          'Rate limit: 10 per 15 minutes per IP.',
        ].join('\n'),
        requestBody: body('ResetPasswordRequest', { resetToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJiNmMxIn0.signature', newPassword: 'a brand new password' }),
        responses: {
          200: sessionResponse('Password changed and logged in.'),
          400: {
            description: 'Invalid body, or the reset token is invalid, expired, or already used.',
            content: json({ anyOf: [ref('ValidationError'), ref('Error')] }, {
              expired: err('BadRequestError', 'This password reset has expired. Ask for a new code.'),
              invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields: { newPassword: 'Use 8 to 128 characters.' } }),
            }),
          },
          429: tooMany('Too many password resets from your network. Try again later.'),
        },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Login and sessions'], summary: 'Get new tokens', operationId: 'refresh', security: [],
        description: 'Returns a new access token and a new refresh token. The refresh token you sent stops working.\n\nRate limit: 60 per 15 minutes per IP.',
        requestBody: body('RefreshRequest', { refreshToken: session.refreshToken }),
        responses: {
          200: sessionResponse('New tokens.'),
          400: validation({ refreshToken: 'Send the refresh token from your last login.' }),
          401: { description: 'Unknown, already used, or expired refresh token, or a disabled account.', content: json(ref('Error'), { sessionEnded: err('UnauthorizedError', 'Your session has ended. Log in again.') }) },
          429: tooMany('Too many refresh attempts from your network. Try again later.'),
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Login and sessions'], summary: 'Log out of every device', operationId: 'logout',
        description: 'Deletes every session of the user. All access and refresh tokens stop working immediately.',
        responses: { 204: { description: 'Logged out everywhere.' }, 401: unauthorizedToken, 503: missingConfig('JWT_SECRET_KEY') },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Login and sessions'], summary: 'Current user', operationId: 'me',
        responses: {
          200: { description: 'The logged-in user.', content: json(ref('MeResponse'), { me: { user } }) },
          401: unauthorizedToken,
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
    },
    '/categories': {
      get: {
        tags: ['Browse'], summary: 'List categories', operationId: 'listCategories', security: [],
        description: 'Active categories in display order.',
        responses: {
          200: {
            description: 'The categories.',
            content: json(ref('CategoryList'), { categories: { categories: [
              { id: '4b1d2c3e-0000-4000-8000-000000000002', slug: 'burger', name: 'Burger', imageUrl: 'https://cdn.example.com/categories/burger.png' },
              { id: '4b1d2c3e-0000-4000-8000-000000000001', slug: 'pizza', name: 'Pizza', imageUrl: 'https://cdn.example.com/categories/pizza.png' },
            ] } }),
          },
        },
      },
    },
    '/restaurants': {
      get: {
        tags: ['Browse'], summary: 'List restaurants', operationId: 'listRestaurants', security: [],
        description: [
          'Active restaurants in display order, a page at a time. `isOpen` is true when the restaurant is taking',
          'orders and it is within its opening hours, in its own time zone.',
          '',
          'An unknown category returns an empty list, not an error.',
        ].join('\n'),
        parameters: [
          { name: 'category', in: 'query', required: false, description: 'Category slug, e.g. `pizza`. Case and surrounding spaces are ignored.', schema: { type: 'string', example: 'pizza' } },
          { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 10000, default: 1 } },
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: {
            description: 'One page of restaurants. `total` counts every match.',
            content: json(ref('RestaurantPage'), { restaurants: { restaurants: [buffaloBurger, pizzaHut], page: 1, limit: 20, total: 2 } }),
          },
          400: {
            description: 'Invalid query. `fields` names every invalid parameter.',
            content: json(ref('ValidationError'), {
              invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields: {
                category: 'Use a category slug, for example pizza.', page: 'Use a whole number from 1 to 10000.',
                limit: 'Use a whole number from 1 to 50.',
              } }),
            }),
          },
        },
      },
    },
    '/restaurants/{slug}': {
      get: {
        tags: ['Browse'], summary: 'Restaurant page with its menu', operationId: 'getRestaurant', security: [],
        description: [
          'The restaurant, its opening hours, and its menu: sections → items → option groups → options.',
          '',
          '- Removed items, options, and sections are left out; so are sections with no items and option groups with no options.',
          '- Sold-out items and options are included with `isAvailable: false`. An item is also unavailable while a',
          '  required option group (`minSelect` ≥ 1) has too few available options.',
          '- The customer picks `minSelect` to `maxSelect` options from each group. An option adds `extraPrice` to the item price.',
        ].join('\n'),
        parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string', example: 'pizza-hut' } }],
        responses: {
          200: {
            description: 'The restaurant and its menu.',
            content: json(ref('RestaurantPageResponse'), { pizzaHut: {
              restaurant: {
                ...pizzaHut, phone: '+201001234567',
                openingHours: [0, 1, 2, 3, 4, 5, 6].map(dayOfWeek => ({ dayOfWeek, opens: '12:00', closes: '02:00' })),
              },
              menu: [
                {
                  id: '4b1d2c3e-0000-4000-8000-000000000021', name: 'Pizzas', description: 'Hand-stretched dough.',
                  items: [{
                    id: '4b1d2c3e-0000-4000-8000-000000000031', name: 'Margherita', description: 'Tomato sauce and mozzarella.',
                    imageUrl: 'https://cdn.example.com/items/margherita.jpg', price: 14000, isAvailable: true,
                    optionGroups: [sizeGroup, {
                      id: '4b1d2c3e-0000-4000-8000-000000000041', name: 'Extra toppings', minSelect: 0, maxSelect: 3,
                      options: [option('4b1d2c3e-0000-4000-8000-000000000052', 'Olives', 1500), option('4b1d2c3e-0000-4000-8000-000000000053', 'Mushrooms', 1500, false)],
                    }],
                  }],
                },
                {
                  id: '4b1d2c3e-0000-4000-8000-000000000020', name: 'Sides', description: null,
                  items: [{
                    id: '4b1d2c3e-0000-4000-8000-000000000033', name: 'Garlic bread', description: null, imageUrl: null,
                    price: 4000, isAvailable: false, optionGroups: [],
                  }],
                },
              ],
            } }),
          },
          404: { description: 'No active restaurant has this slug.', content: json(ref('Error'), { notFound: err('NotFoundError', 'This restaurant does not exist.') }) },
        },
      },
    },
    '/cart': {
      get: {
        tags: ['Cart'], summary: 'Get the cart', operationId: 'getCart',
        description: [
          "The cart priced at today's menu: line totals, subtotal, delivery fee, and total. `issues` lists what",
          'stops checkout (closed restaurant, sold-out or removed items and options, changed choices, below the',
          'minimum order); `canCheckout` is true when there are none. Line issues carry the `cartItemId` to fix.',
          'Show the `total` to the customer and send it as `expectedTotal` when placing the order.',
        ].join('\n'),
        responses: {
          200: cartResponse('The cart, or `null` when it is empty.', {
            cart: { cart: cartExample }, withIssues: { cart: cartWithIssues }, empty: { cart: null },
          }),
          401: unauthorizedToken,
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
      delete: {
        tags: ['Cart'], summary: 'Clear the cart', operationId: 'clearCart',
        description: 'Removes every line. Use it when the customer agrees to start a cart at another restaurant.',
        responses: { 204: { description: 'The cart is empty.' }, 401: unauthorizedToken, 503: missingConfig('JWT_SECRET_KEY') },
      },
    },
    '/cart/items': {
      post: {
        tags: ['Cart'], summary: 'Add an item', operationId: 'addCartItem',
        description: [
          'Adds a menu item with its chosen options. The options must come from the item\'s option groups, with',
          '`minSelect` to `maxSelect` from each group. Adding the same item with the same options and note again',
          'adds to that line\'s quantity (at most 20 per line); anything different is a new line (at most 30).',
          '',
          'A cart holds one restaurant: an item from another one returns 409 `CartRestaurantConflictError`. Ask the',
          'customer, then `DELETE /cart` and add again. Adding is allowed while the restaurant is closed; checkout is not.',
          '',
          'Rate limit: 300 cart changes per 15 minutes per customer.',
        ].join('\n'),
        requestBody: body('AddCartItemRequest', {
          menuItemId: cartLine.menuItemId, quantity: 2, optionIds: cartLine.options.map(option => option.id), note: 'Extra crispy',
        }),
        responses: {
          200: cartResponse('The updated cart.', { cart: { cart: cartExample } }),
          400: {
            description: 'Invalid body or options. `fields` names every invalid field.',
            content: json(ref('ValidationError'), {
              invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields: {
                menuItemId: 'Send the id of a menu item.', quantity: 'Use a whole number from 1 to 20.',
              } }),
              missingChoice: err('BadRequestError', 'Some fields are invalid.', { fields: { optionIds: 'Choose 1 option for Size.' } }),
              tooMany: err('BadRequestError', 'Some fields are invalid.', { fields: { optionIds: 'Choose at most 3 options for Extra toppings.' } }),
              foreignOption: err('BadRequestError', 'Some fields are invalid.', { fields: { optionIds: "Choose options from this item's option groups." } }),
              lineFull: err('BadRequestError', 'Some fields are invalid.', { fields: { quantity: 'You already have 18 of this in your cart. The most is 20.' } }),
              invalidJson: badJson,
            }),
          },
          401: unauthorizedToken,
          404: { description: 'The item is not on any active menu.', content: json(ref('Error'), { notOnMenu: err('NotFoundError', 'This item is not on the menu.') }) },
          409: {
            description: 'The cart is from another restaurant, the item or an option is sold out, or the cart is full.',
            content: json({ oneOf: [ref('CartRestaurantConflictError'), ref('Error')] }, {
              otherRestaurant: err('CartRestaurantConflictError', 'Your cart has items from Buffalo Burger. Clear it to order from Pizza Hut.', {
                cartRestaurant: { id: buffaloBurger.id, slug: buffaloBurger.slug, name: buffaloBurger.name },
              }),
              soldOut: err('UnavailableError', 'Garlic bread is sold out.'),
              optionSoldOut: err('UnavailableError', 'Mushrooms is sold out.'),
              cartFull: err('CartFullError', 'A cart can hold 30 different items. Remove some to add more.'),
            }),
          },
          429: tooMany('Too many cart changes. Try again later.'),
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
    },
    '/cart/items/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, description: 'The line\'s `id` from the cart.', schema: { type: 'string', format: 'uuid' } }],
      patch: {
        tags: ['Cart'], summary: 'Change a line\'s quantity or note', operationId: 'updateCartItem',
        description: 'Send `quantity`, `note`, or both. An empty or `null` note removes it. To change the options, remove the line and add the item again.',
        requestBody: body('UpdateCartItemRequest', { quantity: 3, note: 'Well done' }),
        responses: {
          200: cartResponse('The updated cart.', { cart: { cart: cartExample } }),
          400: validation({ quantity: 'Use a whole number from 1 to 20.' }),
          401: unauthorizedToken,
          404: notInCart,
          429: tooMany('Too many cart changes. Try again later.'),
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
      delete: {
        tags: ['Cart'], summary: 'Remove a line', operationId: 'removeCartItem',
        description: 'Removing the last line empties the cart, so the next item can come from any restaurant.',
        responses: {
          200: cartResponse('The updated cart, or `null` when it is now empty.', { cart: { cart: cartExample }, empty: { cart: null } }),
          401: unauthorizedToken,
          404: notInCart,
          429: tooMany('Too many cart changes. Try again later.'),
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
    },
    '/orders': {
      post: {
        tags: ['Orders'], summary: 'Place the cart as an order (checkout)', operationId: 'placeOrder',
        description: [
          'Turns the cart into an order. The client sends only what the cart does not know: the delivery address,',
          'phone, payment method, an optional note, and `expectedTotal`, the cart `total` the customer saw. The',
          'server re-checks and re-prices the cart, and in one transaction creates the order (copying names and',
          'prices, so later menu changes never change it) and empties the cart.',
          '',
          '- Any cart issue → 409 `CartIssuesError` with the `issues` and the current `cart`.',
          '- A different total → 409 `PriceChangedError` with the current `cart`. Show the new total, then send it.',
          '- A second tap on "Place order" finds the cart already empty → 409 `CartEmptyError`; only one order is made.',
          '',
          'Phone: an Egyptian mobile number, local (`01012345678`) or international (`+201012345678`); it is',
          'returned in international form. Payment: `cash` only for now.',
          '',
          'Rate limit: 20 attempts per hour per customer.',
        ].join('\n'),
        requestBody: body('PlaceOrderRequest', {
          address: checkoutAddress, phone: '01012345678', paymentMethod: 'cash', note: 'Ring twice, please.', expectedTotal: 45500,
        }),
        responses: {
          201: orderResponse('The order, placed.'),
          400: validation({
            'address.street': 'Enter 1 to 150 characters.', phone: 'Enter an Egyptian mobile number, for example 01012345678.',
            paymentMethod: 'Only "cash" is accepted for now.',
          }),
          401: unauthorizedToken,
          409: {
            description: 'The cart is empty, has issues, or its total changed.',
            content: json({ oneOf: [ref('CartIssuesError'), ref('PriceChangedError'), ref('Error')] }, {
              cartEmpty: err('CartEmptyError', 'Your cart is empty.'),
              cartIssues: err('CartIssuesError', 'Fix the problems in your cart, then place the order again.', {
                issues: cartWithIssues.issues, cart: cartWithIssues,
              }),
              priceChanged: err('PriceChangedError', "Your cart's total has changed. Check the new total, then place the order again.", {
                cart: { ...cartExample, items: [{ ...cartLine, unitPrice: 22500, lineTotal: 45000 }], subtotal: 45000, total: 47500 },
              }),
            }),
          },
          429: tooMany('Too many order attempts. Try again later.'),
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
      get: {
        tags: ['Orders'], summary: 'My orders', operationId: 'listOrders',
        description: 'The customer\'s orders, newest first, a page at a time.',
        parameters: [
          { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 10000, default: 1 } },
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: {
            description: 'One page of orders. `total` counts every order.',
            content: json(ref('OrderPage'), { orders: { orders: [{
              id: orderExample.id, number: 1001, status: 'placed', restaurant: orderExample.restaurant, itemCount: 2,
              currency: 'EGP', total: 45500, placedAt: orderExample.placedAt,
            }], page: 1, limit: 20, total: 1 } }),
          },
          400: {
            description: 'Invalid query.',
            content: json(ref('ValidationError'), { invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields: { limit: 'Use a whole number from 1 to 50.' } }) }),
          },
          401: unauthorizedToken,
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
    },
    '/orders/{id}': {
      get: {
        tags: ['Orders'], summary: 'One order', operationId: 'getOrder',
        description: 'Another customer\'s order is a 404, the same as one that does not exist.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: orderResponse('The order.'), 401: unauthorizedToken, 404: orderNotFound, 503: missingConfig('JWT_SECRET_KEY') },
      },
    },
    '/orders/{id}/cancel': {
      post: {
        tags: ['Orders'], summary: 'Cancel an order', operationId: 'cancelOrder',
        description: 'Only while the order is `placed` (`canCancel` is true). Once the restaurant accepts it, it can no longer be cancelled.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          200: orderResponse('The order, cancelled.', {
            ...orderExample, status: 'cancelled', cancelledAt: '2026-11-24T18:32:10.000Z', canCancel: false,
          }),
          401: unauthorizedToken,
          404: orderNotFound,
          409: { description: 'The order is past `placed`.', content: json(ref('Error'), { tooLate: err('ConflictError', 'This order can no longer be cancelled.') }) },
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
    },
    '/merchant/restaurants': {
      get: {
        tags: ['Merchant'], summary: 'Restaurants I work at', operationId: 'listMyRestaurants',
        description: 'With the user\'s role in each. Empty for customers who are on no team.',
        responses: {
          200: {
            description: 'The restaurants, by name.',
            content: json(ref('MyRestaurants'), { restaurants: { restaurants: [{ ...orderExample.restaurant, role: 'staff' }] } }),
          },
          401: unauthorizedToken,
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
    },
    '/merchant/restaurants/{restaurantId}/orders': {
      get: {
        tags: ['Merchant'], summary: 'The restaurant\'s orders', operationId: 'listRestaurantOrders',
        description: '`new`: placed. `in_progress`: accepted and preparing. `done`: out for delivery, delivered, rejected, and cancelled. Open orders are oldest first, done ones newest first.',
        parameters: [
          uuidParam('restaurantId'),
          { name: 'tab', in: 'query', required: false, schema: { type: 'string', enum: ['new', 'in_progress', 'done'], default: 'new' } },
          { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 10000, default: 1 } },
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: {
            description: 'One page of the tab. `total` counts every order in the tab.',
            content: json(ref('MerchantOrderPage'), { orders: { orders: [{
              id: orderExample.id, number: 1001, status: 'placed', currency: 'EGP', total: 45500,
              placedAt: orderExample.placedAt, itemCount: 2,
            }], page: 1, limit: 20, total: 1 } }),
          },
          400: {
            description: 'Invalid query.',
            content: json(ref('ValidationError'), { invalidFields: err('BadRequestError', 'Some fields are invalid.', { fields: { tab: 'Use new, in_progress, or done.' } }) }),
          },
          401: unauthorizedToken,
          404: { description: 'You are not on this restaurant\'s team.', content: json(ref('Error'), { notMember }) },
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
    },
    '/merchant/restaurants/{restaurantId}/orders/{orderId}': {
      get: {
        tags: ['Merchant'], summary: 'One of the restaurant\'s orders', operationId: 'getRestaurantOrder',
        description: 'Items, notes, phone, address, and the history of who changed the status and when.',
        parameters: [uuidParam('restaurantId'), uuidParam('orderId')],
        responses: { 200: merchantOrderResponse('The order.'), 401: unauthorizedToken, 404: merchantNotFound, 503: missingConfig('JWT_SECRET_KEY') },
      },
      patch: {
        tags: ['Merchant'], summary: 'Accept, reject, or move an order', operationId: 'updateRestaurantOrder',
        description: [
          'One step at a time: `placed` → `accepted` → `preparing` → `out_for_delivery`, or `placed` → `rejected`.',
          'A rejection needs a `reason`, which the customer sees. If someone else changed the order first, the answer',
          'is 409 `OrderStatusConflictError` with its current `status`: reload the order.',
        ].join(' '),
        parameters: [uuidParam('restaurantId'), uuidParam('orderId')],
        requestBody: { required: true, content: json(ref('UpdateOrderRequest'), {
          accept: { status: 'accepted' }, reject: { status: 'rejected', reason: 'We ran out of dough.' },
        }) },
        responses: {
          200: merchantOrderResponse('The order with its new status.'),
          400: validation({ reason: 'Tell the customer why, in 1 to 200 characters.' }),
          401: unauthorizedToken,
          404: merchantNotFound,
          409: {
            description: 'The order is not at the step before this one.',
            content: json(ref('OrderStatusConflict'), {
              cancelledMeanwhile: err('OrderStatusConflictError', "This order is cancelled, so it can't be changed to accepted.", { status: 'cancelled' }),
            }),
          },
          429: tooMany('Too many order updates. Try again later.'),
          503: missingConfig('JWT_SECRET_KEY'),
        },
      },
    },
    '/auth/google': {
      get: {
        tags: ['Google'], summary: 'Start Continue with Google (browser only)', operationId: 'googleStart', security: [],
        description: 'Redirects to Google and sets an `oauth_browser` cookie. Open this URL in a browser; after you pick an account, Google sends you to `/auth/google/callback`, which shows the session JSON. Copy `accessToken` and `refreshToken` from there.',
        responses: {
          302: { description: 'Redirect to Google.', headers: { Location: { schema: { type: 'string', format: 'uri' } } } },
          500: { description: 'Could not start.', content: json(ref('MessageError'), { failed: { message: 'Could not start authorization. Try again.' } }) },
          429: tooMany('Too many Google sign-in attempts from your network. Try again later.'),
          503: {
            description: 'Google client or Redis not configured, or Redis unreachable.',
            content: json({ oneOf: [ref('MessageError'), ref('Error')] }, {
              missing: { message: 'Set OAUTH_CLIENT_ID and OAUTH_CLIENT_SECRET in .env, then restart.' },
              noRedis: err('MissingConfigError', 'Set REDIS_URL in .env, then restart.'),
              redisDown: err('ServiceUnavailableError', 'This feature is unavailable right now. Try again shortly.'),
            }),
          },
        },
      },
    },
    '/auth/google/callback': {
      get: {
        tags: ['Google'], summary: 'Google redirects here (browser only)', operationId: 'googleCallback', security: [],
        description: 'Called by Google, not by you. Needs the cookie set by `/auth/google` in the same browser.',
        parameters: [
          { name: 'state', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'code', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'error', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: {
          200: sessionResponse('Logged in to an existing account.'),
          201: sessionResponse('First Google login: account created and logged in.'),
          400: { description: 'Unknown, used, or expired attempt; or Google returned no code.', content: json(ref('MessageError'), { invalid: { message: 'Invalid or expired attempt. Start again at /auth/google.' } }) },
          401: { description: 'Google identity failed verification.', content: json(ref('MessageError'), { unverified: { message: 'Could not verify the Google identity. Start again at /auth/google.' } }) },
          403: { description: 'New account, but the Google email is not verified; or the account is disabled.', content: json(ref('Error'), { emailNotVerified: err('ForbiddenError', "Your Google account's email is not verified, so it cannot be used to create an account."), disabled: err('ForbiddenError', 'This account is disabled.') }) },
          409: { description: 'The email belongs to another account.', content: json(ref('ConflictError'), { password: err('ConflictError', 'This email is registered with a password. Log in with your email and password.', { signInMethod: 'password' }) }) },
          502: { description: 'Token exchange with Google failed.', content: json(ref('MessageError'), { failed: { message: 'Token exchange failed. Check the client settings and start again at /auth/google.' } }) },
          503: { description: 'Redis unreachable.', content: json(ref('Error'), { redisDown: err('ServiceUnavailableError', 'This feature is unavailable right now. Try again shortly.') }) },
        },
      },
    },
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Health: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['ok'] } } },
      User: {
        type: 'object', required: ['id', 'email', 'firstName', 'lastName', 'phone', 'phoneVerified', 'emailVerified'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          email: { type: 'string', format: 'email' },
          firstName: { type: 'string', nullable: true },
          lastName: { type: 'string', nullable: true },
          phone: { type: 'string', nullable: true, description: 'E.164, e.g. +201001234567' },
          phoneVerified: { type: 'boolean' },
          emailVerified: { type: 'boolean' },
        },
      },
      AuthSession: {
        type: 'object', required: ['accessToken', 'refreshToken', 'tokenType', 'expiresIn', 'refreshTokenExpiresIn', 'user'],
        properties: {
          accessToken: { type: 'string', description: 'JWT. Send as `Authorization: Bearer <token>`.' },
          refreshToken: { type: 'string', description: 'Send to `/auth/refresh`. Single use.' },
          tokenType: { type: 'string', enum: ['Bearer'] },
          expiresIn: { type: 'integer', description: 'Access token lifetime in seconds.', example: 900 },
          refreshTokenExpiresIn: { type: 'integer', description: 'Refresh token lifetime in seconds.', example: 86400 },
          user: ref('User'),
        },
      },
      MeResponse: { type: 'object', required: ['user'], properties: { user: ref('User') } },
      SignUpStarted: {
        type: 'object', required: ['message', 'registrationId', 'email', 'expiresIn'],
        properties: {
          message: { type: 'string' },
          registrationId: { type: 'string', format: 'uuid', description: 'Identifies this sign-up. Send it to verify and resend.' },
          email: { type: 'string', format: 'email', description: 'Normalized (trimmed, lowercase).' },
          expiresIn: { type: 'integer', description: 'Code lifetime in seconds.', example: 600 },
        },
      },
      VerifyRegistrationRequest: {
        type: 'object', required: ['registrationId', 'code'],
        properties: { registrationId: { type: 'string', format: 'uuid' }, code: { type: 'string', pattern: '^[0-9]{8}$' } },
      },
      RegistrationIdRequest: {
        type: 'object', required: ['registrationId'], properties: { registrationId: { type: 'string', format: 'uuid' } },
      },
      CodeSent: {
        type: 'object', required: ['message', 'email', 'expiresIn'],
        properties: {
          message: { type: 'string' },
          email: { type: 'string', format: 'email', description: 'Normalized (trimmed, lowercase).' },
          expiresIn: { type: 'integer', description: 'Code lifetime in seconds.', example: 600 },
        },
      },
      RegisterRequest: {
        type: 'object', required: ['email', 'password', 'firstName', 'lastName'],
        properties: {
          email: { type: 'string', format: 'email', maxLength: 254, description: 'Trimmed and lowercased by the server.' },
          password: { type: 'string', minLength: 8, maxLength: 128 },
          firstName: { type: 'string', minLength: 1, maxLength: 50 },
          lastName: { type: 'string', minLength: 1, maxLength: 50 },
          phone: { type: 'string', nullable: true, description: 'Optional. International format; spaces, dashes, and brackets are removed.' },
        },
      },
      VerifyRequest: {
        type: 'object', required: ['email', 'code'],
        properties: { email: { type: 'string', format: 'email' }, code: { type: 'string', pattern: '^[0-9]{8}$' } },
      },
      EmailRequest: { type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } },
      LoginRequest: {
        type: 'object', required: ['email', 'password'],
        properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 1, maxLength: 128 } },
      },
      ResetToken: {
        type: 'object', required: ['resetToken', 'expiresIn'],
        properties: {
          resetToken: { type: 'string', description: 'Single-use. Only accepted by `/auth/password/reset`.' },
          expiresIn: { type: 'integer', description: 'Seconds the reset token is valid.', example: 600 },
        },
      },
      ChangePasswordRequest: {
        type: 'object', required: ['currentPassword', 'newPassword'],
        properties: {
          currentPassword: { type: 'string', minLength: 1, maxLength: 128 },
          newPassword: { type: 'string', minLength: 8, maxLength: 128 },
        },
      },
      ResetPasswordRequest: {
        type: 'object', required: ['resetToken', 'newPassword'],
        properties: {
          resetToken: { type: 'string', maxLength: 1000 },
          newPassword: { type: 'string', minLength: 8, maxLength: 128 },
        },
      },
      RefreshRequest: {
        type: 'object', required: ['refreshToken'],
        properties: { refreshToken: { type: 'string', maxLength: 100 } },
      },
      Error: {
        type: 'object', required: ['error', 'message'],
        properties: { error: { type: 'string', example: 'BadRequestError' }, message: { type: 'string' } },
      },
      ValidationError: {
        allOf: [ref('Error'), {
          type: 'object',
          properties: { fields: { type: 'object', additionalProperties: { type: 'string' }, description: 'Field name to problem.' } },
        }],
      },
      ConflictError: {
        allOf: [ref('Error'), {
          type: 'object', required: ['signInMethod'],
          properties: { signInMethod: { type: 'string', enum: ['google', 'password'], description: 'How this email logs in.' } },
        }],
      },
      WrongCodeError: {
        allOf: [ref('Error'), { type: 'object', required: ['attemptsLeft'], properties: { attemptsLeft: { type: 'integer', minimum: 0 } } }],
      },
      MessageError: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
      Category: {
        type: 'object', required: ['id', 'slug', 'name', 'imageUrl'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          slug: { type: 'string', description: 'Use as `?category=` on `/restaurants`.' },
          name: { type: 'string' },
          imageUrl: { type: 'string', format: 'uri', nullable: true },
        },
      },
      CategoryList: { type: 'object', required: ['categories'], properties: { categories: { type: 'array', items: ref('Category') } } },
      RestaurantSummary: {
        type: 'object',
        required: ['id', 'slug', 'name', 'description', 'logoUrl', 'coverUrl', 'categories', 'currency', 'deliveryFee', 'minimumOrder', 'deliveryMinutes', 'isOpen'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          slug: { type: 'string', description: 'Use in `/restaurants/{slug}`.' },
          name: { type: 'string' },
          description: { type: 'string', nullable: true },
          logoUrl: { type: 'string', format: 'uri', nullable: true },
          coverUrl: { type: 'string', format: 'uri', nullable: true },
          categories: {
            type: 'array',
            items: { type: 'object', required: ['slug', 'name'], properties: { slug: { type: 'string' }, name: { type: 'string' } } },
          },
          currency: { type: 'string', description: 'ISO 4217 code.', example: 'EGP' },
          deliveryFee: { type: 'integer', description: 'Smallest currency unit.', example: 2500 },
          minimumOrder: { type: 'integer', description: 'Smallest currency unit; 0 means no minimum.', example: 15000 },
          deliveryMinutes: {
            type: 'object', required: ['min', 'max'], description: 'Estimated delivery time, e.g. 30–45 minutes.',
            properties: { min: { type: 'integer' }, max: { type: 'integer' } },
          },
          isOpen: { type: 'boolean', description: 'Taking orders and within opening hours right now.' },
        },
      },
      RestaurantPage: {
        type: 'object', required: ['restaurants', 'page', 'limit', 'total'],
        properties: {
          restaurants: { type: 'array', items: ref('RestaurantSummary') },
          page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer', description: 'Matches across all pages.' },
        },
      },
      OpeningPeriod: {
        type: 'object', required: ['dayOfWeek', 'opens', 'closes'],
        description: "In the restaurant's time zone. When `closes` is not after `opens`, the period ends the next day.",
        properties: {
          dayOfWeek: { type: 'integer', minimum: 0, maximum: 6, description: '0 = Sunday.' },
          opens: { type: 'string', example: '12:00' },
          closes: { type: 'string', example: '02:00', description: '`24:00` means midnight.' },
        },
      },
      RestaurantDetails: {
        allOf: [ref('RestaurantSummary'), {
          type: 'object', required: ['phone', 'openingHours'],
          properties: {
            phone: { type: 'string', nullable: true, description: 'E.164' },
            openingHours: { type: 'array', items: ref('OpeningPeriod'), description: 'A day with no periods is closed.' },
          },
        }],
      },
      MenuOption: {
        type: 'object', required: ['id', 'name', 'extraPrice', 'isAvailable'],
        properties: {
          id: { type: 'string', format: 'uuid' }, name: { type: 'string' },
          extraPrice: { type: 'integer', description: 'Added to the item price. Smallest currency unit.' },
          isAvailable: { type: 'boolean', description: 'False while sold out.' },
        },
      },
      OptionGroup: {
        type: 'object', required: ['id', 'name', 'minSelect', 'maxSelect', 'options'],
        properties: {
          id: { type: 'string', format: 'uuid' }, name: { type: 'string' },
          minSelect: { type: 'integer', minimum: 0, description: 'At least this many options; 1 or more means required.' },
          maxSelect: { type: 'integer', minimum: 1 },
          options: { type: 'array', items: ref('MenuOption') },
        },
      },
      MenuItem: {
        type: 'object', required: ['id', 'name', 'description', 'imageUrl', 'price', 'isAvailable', 'optionGroups'],
        properties: {
          id: { type: 'string', format: 'uuid' }, name: { type: 'string' },
          description: { type: 'string', nullable: true },
          imageUrl: { type: 'string', format: 'uri', nullable: true },
          price: { type: 'integer', description: 'Smallest currency unit.' },
          isAvailable: { type: 'boolean', description: 'False while sold out or while a required choice has too few options left.' },
          optionGroups: { type: 'array', items: ref('OptionGroup') },
        },
      },
      MenuSection: {
        type: 'object', required: ['id', 'name', 'description', 'items'],
        properties: {
          id: { type: 'string', format: 'uuid' }, name: { type: 'string' },
          description: { type: 'string', nullable: true },
          items: { type: 'array', items: ref('MenuItem') },
        },
      },
      RestaurantPageResponse: {
        type: 'object', required: ['restaurant', 'menu'],
        properties: { restaurant: ref('RestaurantDetails'), menu: { type: 'array', items: ref('MenuSection') } },
      },
      AddCartItemRequest: {
        type: 'object', required: ['menuItemId'],
        properties: {
          menuItemId: { type: 'string', format: 'uuid' },
          quantity: { type: 'integer', minimum: 1, maximum: 20, default: 1 },
          optionIds: { type: 'array', items: { type: 'string', format: 'uuid' }, uniqueItems: true, maxItems: 30, default: [] },
          note: { type: 'string', nullable: true, maxLength: 200, description: 'Trimmed; empty means none.' },
        },
      },
      UpdateCartItemRequest: {
        type: 'object', minProperties: 1, description: 'At least one of the two.',
        properties: {
          quantity: { type: 'integer', minimum: 1, maximum: 20 },
          note: { type: 'string', nullable: true, maxLength: 200, description: 'Empty or null removes the note.' },
        },
      },
      CartLineOption: {
        type: 'object', required: ['id', 'groupName', 'name', 'extraPrice'],
        properties: {
          id: { type: 'string', format: 'uuid' }, groupName: { type: 'string', example: 'Size' }, name: { type: 'string' },
          extraPrice: { type: 'integer', description: "Today's price. Smallest currency unit." },
        },
      },
      CartLine: {
        type: 'object',
        required: ['id', 'menuItemId', 'name', 'imageUrl', 'quantity', 'note', 'options', 'unitPrice', 'lineTotal', 'isAvailable'],
        properties: {
          id: { type: 'string', format: 'uuid', description: 'The line, for PATCH and DELETE `/cart/items/{id}`.' },
          menuItemId: { type: 'string', format: 'uuid' },
          name: { type: 'string' },
          imageUrl: { type: 'string', format: 'uri', nullable: true },
          quantity: { type: 'integer', minimum: 1, maximum: 20 },
          note: { type: 'string', nullable: true },
          options: { type: 'array', items: ref('CartLineOption'), description: 'In menu order.' },
          unitPrice: { type: 'integer', description: 'Item price plus the options, at today\'s menu.' },
          lineTotal: { type: 'integer', description: '`unitPrice` × `quantity`.' },
          isAvailable: { type: 'boolean', description: 'False when this line has an issue.' },
        },
      },
      CartIssue: {
        type: 'object', required: ['code', 'message'],
        properties: {
          code: {
            type: 'string',
            enum: ['restaurant_unavailable', 'restaurant_closed', 'item_unavailable', 'option_unavailable', 'options_changed', 'below_minimum'],
          },
          message: { type: 'string', description: 'Ready to show to the customer.' },
          cartItemId: { type: 'string', format: 'uuid', description: 'The line to fix, for line issues.' },
        },
      },
      Cart: {
        type: 'object',
        required: ['restaurant', 'currency', 'items', 'itemCount', 'subtotal', 'deliveryFee', 'total', 'minimumOrder', 'issues', 'canCheckout'],
        properties: {
          restaurant: {
            type: 'object', required: ['id', 'slug', 'name', 'logoUrl', 'isOpen', 'deliveryMinutes'],
            properties: {
              id: { type: 'string', format: 'uuid' }, slug: { type: 'string' }, name: { type: 'string' },
              logoUrl: { type: 'string', format: 'uri', nullable: true }, isOpen: { type: 'boolean' },
              deliveryMinutes: { type: 'object', required: ['min', 'max'], properties: { min: { type: 'integer' }, max: { type: 'integer' } } },
            },
          },
          currency: { type: 'string', example: 'EGP' },
          items: { type: 'array', items: ref('CartLine') },
          itemCount: { type: 'integer', description: 'Sum of quantities.' },
          subtotal: { type: 'integer' }, deliveryFee: { type: 'integer' },
          total: { type: 'integer', description: 'Send as `expectedTotal` when placing the order.' },
          minimumOrder: { type: 'integer', description: '0 means no minimum.' },
          issues: { type: 'array', items: ref('CartIssue') },
          canCheckout: { type: 'boolean', description: 'True when `issues` is empty.' },
        },
      },
      CartResponse: {
        type: 'object', required: ['cart'],
        properties: { cart: { allOf: [ref('Cart')], nullable: true, description: '`null` when the cart is empty.' } },
      },
      CartRestaurantConflictError: {
        allOf: [ref('Error'), {
          type: 'object', required: ['cartRestaurant'],
          properties: {
            cartRestaurant: {
              type: 'object', required: ['id', 'slug', 'name'], description: 'The restaurant the cart already holds.',
              properties: { id: { type: 'string', format: 'uuid' }, slug: { type: 'string' }, name: { type: 'string' } },
            },
          },
        }],
      },
      CartIssuesError: {
        allOf: [ref('Error'), {
          type: 'object', required: ['issues', 'cart'],
          properties: { issues: { type: 'array', items: ref('CartIssue') }, cart: ref('Cart') },
        }],
      },
      PriceChangedError: {
        allOf: [ref('Error'), { type: 'object', required: ['cart'], properties: { cart: ref('Cart') } }],
      },
      Address: {
        type: 'object', required: ['area', 'street', 'building'],
        properties: {
          area: { type: 'string', maxLength: 100 }, street: { type: 'string', maxLength: 150 },
          building: { type: 'string', maxLength: 50 },
          floor: { type: 'string', nullable: true, maxLength: 20 }, apartment: { type: 'string', nullable: true, maxLength: 20 },
          landmark: { type: 'string', nullable: true, maxLength: 150 },
          notes: { type: 'string', nullable: true, maxLength: 200, description: 'For the driver, e.g. "the gate on the side street".' },
          latitude: { type: 'number', nullable: true, minimum: -90, maximum: 90, description: 'Send with longitude, or neither.' },
          longitude: { type: 'number', nullable: true, minimum: -180, maximum: 180 },
        },
      },
      PlaceOrderRequest: {
        type: 'object', required: ['address', 'phone', 'paymentMethod', 'expectedTotal'],
        properties: {
          address: ref('Address'),
          phone: { type: 'string', example: '01012345678', description: 'Egyptian mobile, local or international form.' },
          paymentMethod: { type: 'string', enum: ['cash'] },
          note: { type: 'string', nullable: true, maxLength: 200, description: 'For the restaurant.' },
          expectedTotal: { type: 'integer', minimum: 0, description: 'The cart `total` shown to the customer.' },
        },
      },
      OrderItem: {
        type: 'object',
        required: ['id', 'menuItemId', 'name', 'itemPrice', 'unitPrice', 'quantity', 'lineTotal', 'note', 'options'],
        description: 'Names and prices as they were when the order was placed.',
        properties: {
          id: { type: 'string', format: 'uuid' },
          menuItemId: { type: 'string', format: 'uuid', nullable: true, description: 'Null if the menu item was later deleted.' },
          name: { type: 'string' },
          itemPrice: { type: 'integer', description: 'The item without options.' },
          unitPrice: { type: 'integer', description: 'The item with its options.' },
          quantity: { type: 'integer' },
          lineTotal: { type: 'integer' },
          note: { type: 'string', nullable: true },
          options: {
            type: 'array',
            items: {
              type: 'object', required: ['groupName', 'name', 'extraPrice'],
              properties: { groupName: { type: 'string' }, name: { type: 'string' }, extraPrice: { type: 'integer' } },
            },
          },
        },
      },
      OrderRestaurant: {
        type: 'object', required: ['id', 'slug', 'name', 'logoUrl'],
        properties: {
          id: { type: 'string', format: 'uuid' }, slug: { type: 'string' }, name: { type: 'string' },
          logoUrl: { type: 'string', format: 'uri', nullable: true },
        },
      },
      OrderStatus: {
        type: 'string', enum: ['placed', 'accepted', 'preparing', 'out_for_delivery', 'delivered', 'cancelled', 'rejected'],
        description: 'The customer places and cancels; the restaurant sets the rest. Nothing sets `delivered` yet.',
      },
      Order: {
        type: 'object',
        required: ['id', 'number', 'status', 'restaurant', 'items', 'currency', 'subtotal', 'deliveryFee', 'total', 'paymentMethod', 'address', 'phone', 'note', 'placedAt', 'cancelledAt', 'rejectReason', 'canCancel'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          number: { type: 'integer', example: 1001, description: 'Short number to show, e.g. #1001.' },
          status: ref('OrderStatus'),
          restaurant: ref('OrderRestaurant'),
          items: { type: 'array', items: ref('OrderItem') },
          currency: { type: 'string', example: 'EGP' },
          subtotal: { type: 'integer' }, deliveryFee: { type: 'integer' }, total: { type: 'integer' },
          paymentMethod: { type: 'string', enum: ['cash'] },
          address: ref('Address'),
          phone: { type: 'string', example: '+201012345678', description: 'E.164' },
          note: { type: 'string', nullable: true },
          placedAt: { type: 'string', format: 'date-time' },
          cancelledAt: { type: 'string', format: 'date-time', nullable: true },
          rejectReason: { type: 'string', nullable: true, description: 'Why the restaurant rejected the order; null otherwise.' },
          canCancel: { type: 'boolean', description: 'True while `placed`.' },
        },
      },
      OrderResponse: { type: 'object', required: ['order'], properties: { order: ref('Order') } },
      OrderSummary: {
        type: 'object', required: ['id', 'number', 'status', 'restaurant', 'itemCount', 'currency', 'total', 'placedAt'],
        properties: {
          id: { type: 'string', format: 'uuid' }, number: { type: 'integer' }, status: ref('OrderStatus'),
          restaurant: ref('OrderRestaurant'), itemCount: { type: 'integer', description: 'Sum of quantities.' },
          currency: { type: 'string' }, total: { type: 'integer' }, placedAt: { type: 'string', format: 'date-time' },
        },
      },
      OrderPage: {
        type: 'object', required: ['orders', 'page', 'limit', 'total'],
        properties: {
          orders: { type: 'array', items: ref('OrderSummary') },
          page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer', description: 'Orders across all pages.' },
        },
      },
      RestaurantRole: { type: 'string', enum: ['owner', 'manager', 'staff'] },
      MyRestaurants: {
        type: 'object', required: ['restaurants'],
        properties: { restaurants: { type: 'array', items: { allOf: [
          ref('OrderRestaurant'), { type: 'object', required: ['role'], properties: { role: ref('RestaurantRole') } },
        ] } } },
      },
      UpdateOrderRequest: {
        type: 'object', required: ['status'],
        properties: {
          status: { type: 'string', enum: ['accepted', 'rejected', 'preparing', 'out_for_delivery'] },
          reason: { type: 'string', minLength: 1, maxLength: 200, description: 'Required for `rejected`, not allowed otherwise.' },
        },
      },
      MerchantOrder: {
        type: 'object',
        required: ['id', 'number', 'status', 'items', 'currency', 'subtotal', 'deliveryFee', 'total', 'paymentMethod', 'address', 'phone', 'note', 'placedAt', 'cancelledAt', 'rejectReason', 'history'],
        properties: {
          id: { type: 'string', format: 'uuid' }, number: { type: 'integer', example: 1001 }, status: ref('OrderStatus'),
          items: { type: 'array', items: ref('OrderItem') }, currency: { type: 'string', example: 'EGP' },
          subtotal: { type: 'integer' }, deliveryFee: { type: 'integer' }, total: { type: 'integer' },
          paymentMethod: { type: 'string', enum: ['cash'] }, address: ref('Address'),
          phone: { type: 'string', example: '+201012345678', description: 'The customer\'s phone for this order, E.164.' },
          note: { type: 'string', nullable: true }, placedAt: { type: 'string', format: 'date-time' },
          cancelledAt: { type: 'string', format: 'date-time', nullable: true }, rejectReason: { type: 'string', nullable: true },
          history: { type: 'array', items: ref('OrderEvent'), description: 'Oldest first.' },
        },
      },
      OrderEvent: {
        type: 'object', required: ['status', 'at', 'by'],
        properties: {
          status: ref('OrderStatus'), at: { type: 'string', format: 'date-time' },
          by: { type: 'string', nullable: true, description: 'Name of the customer or team member; null if unknown.' },
        },
      },
      MerchantOrderResponse: { type: 'object', required: ['order'], properties: { order: ref('MerchantOrder') } },
      MerchantOrderPage: {
        type: 'object', required: ['orders', 'page', 'limit', 'total'],
        properties: {
          orders: { type: 'array', items: {
            type: 'object', required: ['id', 'number', 'status', 'itemCount', 'currency', 'total', 'placedAt'],
            properties: {
              id: { type: 'string', format: 'uuid' }, number: { type: 'integer' }, status: ref('OrderStatus'),
              itemCount: { type: 'integer', description: 'Sum of quantities.' }, currency: { type: 'string' },
              total: { type: 'integer' }, placedAt: { type: 'string', format: 'date-time' },
            },
          } },
          page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer', description: 'Orders in the tab, across all pages.' },
        },
      },
      OrderStatusConflict: {
        type: 'object', required: ['error', 'message', 'status'],
        properties: { error: { type: 'string', enum: ['OrderStatusConflictError'] }, message: { type: 'string' }, status: ref('OrderStatus') },
      },
    },
  },
  security: [{ bearerAuth: [] }],
};

// Postman collection: the same requests, with scripts that store the tokens as global
// variables, so they work whichever environment is selected. Apidog does not support
// Postman's collection variables, so the collection relies only on globals and {{baseUrl}}.
const saveTokens = [
  'if (pm.response.code === 200 || pm.response.code === 201) {',
  '  const session = pm.response.json();',
  '  pm.globals.set("accessToken", session.accessToken);',
  '  pm.globals.set("refreshToken", session.refreshToken);',
  '}',
];
// After an add, the newest line is the last one; PATCH and DELETE use it.
const saveCart = [
  'if (pm.response.code === 200 && pm.response.json().cart) {',
  '  const { cart } = pm.response.json();',
  '  pm.globals.set("cartItemId", cart.items[cart.items.length - 1].id);',
  '  pm.globals.set("cartTotal", cart.total);',
  '}',
];
const bearer = { type: 'bearer', bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }] };
const account = { email: 'sara@example.com', password: 'correct horse battery' };
const raw = value => ({
  mode: 'raw', raw: typeof value === 'string' ? value : JSON.stringify(value, null, 2), options: { raw: { language: 'json' } },
});
const request = (name, method, urlPath, { body: requestBody, auth = false, tests, description } = {}) => ({
  name,
  ...(tests && { event: [{ listen: 'test', script: { type: 'text/javascript', exec: tests } }] }),
  request: {
    method,
    auth: auth ? bearer : { type: 'noauth' },
    header: requestBody ? [{ key: 'Content-Type', value: 'application/json' }] : [],
    ...(requestBody && { body: raw(requestBody) }),
    url: {
      raw: `{{baseUrl}}${urlPath}`, host: ['{{baseUrl}}'], path: urlPath.split('?')[0].split('/').filter(Boolean),
      ...(urlPath.includes('?') && {
        query: [...new URLSearchParams(urlPath.split('?')[1])].map(([key, value]) => ({ key, value })),
      }),
    },
    ...(description && { description }),
  },
});
const collection = {
  info: {
    name: 'Food Ordering API',
    description: [
      'Run in order: Register (saves `registrationId`) → paste the 8-digit code from the server console into',
      'the Verify body → Verify. Verify, Login, and Refresh save `accessToken` and `refreshToken` to the',
      'global variables; Me, Logout, and Refresh use them. Password reset saves `resetToken` the same way.',
      '',
      'Ordering (after `npm run db:seed`): Add items, Get cart (saves `cartTotal`), then Place order (sends it',
      'as `expectedTotal` and saves `orderId`).',
    ].join('\n'),
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [{ key: 'baseUrl', value: 'http://localhost:3000' }],
  item: [
    request('Health', 'GET', '/health'),
    {
      name: 'Browse',
      item: [
        request('Categories', 'GET', '/categories'),
        request('Restaurants', 'GET', '/restaurants?page=1&limit=20'),
        request('Restaurants in a category', 'GET', '/restaurants?category=pizza'),
        request('Restaurant page and menu', 'GET', '/restaurants/pizza-hut'),
      ],
    },
    {
      name: 'Sign-up',
      item: [
        request('Register', 'POST', '/auth/register', {
          body: { ...account, firstName: 'Sara', lastName: 'Adel', phone: '+201001234567' },
          description: 'The code is printed in the server console. Paste it into the Verify body.',
          tests: ['if (pm.response.code === 202) pm.globals.set("registrationId", pm.response.json().registrationId);'],
        }),
        request('Verify code', 'POST', '/auth/register/verify', {
          body: { registrationId: '{{registrationId}}', code: 'PASTE-CODE' }, tests: saveTokens,
        }),
        request('Resend code', 'POST', '/auth/register/resend', { body: { registrationId: '{{registrationId}}' } }),
      ],
    },
    {
      name: 'Login and sessions',
      item: [
        request('Login', 'POST', '/auth/login', { body: account, tests: saveTokens }),
        request('Me', 'GET', '/auth/me', { auth: true }),
        request('Refresh', 'POST', '/auth/refresh', { body: { refreshToken: '{{refreshToken}}' }, tests: saveTokens }),
        request('Logout (all devices)', 'POST', '/auth/logout', {
          auth: true,
          tests: [
            'if (pm.response.code === 204) {',
            '  pm.globals.set("accessToken", "");',
            '  pm.globals.set("refreshToken", "");',
            '}',
          ],
        }),
      ],
    },
    {
      name: 'Password',
      item: [
        request('Change password', 'POST', '/auth/password/change', {
          auth: true, body: { currentPassword: account.password, newPassword: 'a brand new password' },
          description: 'Logged in. Keeps this device logged in and signs out the others.',
        }),
        request('Forgot password', 'POST', '/auth/password/forgot', {
          body: { email: account.email },
          description: 'The code is printed in the server console. Paste it into the Verify reset code body.',
        }),
        request('Verify reset code', 'POST', '/auth/password/verify-code', {
          body: { email: account.email, code: 'PASTE-CODE' },
          tests: ['if (pm.response.code === 200) pm.globals.set("resetToken", pm.response.json().resetToken);'],
        }),
        request('Reset password', 'POST', '/auth/password/reset', {
          body: { resetToken: '{{resetToken}}', newPassword: 'a brand new password' }, tests: saveTokens,
        }),
      ],
    },
    {
      name: 'Cart',
      item: [
        request('Get cart', 'GET', '/cart', {
          auth: true,
          description: 'Saves the total as the cartTotal global, for Place order.',
          tests: ['if (pm.response.code === 200 && pm.response.json().cart) pm.globals.set("cartTotal", pm.response.json().cart.total);'],
        }),
        request('Add Classic Burger (double, cheese)', 'POST', '/cart/items', {
          auth: true,
          body: {
            menuItemId: seedId('buffalo-burger/item/Classic Burger'), quantity: 2,
            optionIds: [seedId('buffalo-burger/group/burger-size/Double'), seedId('buffalo-burger/group/add-ons/Cheese slice')],
            note: 'No pickles',
          },
          description: 'Uses the ids from prisma/seed.ts. Saves the newest line id as cartItemId.',
          tests: saveCart,
        }),
        request('Add large fries', 'POST', '/cart/items', {
          auth: true,
          body: { menuItemId: seedId('buffalo-burger/item/Fries'), optionIds: [seedId('buffalo-burger/group/fries-size/Large')] },
          tests: saveCart,
        }),
        request('Add a Margherita (other restaurant: 409)', 'POST', '/cart/items', {
          auth: true,
          body: {
            menuItemId: seedId('pizza-hut/item/Margherita'),
            optionIds: [seedId('pizza-hut/group/pizza-size/Large'), seedId('pizza-hut/group/crust/Thin')],
          },
          description: 'With Buffalo Burger items in the cart this returns 409 CartRestaurantConflictError. Clear the cart first to order from Pizza Hut.',
          tests: saveCart,
        }),
        request('Change line quantity', 'PATCH', '/cart/items/{{cartItemId}}', { auth: true, body: { quantity: 3, note: 'Extra salt' } }),
        request('Remove line', 'DELETE', '/cart/items/{{cartItemId}}', { auth: true }),
        request('Clear cart', 'DELETE', '/cart', { auth: true }),
      ],
    },
    {
      name: 'Orders',
      item: [
        request('Place order (checkout)', 'POST', '/orders', {
          auth: true,
          body: JSON.stringify({
            address: { area: 'Maadi', street: '9 Road 233', building: '12', floor: '3', apartment: '7', landmark: 'Next to the bakery' },
            phone: '01012345678', paymentMethod: 'cash', note: 'Ring twice, please.', expectedTotal: '{{cartTotal}}',
          }, null, 2).replace('"{{cartTotal}}"', '{{cartTotal}}'),
          description: 'Run Get cart first: it saves cartTotal, sent here as expectedTotal. Saves the new order id as orderId.',
          tests: ['if (pm.response.code === 201) pm.globals.set("orderId", pm.response.json().order.id);'],
        }),
        request('My orders', 'GET', '/orders?page=1&limit=20', { auth: true }),
        request('One order', 'GET', '/orders/{{orderId}}', { auth: true }),
        request('Cancel order', 'POST', '/orders/{{orderId}}/cancel', { auth: true }),
      ],
    },
    {
      name: 'Merchant',
      item: [
        request('My restaurants', 'GET', '/merchant/restaurants', {
          auth: true,
          description: 'Log in as someone added with `npm run member:add -- <email> buffalo-burger staff`. Saves the first restaurant\'s id as restaurantId.',
          tests: ['if (pm.response.code === 200 && pm.response.json().restaurants.length) pm.globals.set("restaurantId", pm.response.json().restaurants[0].id);'],
        }),
        request('New orders', 'GET', '/merchant/restaurants/{{restaurantId}}/orders?tab=new&page=1&limit=20', {
          auth: true,
          description: 'Tabs: new, in_progress, done. Saves the oldest order\'s id as merchantOrderId.',
          tests: ['if (pm.response.code === 200 && pm.response.json().orders.length) pm.globals.set("merchantOrderId", pm.response.json().orders[0].id);'],
        }),
        request('One restaurant order', 'GET', '/merchant/restaurants/{{restaurantId}}/orders/{{merchantOrderId}}', { auth: true }),
        ...[
          ['Accept', { status: 'accepted' }], ['Start preparing', { status: 'preparing' }],
          ['Send out for delivery', { status: 'out_for_delivery' }], ['Reject', { status: 'rejected', reason: 'We ran out of dough.' }],
        ].map(([name, requestBody]) =>
          request(name, 'PATCH', '/merchant/restaurants/{{restaurantId}}/orders/{{merchantOrderId}}', { auth: true, body: requestBody })),
      ],
    },
    {
      name: 'Google (open in a browser)',
      item: [
        request('Start Google login', 'GET', '/auth/google', {
          description: 'Browser only. Open {{baseUrl}}/auth/google in a browser, then copy accessToken and refreshToken from the JSON page into the collection variables.',
        }),
      ],
    },
  ],
};

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'openapi.json'), JSON.stringify(openapi, null, 2) + '\n');
fs.writeFileSync(path.join(outDir, 'food-ordering.postman_collection.json'), JSON.stringify(collection, null, 2) + '\n');
console.log('wrote', outDir);
