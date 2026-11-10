# Food Ordering

A food ordering backend in the spirit of DoorDash, built step by step with Express 5,
TypeScript, Prisma 7, and PostgreSQL.

> **Status:** early development. Accounts, authentication, and browsing restaurants and menus
> are done; carts and orders come next.

## Features

- **Continue with Google**: OpenID Connect with PKCE, state, nonce, and a browser-bound
  cookie. The first login creates the account.
- **Email and password sign-up** confirmed with an 8-digit code sent by email. The account
  exists only after the code is verified, so nobody can claim someone else's email.
- **Change password** while logged in: keeps the current device signed in, signs out the
  others, and emails the owner.
- **Forgot password**: an 8-digit code by email, exchanged for a single-use reset token. The
  answer never reveals whether an email has an account, and a reset signs out every device.
- **Sessions on multiple devices**: 15-minute access tokens and 1-day refresh tokens that
  rotate on every use. Logout signs out every device.
- **One login method per account**: an email registered with Google can't log in with a
  password, and the other way round. The API tells the client which method to use.
- **Works on several servers**: pending Google logins live in Redis, so any server can
  finish a login that another one started.
- **Abuse protection**: per-IP and per-email rate limits, argon2id password hashing, and
  login responses that take as long for unknown emails as for wrong passwords.
- **Restaurants and menus**: categories, restaurants with opening hours and an open/closed
  status in the restaurant's own time zone, and menus with sections, items, and shared option
  groups (sizes, extras) that work for any kind of restaurant. Browsing needs no login.
- **Database constraints** for normalized emails, E.164 phone numbers, and hashed tokens and
  codes.

## Getting started

### Requirements

- Node.js 22 or later
- PostgreSQL 14 or later
- Redis 6.2 or later (only for Continue with Google)
- A Google Cloud OAuth client of type **Web application** (only for Continue with Google)

### Setup

```bash
git clone https://github.com/Muhammed-Elsayed/Food-Ordering.git
cd Food-Ordering
npm install
cp .env.example .env    # then fill it in, see below
npm run db:deploy       # create the tables
npm run dev             # http://localhost:3000
```

Create an empty PostgreSQL database first and put its URL in `.env`. See
[prisma/README.md](prisma/README.md) for database details.

For Redis, the quickest local option is Docker:

```bash
docker run -d --name food-redis -p 6379:6379 redis:7   # once; then `docker start food-redis`
docker exec -it food-redis redis-cli                     # look inside
```

### What is stored in Redis

Only Google login attempts, for now. `GET /auth/google` stores the attempt's secrets (PKCE
code verifier, nonce, and the browser-binding value also kept in a cookie) as
`oauth:<state>` with a 10-minute TTL, and the callback reads and deletes them in one
`GETDEL`. Any server can therefore handle the callback, and an attempt can be used once.

Redis holds the only copy of these keys, so it must not evict them before they expire: set
`maxmemory-policy` to `noeviction` (the default of a self-hosted Redis). The `volatile-*`
policies evict exactly the keys that have a TTL, which includes these, and ElastiCache's
default is `volatile-lru`, so set `noeviction` in its parameter group. With `noeviction`, a
full Redis refuses new writes and Google login answers `503`. Saving to disk is not needed:
if Redis restarts, people who were in the middle of a Google login start again.

The API starts without Redis. While Redis is unreachable, `GET /auth/google` and its
callback answer `503` and the client keeps reconnecting; everything else works.

### Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET_KEY` | yes | Signs access tokens. A random value of at least 32 characters |
| `OTP_SECRET_KEY` | yes | Keys the hashes of email codes. A different random value of at least 32 characters |
| `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET` | for Google | From your Google OAuth client |
| `REDIS_URL` | for Google | e.g. `redis://localhost:6379`. Use `rediss://` for TLS (ElastiCache in transit encryption) |
| `OAUTH_REDIRECT_URI` | no | Defaults to `http://localhost:3000/auth/google/callback`; register the same URL with Google |
| `TRUST_PROXY_HOPS` | no | Proxies in front of the API, e.g. `1` behind one AWS load balancer. Defaults to `0`. Rate limits use the client IP this gives; a number too high lets clients pick their own IP |
| `PORT` | no | Defaults to `3000` |

Generate a random secret with:

```bash
node -e "console.log(require('node:crypto').randomBytes(64).toString('base64url'))"
```

> Emails are not sent yet. In development, verification codes are printed to the server
> console.

## API

To try the API in Apidog, Postman, or Swagger UI, import
[docs/api/openapi.json](docs/api/openapi.json) (full spec with schemas and examples) or
[docs/api/food-ordering.postman_collection.json](docs/api/food-ordering.postman_collection.json)
(ready-to-send requests that save the tokens for you).

All bodies are JSON. Errors look like `{ "error": "BadRequestError", "message": "..." }`,
sometimes with more fields such as `fields`, `signInMethod`, or `attemptsLeft`.

| Method and path | Auth | Body | Success |
| --- | --- | --- | --- |
| `GET /health` | | | `200 { status: "ok" }` |
| `GET /auth/google` | | | Redirects to Google |
| `GET /auth/google/callback` | | | `201` new account or `200`, with a session |
| `POST /auth/register` | | `email, password, firstName, lastName, phone?` | `202 { registrationId, ... }`, code emailed |
| `POST /auth/register/verify` | | `registrationId, code` | `201` with a session |
| `POST /auth/register/resend` | | `registrationId` | `202`, new code emailed |
| `POST /auth/login` | | `email, password` | `200` with a session |
| `POST /auth/password/change` | Bearer | `currentPassword, newPassword` | `204`, other devices signed out |
| `POST /auth/password/forgot` | | `email` | Always `202`; code emailed to password accounts |
| `POST /auth/password/verify-code` | | `email, code` | `200 { resetToken, expiresIn }` |
| `POST /auth/password/reset` | | `resetToken, newPassword` | `200` with a session |
| `POST /auth/refresh` | | `refreshToken` | `200` with a new session |
| `POST /auth/logout` | Bearer | | `204`, every device signed out |
| `GET /auth/me` | Bearer | | `200 { user }` |
| `GET /categories` | | | `200 { categories }` |
| `GET /restaurants?category=&page=&limit=` | | | `200 { restaurants, page, limit, total }` |
| `GET /restaurants/:slug` | | | `200 { restaurant, menu }`, or `404` |

A session response looks like this:

```json
{
  "accessToken": "eyJ...",
  "refreshToken": "q3V...",
  "tokenType": "Bearer",
  "expiresIn": 900,
  "refreshTokenExpiresIn": 86400,
  "user": {
    "id": "b6c1...", "email": "sara@example.com", "firstName": "Sara", "lastName": "Adel",
    "phone": "+201001234567", "phoneVerified": false, "emailVerified": true
  }
}
```

Send the access token as `Authorization: Bearer <accessToken>`. When it expires, call
`/auth/refresh` with the refresh token. Each refresh returns a new refresh token, and the
old one stops working. A refresh token not used for a day expires, and the user must log in
again.

### Sign-up with email

1. `POST /auth/register`. The server emails an 8-digit code that is valid for 10 minutes and
   returns a `registrationId`. The client keeps it in memory for the next steps; it never
   comes from a link.
2. `POST /auth/register/verify` with `{ registrationId, code }`. Five wrong codes end the
   sign-up.
3. If the code didn't arrive or expired, `POST /auth/register/resend` with `{ registrationId }`
   (once a minute, 3 times per sign-up, within an hour of registering).

Each sign-up is separate. Registering the same email again starts another sign-up and never
changes the first, and a code verifies only the sign-up it was sent for. So nobody can swap
in their own password while the owner waits for the code. Once one sign-up is verified, the
others for that email are deleted.

Passwords need 8 to 128 characters. Phone numbers are optional and use international
format, for example `+201001234567`.

### Change password

`POST /auth/password/change` with the access token and `{ currentPassword, newPassword }`.
No email code is needed: the current password is the proof. The current tokens keep working; every other device is signed out, and the owner gets an
email. A wrong current password returns `400` with `fields.currentPassword` (not `401`, so
clients don't mistake it for an expired token). Google accounts get `409`.

### Forgot password

1. `POST /auth/password/forgot`. Always answers `202` with the same body. Password accounts get
   an 8-digit code valid for 10 minutes; Google accounts get a reminder to use Google. Asking
   again within a minute sends nothing new.
2. `POST /auth/password/verify-code` with the code. Any failure returns the same `400`; five
   wrong codes end the code. Success returns a `resetToken` valid for 10 minutes.
3. `POST /auth/password/reset` with the `resetToken` and `newPassword`. Every existing session
   ends, and the response is a new session for this device. The reset token works once.

### Browsing restaurants

1. `GET /categories` for the home screen.
2. `GET /restaurants?category=pizza` for a category's restaurants, 20 per page by default (at
   most 50). `isOpen` is true when the restaurant is taking orders and it is within its opening
   hours, in its own time zone.
3. `GET /restaurants/pizza-hut` for the restaurant page: details, opening hours, and the menu
   (sections, items, option groups, options).

Prices, fees, and minimum orders are whole numbers in the smallest currency unit (piasters):
`12500` is 125.00 EGP. An option adds its `extraPrice` to the item price, and the customer picks
`minSelect` to `maxSelect` options from each group. Sold-out items and options are shown with
`isAvailable: false`; removed ones are left out.

Restaurants and menus are read-only through the API for now. The data is written to the
database directly; see [prisma/README.md](prisma/README.md) for the tables.

### Rate limits

Over a limit, the API returns `429` with a `Retry-After` header.

| Endpoint | Per IP | Per email |
| --- | --- | --- |
| `POST /auth/login` | 20 per 15 min | 5 failed per 15 min |
| `POST /auth/register` | 10 per hour | 5 per hour |
| `POST /auth/register/verify` | 30 per 15 min | 5 wrong codes per sign-up |
| `POST /auth/register/resend` | 10 per hour | 3 per sign-up |
| `POST /auth/password/change` | 20 per 15 min | 5 wrong current passwords per 15 min (per user) |
| `POST /auth/password/forgot` | 10 per hour | 5 per hour |
| `POST /auth/password/verify-code` | 30 per 15 min | 5 wrong codes per code |
| `POST /auth/password/reset` | 10 per 15 min | |
| `POST /auth/refresh` | 60 per 15 min | |
| `GET /auth/google` | 20 per 15 min | |

## Tests

```bash
npm test          # unit and API tests, no database, Redis, or network needed
npm run test:db   # database constraint tests against DATABASE_URL (rolled back)
```

## Project structure

```
src/
  app.ts, index.ts   app setup and server start
  routes/            endpoints
  controllers/       HTTP handling
  services/          business rules and database queries
  middleware/        auth, Google OAuth, rate limits, validation, errors
  schemas/           types and request validation
  utilities/         errors, passwords, tokens, codes, email
  config/            settings from the environment
prisma/              database schema and migrations
tests/
```

## Roadmap

- [x] Google and email/password accounts
- [x] Email verification codes
- [x] Multi-device sessions with refresh tokens and logout
- [x] Change and reset password
- [ ] Real email delivery
- [ ] Profile updates and phone verification
- [x] Browsing restaurants and menus
- [ ] Managing restaurants and menus (CRM)
- [ ] Cart and checkout
- [ ] Orders and delivery tracking

## License

ISC
