# Food Ordering

A food ordering backend in the spirit of DoorDash, built step by step with Express 5,
TypeScript, Prisma 7, and PostgreSQL.

> **Status:** early development. Accounts, authentication, browsing restaurants and menus, the
> cart, cash checkout, and restaurant teams handling orders are done; editing menus through the API
> comes next.

## Features

- **Continue with Google**: OpenID Connect with PKCE, state, nonce, and a browser-bound
  cookie. The first login creates the account.
- **Email and password sign-up** confirmed with an 8-digit code sent by email. The account
  exists only after the code is verified, so nobody can claim someone else's email.
- **Change password** while logged in: keeps the current device signed in, signs out the
  others, and emails the owner.
- **Forgot password**: an 8-digit code by email, exchanged for a single-use reset token. The
  answer never reveals whether an email has an account. A reset signs out every device and
  emails the owner.
- **Sessions on multiple devices**: 15-minute access tokens and 1-day refresh tokens that
  rotate on every use. Logout signs out every device.
- **One login method per account**: an email registered with Google can't log in with a
  password, and the other way round. The API tells the client which method to use.
- **Works on several servers**: pending Google logins live in Redis, so any server can
  finish a login that another one started.
- **Abuse protection**: rate limits per IP, email, and account, argon2id password hashing, and
  login responses that take as long for unknown emails as for wrong passwords.
- **Restaurants and menus**: categories, restaurants with opening hours and an open/closed
  status in the restaurant's own time zone, and menus with sections, items, and shared option
  groups (sizes, extras) that work for any kind of restaurant. Browsing needs no login.
- **Cart**: one cart per customer from one restaurant, checked against the menu's rules (a
  required Size, at most 3 extras) and priced from the live menu every time it is read. When
  the menu changes, the cart lists the issues to fix (sold out, removed, restaurant closed,
  below the minimum order).
- **Checkout with cash on delivery**: the server re-checks and re-prices the cart, refuses a
  total the customer didn't see, and turns the cart into an order in one transaction. The order
  keeps copies of names and prices, so later menu changes never change it. A double tap on
  "Place order" can't create two orders.
- **Order history and cancelling** while the order is still placed.
- **Restaurant teams**: members with a role per restaurant see incoming orders and accept, reject,
  prepare, and send them out. Every status change is recorded with who made it and when, and two
  people acting at once can't both win.
- **Database constraints** for normalized emails, E.164 phone numbers, hashed tokens and
  codes, cart lines that match their cart's restaurant, and order totals that add up.

## Getting started

### Requirements

- Node.js 22.12 or later in the 22 line, or 24 or later (Prisma 7 does not support 23)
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
npm run db:seed         # optional: sample categories, restaurants, and menus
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
| `PORT` | no | 1 to 65535. Defaults to `3000` |
| `NODE_ENV` | no | `production` is refused until real emails are set up (see below) |

Generate a random secret with:

```bash
node -e "console.log(require('node:crypto').randomBytes(64).toString('base64url'))"
```

The server refuses to start, and lists what to fix, when a secret is missing or too short or
`PORT` is invalid.

> Emails are not sent yet. In development, verification codes are printed to the server
> console. With `NODE_ENV=production` the server refuses to start until an email provider is
> added in `src/utilities/email.ts`.

### Running a build

`npm start` runs the compiled app and does not build it. Build with the development packages
installed, then remove them. `DATABASE_URL` must be set for the build too, although the build
does not connect:

```bash
npm ci
npm run build
npm prune --omit=dev
npm run db:deploy    # apply new migrations
npm start
```

Behind a load balancer, set `TRUST_PROXY_HOPS`. Without it every customer shares one rate limit;
the log then shows `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR`.

## API

To try the API in Apidog, Postman, or Swagger UI, import
[docs/api/openapi.json](docs/api/openapi.json) (full spec with schemas and examples) or
[docs/api/food-ordering.postman_collection.json](docs/api/food-ordering.postman_collection.json)
(ready-to-send requests that save the tokens for you).

All bodies are JSON. Errors look like `{ "error": "BadRequestError", "message": "..." }`,
sometimes with more fields such as `fields`, `signInMethod`, `attemptsLeft`, `issues`, or `status`.
The two Google routes answer their own failures with only a `message`.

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
| `GET /cart` | Bearer | | `200 { cart }`; `cart` is `null` when empty |
| `POST /cart/items` | Bearer | `menuItemId, quantity?, optionIds?, note?` | `200 { cart }` |
| `PATCH /cart/items/:id` | Bearer | `quantity?, note?` | `200 { cart }` |
| `DELETE /cart/items/:id` | Bearer | | `200 { cart }` |
| `DELETE /cart` | Bearer | | `204` |
| `POST /orders` | Bearer | `address, phone, paymentMethod, note?, expectedTotal` | `201 { order }` |
| `GET /orders?page=&limit=` | Bearer | | `200 { orders, page, limit, total }` |
| `GET /orders/:id` | Bearer | | `200 { order }`, or `404` |
| `POST /orders/:id/cancel` | Bearer | | `200 { order }`, or `409` once it is no longer `placed` |
| `GET /merchant/restaurants` | Bearer | | `200 { restaurants }`: where I work, with my role in each |
| `GET /merchant/restaurants/:restaurantId/orders?tab=&page=&limit=` | Team | | `200 { orders, page, limit, total }` |
| `GET /merchant/restaurants/:restaurantId/orders/:orderId` | Team | | `200 { order }` with its `history` |
| `PATCH /merchant/restaurants/:restaurantId/orders/:orderId` | Team | `status, reason?` | `200 { order }`, or `409` if it already moved |

**Team** means a Bearer token of someone on that restaurant's team; everyone else gets a `404`.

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
No email code is needed: the current password is the proof. The current tokens keep working; every
other device is signed out, and the owner gets an email. A wrong current password returns `400`
with `fields.currentPassword` (not `401`, so clients don't mistake it for an expired token).
Google accounts get `409`.

### Forgot password

1. `POST /auth/password/forgot`. Always answers `202` with the same body. Password accounts get
   an 8-digit code valid for 10 minutes, at most one a minute; Google accounts get a reminder to
   use Google.
2. `POST /auth/password/verify-code` with the code. Any failure returns the same `400`; five
   wrong codes end the code. Success returns a `resetToken` valid for 10 minutes.
3. `POST /auth/password/reset` with the `resetToken` and `newPassword`. Every existing session
   ends, the owner gets an email about the change, and the response is a new session for this
   device. The reset token works once.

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

Restaurants and menus are read-only through the API for now. `npm run db:seed` adds Buffalo
Burger and Pizza Hut with sample menus; other data is written to the database directly. See
[prisma/README.md](prisma/README.md) for the tables.

### Cart

The cart lives on the server, so it follows the customer across devices. Every cart request
needs the access token.

1. `POST /cart/items` with `{ menuItemId, quantity, optionIds, note }` for each item. The options
   must come from the item's option groups, `minSelect` to `maxSelect` from each. Adding the same
   item with the same options and note again adds to that line (at most 20 of an item); anything
   different is a new line (at most 30).
2. `GET /cart` returns the lines with today's prices, the subtotal, delivery fee, total, and
   `issues`. Adding, changing, and removing a line return the same cart, so the app doesn't need to
   ask again.
3. `PATCH /cart/items/:id` changes a line's quantity or note; `DELETE /cart/items/:id` removes it.
   To change a line's options, remove it and add the item again.

A cart holds one restaurant. Adding an item from another one returns `409
CartRestaurantConflictError` with the cart's current restaurant: ask the customer, then
`DELETE /cart` and add again. Removing the last line also empties the cart.

Prices are not stored in the cart. They are read from the menu every time, so the cart always
shows what the order would cost now. When something changes, `issues` says what to fix:

| Code | Meaning |
| --- | --- |
| `restaurant_unavailable` | The restaurant was removed from the app |
| `restaurant_closed` | Its switch is off or it is outside its opening hours. Adding items is still allowed |
| `item_unavailable` | An item is sold out or no longer on the menu (`cartItemId` says which) |
| `option_unavailable` | A chosen option is sold out or no longer offered |
| `options_changed` | The item's choices changed, so the chosen options no longer fit |
| `below_minimum` | The subtotal is under the restaurant's minimum order |

`canCheckout` is true when there are no issues.

### Placing an order

`POST /orders` is the checkout. The client sends only what the cart doesn't know:

```json
{
  "address": { "area": "Maadi", "street": "9 Road 233", "building": "12", "floor": "3", "apartment": "7" },
  "phone": "01012345678",
  "paymentMethod": "cash",
  "note": "Ring twice, please.",
  "expectedTotal": 45500
}
```

`expectedTotal` is the cart `total` the customer saw. The server never takes prices from the
client: in one transaction it locks the cart, checks it, prices it from the menu again, creates
the order with copies of every name and price, and deletes the cart.

- Any cart issue: `409 CartIssuesError` with the `issues` and the current `cart`.
- A total other than `expectedTotal` (a price changed meanwhile): `409 PriceChangedError` with
  the current `cart`. Show the new total, and send it if the customer agrees.
- An empty cart: `409 CartEmptyError`. This is also what a second tap on "Place order" gets,
  so only one order is ever made.

The address has `area`, `street`, and `building` (required), `floor`, `apartment`, `landmark`,
and `notes` (optional), and optional `latitude` and `longitude` (both or neither). The phone is
an Egyptian mobile number in local (`01012345678`) or international (`+201012345678`) form and
is stored internationally. Payment is `cash` only for now.

Orders have a short `number` to show (`#1001`) and a `status`, which the restaurant moves along
(see below). A rejected order has a `rejectReason` to show the customer. `GET /orders` lists the
customer's orders, newest first. `POST /orders/:id/cancel` works while the order is `placed`
(`canCancel` is true). Another customer's order is always `404`.

### Restaurant teams

Anyone with an account can be on a restaurant's team, with one role per restaurant: `owner`,
`manager`, or `staff`. All three can handle orders; the roles will differ once menus can be edited.
Add someone, or change their role, from the command line (they sign up first):

```bash
npm run member:add -- mona@example.com buffalo-burger owner
```

Remove someone from the team (their account stays):

```bash
npm run member:remove -- mona@example.com buffalo-burger
```

Membership is read from the database on every request, so they lose access at once.

The order list has three tabs:

| `tab` | Orders | Sorted |
| --- | --- | --- |
| `new` (default) | `placed` | Oldest first |
| `in_progress` | `accepted`, `preparing` | Oldest first |
| `done` | `out_for_delivery`, `delivered`, `rejected`, `cancelled` | Newest first |

One order also shows the customer's phone and address, and a `history` of every status with who set
it and when. `PATCH` moves an order with `{ "status": "accepted" }`, or rejects it with
`{ "status": "rejected", "reason": "We ran out of dough." }`:

```
placed → accepted → preparing → out_for_delivery
   ├→ rejected  (by the restaurant, with a reason)
   └→ cancelled (by the customer)
```

Steps can't be skipped or reversed. When the order has already moved (a colleague was faster, or
the customer cancelled), the answer is `409 OrderStatusConflictError` with the current `status`.
Nothing sets `delivered` yet.

### Rate limits

Over a limit, the API returns `429` with a `Retry-After` header. Counts are kept in each server's
memory: they reset on restart and are not shared between servers.

| Endpoint | Per IP | Per email, code, or account |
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
| `POST`, `PATCH`, `DELETE /cart/items` | | 300 per 15 min (per user) |
| `POST /orders` | | 20 per hour (per user) |
| `PATCH /merchant/.../orders/:orderId` | | 600 per 15 min (per user) |

## Tests

```bash
npm test          # unit and API tests, no database, Redis, or network needed
npm run test:db   # constraint, query, and concurrency tests against DATABASE_URL
```

`test:db` rolls back what it writes, except for its two concurrency tests: they save their own test
rows and delete them at the end. Use a development database.

## Project structure

```
src/
  app.ts, index.ts   app setup and server start
  routes/            endpoints
  controllers/       HTTP handling
  services/          business rules and database queries
  middleware/        auth, team membership, Google OAuth, rate limits, validation, errors
  schemas/           types and request validation
  utilities/         errors, passwords, tokens, codes, email, opening hours
  config/            settings from the environment
  db/                PostgreSQL (Prisma) and Redis clients
prisma/              database schema, migrations, and the sample-data seed
scripts/             API docs generator and the member:add and member:remove commands
docs/api/            generated OpenAPI spec and Postman collection
tests/               API tests and database tests
```

## Roadmap

- [x] Google and email/password accounts
- [x] Email verification codes
- [x] Multi-device sessions with refresh tokens and logout
- [x] Change and reset password
- [ ] Real email delivery
- [ ] Profile updates and phone verification
- [x] Browsing restaurants and menus
- [x] Cart and cash checkout
- [x] Order history and cancelling
- [x] Restaurant teams: accept, reject, and move incoming orders
- [ ] Restaurant teams: edit menus and settings, invite members
- [ ] Card payments
- [ ] Delivery and order tracking

## License

ISC
