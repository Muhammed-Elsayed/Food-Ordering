# Database

PostgreSQL, managed with Prisma 7. Models are in `prisma/schema` (one file per model) and
migrations in `prisma/migrations`. The generated client is written to `src/db/generated`
during `npm run build`. `prisma.config.ts` points the CLI at these folders and reads
`DATABASE_URL` from the environment or `.env`; it must be set even for the build.

## Local setup

1. Install and start PostgreSQL.
2. Create a database and a role that owns it. Don't use a superuser:

   ```sql
   CREATE ROLE food_ordering LOGIN PASSWORD 'choose-a-password';
   CREATE DATABASE food_ordering OWNER food_ordering;
   ```

   `npm run db:migrate` also needs to create a temporary shadow database, so give the role
   `CREATEDB` in development (`ALTER ROLE food_ordering CREATEDB;`).
3. Put the URL in `.env`. URL-encode special characters in the password:

   ```env
   DATABASE_URL=postgresql://food_ordering:choose-a-password@localhost:5432/food_ordering?schema=public
   ```

4. Apply the migrations and check the connection:

   ```bash
   npm run db:deploy
   npm run db:check
   ```

5. Optionally add sample data: the Burger and Pizza categories, and Buffalo Burger and Pizza
   Hut with full menus (sizes, extras, one sold-out item):

   ```bash
   npm run db:seed
   ```

   The seed (`prisma/seed.ts`) gives every row a fixed id derived from its name, so running it
   again resets those rows to the seed's values instead of adding copies. Rows you add yourself
   are left alone. `npx prisma migrate reset` also runs it after re-creating the database.

   Don't re-run the seed on a live database: it overwrites the prices, availability, and opening
   hours of the seeded restaurants.

## Changing the schema

Edit or add a file in `prisma/schema`, then create a migration and regenerate the client:

```bash
npm run db:migrate -- --name describe_the_change
npm run db:generate
```

- `db:deploy` applies existing migrations; `db:migrate` creates new ones (it needs an
  interactive terminal).
- Never edit an applied migration, not even its comments. Prisma checksums every file.
- Prisma can't express CHECK constraints or partial indexes. Add them by hand to the
  generated `migration.sql` before applying it.
- Don't use `prisma db push`; it bypasses the migration history.
- `npm run db:studio` opens Prisma's database browser.

## Tables

### `users`

| Column | Notes |
| --- | --- |
| `id` | UUID |
| `email` | Unique, stored trimmed and lowercase |
| `first_name`, `last_name` | Optional (Google may not send them), never blank |
| `phone` | Optional, E.164 format (`+201001234567`) |
| `phone_verified` | Requires `phone`. Verified phones are unique |
| `email_verified` | True for Google accounts and verified sign-ups |
| `is_active` | False blocks login, refresh, and existing sessions |
| `password_hash` | argon2id, for password accounts |
| `google_sub` | Unique Google account ID, for Google accounts |
| `created_at`, `updated_at` | Timestamps |

At least one of `password_hash` and `google_sub` must be set. The app always sets exactly
one, because accounts are never linked. Phones are unique only once verified (partial index
`users_verified_phone_unique`), so typing someone else's number can't block its owner.

### `sessions`

One row per logged-in device.

| Column | Notes |
| --- | --- |
| `id` | UUID, carried in access tokens as `sid` |
| `user_id` | The user; deleting a user deletes their sessions |
| `refresh_token_hash` | Unique SHA-256 hex digest of the refresh token, never the token itself |
| `expires_at` | One day after the last login or refresh |
| `created_at`, `updated_at` | Timestamps |

A refresh updates the row only if it still has the old hash, so only one of two parallel
refreshes with the same token succeeds. Logout deletes all of a user's rows. Expired rows
are removed the next time that user logs in.

### `email_codes`

One-time 8-digit password-reset codes sent by email, at most one per email and purpose.
Sign-up codes are stored on `pending_registrations`.

| Column | Notes |
| --- | --- |
| `email` | Stored trimmed and lowercase |
| `purpose` | Enum `email_code_purpose`: `password_reset`. Key: (`email`, `purpose`) |
| `code_hash` | HMAC-SHA256 of `purpose:email:code`, keyed with `OTP_SECRET_KEY`. A code only works for its purpose |
| `code_sent_at` | For the 60-second cooldown between codes |
| `expires_at` | 10 minutes after the code was sent |
| `attempts` | Wrong guesses for the current code, at most 5; counted before comparing |
| `created_at` | Timestamp |

Sending a new code replaces the row and resets `attempts`. A row is deleted once its code is
used, and expired rows are deleted whenever any code is sent. To add a new kind of code, add a
value to the enum in a migration.

### `pending_registrations`

An email/password sign-up waiting for its code, one row per sign-up. The user row is created
only after the code is verified, with the details of the row whose code was entered.

| Column | Notes |
| --- | --- |
| `id` | Primary key, random UUID. The `registrationId` the client sends to verify and resend |
| `email` | Stored trimmed and lowercase. Not unique: each sign-up for an email is its own row (indexed) |
| `password_hash` | argon2id |
| `first_name`, `last_name` | Never blank |
| `phone` | Optional, E.164 |
| `code_hash` | HMAC-SHA256 of `register:id:code`, keyed with `OTP_SECRET_KEY`. A code verifies only its own row |
| `code_sent_at` | For the 60-second cooldown between codes |
| `expires_at` | 10 minutes after the code was sent |
| `attempts` | Wrong codes for this sign-up, at most 5, across resends |
| `resends` | New codes sent, at most 3 |
| `created_at` | A sign-up can be finished or resent for an hour |

A row is never changed by another sign-up: that is what stops someone from replacing the
password behind a code the owner already received. When a sign-up is verified, every row
for that email is deleted. Rows older than an hour are deleted whenever anyone signs up.

### Restaurants and menus

```
categories ──< restaurant_categories >── restaurants
restaurants ──< opening_hours
restaurants ──< menu_sections ──< menu_items ──< menu_item_option_groups >── option_groups ──< menu_options
restaurants ──< option_groups      (──< means "has many")
```

Money columns (`delivery_fee`, `minimum_order`, `price`, `extra_price`) are whole amounts in
the smallest unit of the restaurant's `currency` (piasters for EGP), never negative. Rows
customers should not see are hidden with `is_active = false` rather than deleted, so carts and
orders that point at them keep working. Deleting a restaurant deletes its whole menu.

| Table | Notes |
| --- | --- |
| `categories` | `slug` is unique, lowercase with hyphens (`pizza`). `sort_order` and `is_active` control the home screen |
| `restaurants` | Unique `slug`. `currency` (ISO 4217, default `EGP`), `delivery_fee`, `minimum_order`, `delivery_minutes_min/max`, `time_zone` (default `Africa/Cairo`). `is_accepting_orders` is the restaurant's switch; `is_active = false` hides it |
| `restaurant_categories` | Many-to-many: a restaurant can be in several categories |
| `opening_hours` | One row per period: `day_of_week` (0 = Sunday), `opens_at` and `closes_at` in minutes from midnight. `closes_at <= opens_at` ends the next day; `0` to `1440` is all day. A day with no rows is closed |
| `menu_sections` | Headings such as "Pizzas" or "Drinks", ordered by `sort_order` |
| `menu_items` | `price`. `is_available = false` is sold out (still shown); `is_active = false` removes it. A composite foreign key keeps an item in a section of its own restaurant |
| `option_groups` | A choice such as Size: pick `min_select` to `max_select` options (`min_select >= 1` makes it required). Belongs to a restaurant and is shared by its items |
| `menu_item_option_groups` | Attaches groups to items in `sort_order`. `restaurant_id` is part of both foreign keys, so an item can only use its own restaurant's groups |
| `menu_options` | One choice in a group, with `extra_price` added to the item price, `is_available`, and `is_active` |

The API only reads these tables for now. Branches with their own locations and hours come
later; opening hours will move to them.

### Carts

```
users ──1 carts >── restaurants
carts ──< cart_items >── menu_items
cart_items ──< cart_item_options >── menu_options
```

A cart stores what the customer chose, never prices: it is priced from the menu every time it
is read, so it always shows what an order would cost now.

| Table | Notes |
| --- | --- |
| `carts` | At most one per user (unique `user_id`), holding one restaurant. Deleted when its last line is removed and when it becomes an order |
| `cart_items` | One line: `menu_item_id`, `quantity` (1 to 20), optional `note` (at most 200 characters, never blank). `restaurant_id` is part of both foreign keys (to `carts` and to `menu_items`), so a line can only hold an item from the cart's own restaurant |
| `cart_item_options` | The options chosen for a line. That they belong to the item's option groups, within each group's min and max, is checked by the app |

Every change to a cart, and checkout, starts by locking the user's `carts` row (an `UPDATE` that
holds the row lock until the transaction ends, like `SELECT ... FOR UPDATE`). Requests on the
same cart therefore run one at a time: two taps on "Place order" make one order, and two first
adds at once make one cart.

### Orders

```
users ──< orders >── restaurants
orders ──< order_items ──< order_item_options
```

An order is a copy of the cart at checkout: names and prices are copied, not referenced, so
later menu changes never change an order. Orders are never deleted. A user or restaurant that
has orders can't be deleted (`ON DELETE RESTRICT`): deactivate it instead.

| Table | Notes |
| --- | --- |
| `orders` | `number` is the short number shown to people, from a sequence that starts at 1001. Numbers only go up, but they can skip: a failed or rolled-back insert uses one too. `status` (enum `order_status`: `placed`, `accepted`, `preparing`, `out_for_delivery`, `delivered`, `cancelled`, `rejected`), `payment_method` (enum `payment_method`: `cash`; card comes later), `currency`, `subtotal`, `delivery_fee`, and `total`, which must equal `subtotal + delivery_fee`. The delivery `phone` (E.164) and address (`area`, `street`, `building`, optional `floor`, `apartment`, `landmark`, `address_notes`, and `latitude`/`longitude` together or not at all) are entered at checkout and stored only here. `cancelled_at` is set exactly when the status is `cancelled` |
| `order_items` | `name`, `item_price` (the item alone), `unit_price` (with options, never less than `item_price`), `quantity`, `line_total` (= `unit_price × quantity`), `note`, and `position` to keep the cart's order. `menu_item_id` is only a link back to the menu and becomes null if that menu item is deleted |
| `order_item_options` | `group_name`, `name`, and `extra_price` as they were, plus `position`. `menu_option_id` becomes null if the option is deleted |
| `order_events` | One row per status the order reached: `status`, `changed_by_id` (null if that account is deleted), and `created_at`. Unique per order and status, because an order never returns to a status |

Every status change is an `UPDATE ... WHERE status = <the step before>`, in one transaction with
its `order_events` row. If the restaurant and the customer act at the same moment, the first one
wins and the other changes nothing. `reject_reason` is set exactly when the status is `rejected`.
Nothing sets `delivered` yet.

### Restaurant members

`restaurant_members` links `users` to `restaurants` with a `role` (enum `restaurant_role`: `owner`,
`manager`, `staff`), one row per person and restaurant. The role is on the membership, not the user,
so one person can have different roles at two restaurants. Add members with `npm run member:add`
and remove them with `npm run member:remove`.

## Verification

```bash
npm run db:validate   # schema is valid
npm run db:check      # the app can connect
npm run test:db       # constraint tests, inside a transaction that is rolled back
```

`test:db` also runs two concurrency tests that need committed rows on separate connections: they
create their own user and restaurant, send parallel requests (cart adds and checkouts; accept,
reject, and cancel), and delete what they created at the end. Each run advances the order number sequence, so local order numbers skip.
