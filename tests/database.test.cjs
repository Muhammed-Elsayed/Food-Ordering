const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

// Runs against the local database (npm run test:db) and rolls back everything it writes.
test('PostgreSQL constraints for users, sessions, pending registrations, and email codes', {
  skip: process.env.RUN_DB_TESTS !== '1',
}, async () => {
  const { database } = require('../dist/db/index.js');
  const marker = new Error('Rollback test data');
  try {
    await database.connect();
    await assert.rejects(database.client.$transaction(async (tx) => {
      const suffix = randomUUID();
      async function rejected(operation) {
        await tx.$executeRawUnsafe('SAVEPOINT constraint_check');
        await assert.rejects(operation);
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT constraint_check');
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT constraint_check');
      }

      const user = await tx.user.create({ data: {
        email: `google-${suffix}@example.invalid`, googleSub: `test-${suffix}`, firstName: 'Test', lastName: 'Customer',
      } });
      assert.equal(user.passwordHash, null);
      assert.equal(user.isActive, true);
      assert.match(user.id, /^[0-9a-f-]{36}$/);
      const passwordUser = await tx.user.create({ data: {
        email: `password-${suffix}@example.invalid`, passwordHash: 'test-password-hash',
      } });
      assert.equal(passwordUser.googleSub, null);

      // Users: a login method, unique and normalized emails, unique Google accounts.
      await rejected(() => tx.user.create({ data: { email: `empty-${suffix}@example.invalid` } }));
      await rejected(() => tx.user.create({ data: { email: user.email, googleSub: `other-${suffix}` } }));
      await rejected(() => tx.user.create({ data: { email: `other-${suffix}@example.invalid`, googleSub: user.googleSub } }));
      await rejected(() => tx.user.create({ data: { email: `UPPER-${suffix}@example.invalid`, passwordHash: 'test-hash' } }));

      // Phone: E.164 when present, verifiable only when set, unique only once verified.
      await rejected(() => tx.user.update({ where: { id: user.id }, data: { phone: '01001234567' } }));
      await rejected(() => tx.user.update({ where: { id: user.id }, data: { phoneVerified: true } }));
      const phone = `+1555${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
      await tx.user.update({ where: { id: passwordUser.id }, data: { phone } });
      await tx.user.update({ where: { id: user.id }, data: { phone, phoneVerified: true } });
      await rejected(() => tx.user.update({ where: { id: passwordUser.id }, data: { phoneVerified: true } }));

      // Sessions: hashed refresh tokens only, unique, conditional rotation, deleted with the user.
      const expiresAt = new Date(Date.now() + 60_000);
      const session = await tx.session.create({ data: {
        id: randomUUID(), userId: user.id, refreshTokenHash: 'a'.repeat(64), expiresAt,
      } });
      await rejected(() => tx.session.create({ data: {
        id: randomUUID(), userId: user.id, refreshTokenHash: 'raw-token', expiresAt,
      } }));
      await rejected(() => tx.session.create({ data: {
        id: randomUUID(), userId: passwordUser.id, refreshTokenHash: 'a'.repeat(64), expiresAt,
      } }));
      await rejected(() => tx.session.create({ data: {
        id: randomUUID(), userId: randomUUID(), refreshTokenHash: 'c'.repeat(64), expiresAt,
      } }));
      const rotation = {
        where: { id: session.id, refreshTokenHash: 'a'.repeat(64), expiresAt: { gt: new Date() } },
        data: { refreshTokenHash: 'b'.repeat(64), expiresAt },
      };
      assert.equal((await tx.session.updateMany(rotation)).count, 1);
      assert.equal((await tx.session.updateMany(rotation)).count, 0);
      await tx.user.delete({ where: { id: user.id } });
      assert.equal(await tx.session.count({ where: { id: session.id } }), 0);

      // Pending registrations: one row per sign-up (several per email), normalized email, real
      // names, E.164 phone, hashed code, counts >= 0.
      const pending = {
        id: randomUUID(), email: `pending-${suffix}@example.invalid`, passwordHash: 'test-password-hash',
        firstName: 'Sara', lastName: 'Adel', codeHash: 'd'.repeat(64), codeSentAt: new Date(), expiresAt,
      };
      const another = () => ({ ...pending, id: randomUUID() });
      await tx.pendingRegistration.create({ data: pending });
      await tx.pendingRegistration.create({ data: another() });
      assert.equal(await tx.pendingRegistration.count({ where: { email: pending.email } }), 2);
      assert.deepEqual(await tx.pendingRegistration.findUnique({ where: { id: pending.id }, select: { attempts: true, resends: true } }),
        { attempts: 0, resends: 0 });
      await rejected(() => tx.pendingRegistration.create({ data: pending }));
      await rejected(() => tx.pendingRegistration.create({ data: { ...another(), id: 'not-a-uuid' } }));
      await rejected(() => tx.pendingRegistration.create({ data: { ...another(), email: pending.email.toUpperCase() } }));
      await rejected(() => tx.pendingRegistration.create({ data: { ...another(), firstName: '  ' } }));
      await rejected(() => tx.pendingRegistration.create({ data: { ...another(), phone: '01001234567' } }));
      await rejected(() => tx.pendingRegistration.create({ data: { ...another(), codeHash: '12345678' } }));
      await rejected(() => tx.pendingRegistration.create({ data: { ...another(), attempts: -1 } }));
      await rejected(() => tx.pendingRegistration.create({ data: { ...another(), resends: -1 } }));

      // Email codes (password reset only): one per email and purpose, normalized email, hashed code, attempts >= 0.
      const code = { email: pending.email, purpose: 'password_reset', codeHash: 'd'.repeat(64), codeSentAt: new Date(), expiresAt };
      await tx.emailCode.create({ data: code });
      assert.equal((await tx.emailCode.findUnique({ where: { email_purpose: { email: code.email, purpose: 'password_reset' } } })).attempts, 0);
      await rejected(() => tx.emailCode.create({ data: code }));
      await rejected(() => tx.emailCode.create({ data: { ...code, email: `x-${code.email}`, purpose: 'register' } }));
      await rejected(() => tx.emailCode.create({ data: { ...code, email: pending.email.toUpperCase() } }));
      await rejected(() => tx.emailCode.create({ data: { ...code, email: `x-${code.email}`, codeHash: '123456' } }));
      await rejected(() => tx.emailCode.create({ data: { ...code, email: `x-${code.email}`, attempts: -1 } }));
      throw marker;
    }, { timeout: 10_000 }), error => error === marker);
  } finally {
    await database.disconnect();
  }
});

// Runs the real catalog services against PostgreSQL, inside a transaction that is rolled back.
test('PostgreSQL constraints and queries for categories, restaurants, and menus', {
  skip: process.env.RUN_DB_TESTS !== '1',
}, async () => {
  const { database } = require('../dist/db/index.js');
  const { CategoryService } = require('../dist/services/category-service.js');
  const { RestaurantService } = require('../dist/services/restaurant-service.js');
  const marker = new Error('Rollback test data');
  try {
    await database.connect();
    await assert.rejects(database.client.$transaction(async (tx) => {
      const suffix = randomUUID().slice(0, 8);
      async function rejected(operation) {
        await tx.$executeRawUnsafe('SAVEPOINT constraint_check');
        await assert.rejects(operation);
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT constraint_check');
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT constraint_check');
      }

      const category = await tx.category.create({ data: { slug: `test-${suffix}`, name: 'Test food' } });
      const hidden = await tx.category.create({ data: { slug: `hidden-${suffix}`, name: 'Hidden', isActive: false } });
      const restaurantData = { name: 'Test Kitchen', deliveryFee: 2500, deliveryMinutesMin: 30, deliveryMinutesMax: 45 };
      const restaurant = await tx.restaurant.create({ data: {
        ...restaurantData, slug: `kitchen-${suffix}`, currency: 'EGP',
        categories: { create: [{ categoryId: category.id }, { categoryId: hidden.id }] },
        openingHours: { create: [0, 1, 2, 3, 4, 5, 6].map(dayOfWeek => ({ dayOfWeek, opensAt: 0, closesAt: 1440 })) },
      } });
      const other = await tx.restaurant.create({ data: { ...restaurantData, slug: `other-${suffix}` } });

      // Slugs, names, money, delivery times, and opening hours.
      await rejected(() => tx.category.create({ data: { slug: `Upper-${suffix}`, name: 'Bad' } }));
      await rejected(() => tx.category.create({ data: { slug: category.slug, name: 'Duplicate' } }));
      await rejected(() => tx.restaurant.create({ data: { ...restaurantData, slug: `bad--slug-${suffix}` } }));
      await rejected(() => tx.restaurant.create({ data: { ...restaurantData, slug: `blank-${suffix}`, name: '  ' } }));
      await rejected(() => tx.restaurant.create({ data: { ...restaurantData, slug: `fee-${suffix}`, deliveryFee: -1 } }));
      await rejected(() => tx.restaurant.create({ data: { ...restaurantData, slug: `cur-${suffix}`, currency: 'egp' } }));
      await rejected(() => tx.restaurant.create({ data: { ...restaurantData, slug: `eta-${suffix}`, deliveryMinutesMax: 20 } }));
      await rejected(() => tx.restaurant.create({ data: { ...restaurantData, slug: `tel-${suffix}`, phone: '0100' } }));
      await rejected(() => tx.openingHours.create({ data: { restaurantId: other.id, dayOfWeek: 7, opensAt: 0, closesAt: 60 } }));
      await rejected(() => tx.openingHours.create({ data: { restaurantId: other.id, dayOfWeek: 1, opensAt: 600, closesAt: 600 } }));
      await rejected(() => tx.openingHours.create({ data: { restaurantId: other.id, dayOfWeek: 1, opensAt: 1440, closesAt: 60 } }));
      await rejected(() => tx.openingHours.create({ data: { restaurantId: restaurant.id, dayOfWeek: 1, opensAt: 0, closesAt: 60 } }));

      // Menu: items stay in their restaurant's sections, and use only their restaurant's option groups.
      const section = await tx.menuSection.create({ data: { restaurantId: restaurant.id, name: 'Mains', sortOrder: 1 } });
      const drinks = await tx.menuSection.create({ data: { restaurantId: restaurant.id, name: 'Drinks', sortOrder: 2 } });
      const otherSection = await tx.menuSection.create({ data: { restaurantId: other.id, name: 'Mains' } });
      const item = await tx.menuItem.create({ data: { restaurantId: restaurant.id, sectionId: section.id, name: 'Burger', price: 12000 } });
      await tx.menuItem.create({ data: { restaurantId: restaurant.id, sectionId: drinks.id, name: 'Old drink', price: 1000, isActive: false } });
      await rejected(() => tx.menuItem.create({ data: { restaurantId: restaurant.id, sectionId: otherSection.id, name: 'Stray', price: 100 } }));
      await rejected(() => tx.menuItem.create({ data: { restaurantId: restaurant.id, sectionId: section.id, name: 'Free?', price: -1 } }));
      const size = await tx.optionGroup.create({ data: { restaurantId: restaurant.id, name: 'Size', minSelect: 1, maxSelect: 1 } });
      const otherGroup = await tx.optionGroup.create({ data: { restaurantId: other.id, name: 'Extras' } });
      await rejected(() => tx.optionGroup.create({ data: { restaurantId: restaurant.id, name: 'Bad', minSelect: 2, maxSelect: 1 } }));
      await rejected(() => tx.optionGroup.create({ data: { restaurantId: restaurant.id, name: 'Bad', maxSelect: 0 } }));
      await tx.menuItemOptionGroup.create({ data: { menuItemId: item.id, optionGroupId: size.id, restaurantId: restaurant.id } });
      await rejected(() => tx.menuItemOptionGroup.create({ data: {
        menuItemId: item.id, optionGroupId: otherGroup.id, restaurantId: restaurant.id,
      } }));
      await rejected(() => tx.menuItemOptionGroup.create({ data: {
        menuItemId: item.id, optionGroupId: otherGroup.id, restaurantId: other.id,
      } }));
      await tx.menuOption.create({ data: { optionGroupId: size.id, name: 'Large', extraPrice: 3000, sortOrder: 2 } });
      await tx.menuOption.create({ data: { optionGroupId: size.id, name: 'Single', sortOrder: 1 } });
      await rejected(() => tx.menuOption.create({ data: { optionGroupId: size.id, name: 'Bad', extraPrice: -5 } }));

      // The services, through Prisma, against the real tables.
      const db = { client: tx };
      const categories = await new CategoryService(db).list();
      assert.equal(categories.some(c => c.slug === category.slug), true);
      assert.equal(categories.some(c => c.slug === hidden.slug), false);

      const restaurants = new RestaurantService(db);
      const page = await restaurants.list({ category: category.slug, page: 1, limit: 20 });
      assert.equal(page.total, 1);
      assert.equal(page.restaurants[0].slug, restaurant.slug);
      assert.deepEqual(page.restaurants[0].categories, [{ slug: category.slug, name: 'Test food' }]);
      assert.equal(page.restaurants[0].isOpen, true);
      assert.equal((await restaurants.list({ category: hidden.slug, page: 1, limit: 20 })).total, 0);

      const { restaurant: details, menu } = await restaurants.findBySlug(restaurant.slug);
      assert.equal(details.openingHours.length, 7);
      assert.deepEqual(details.openingHours[0], { dayOfWeek: 0, opens: '00:00', closes: '24:00' });
      assert.deepEqual(menu.map(s => s.name), ['Mains']);
      assert.deepEqual(menu[0].items[0].optionGroups[0].options.map(o => o.name), ['Single', 'Large']);
      await tx.restaurant.update({ where: { id: restaurant.id }, data: { isActive: false } });
      await assert.rejects(restaurants.findBySlug(restaurant.slug), { status: 404 });

      // Deleting a restaurant deletes its menu.
      await tx.restaurant.delete({ where: { id: restaurant.id } });
      assert.equal(await tx.menuOption.count({ where: { optionGroupId: size.id } }), 0);
      throw marker;
    }, { timeout: 10_000 }), error => error === marker);
  } finally {
    await database.disconnect();
  }
});

const allDay = [0, 1, 2, 3, 4, 5, 6].map(dayOfWeek => ({ dayOfWeek, opensAt: 0, closesAt: 1440 }));
const address = { area: 'Maadi', street: '9 Road 233', building: '12', floor: null, apartment: null, landmark: null, notes: null, latitude: null, longitude: null };
// Lets a service run against a transaction client, which has no $transaction of its own.
const insideTransaction = tx => ({ client: new Proxy(tx, { get: (target, key) => key === '$transaction' ? work => work(target) : target[key] }) });

// Runs the cart and order services against PostgreSQL, inside a transaction that is rolled back.
test('PostgreSQL constraints and queries for carts and orders', {
  skip: process.env.RUN_DB_TESTS !== '1',
}, async () => {
  const { database } = require('../dist/db/index.js');
  const { CartService } = require('../dist/services/cart-service.js');
  const { OrderService } = require('../dist/services/order-service.js');
  const marker = new Error('Rollback test data');
  try {
    await database.connect();
    await assert.rejects(database.client.$transaction(async (tx) => {
      const suffix = randomUUID().slice(0, 8);
      async function rejected(operation) {
        await tx.$executeRawUnsafe('SAVEPOINT constraint_check');
        await assert.rejects(operation, `Expected a rejection: ${operation}`);
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT constraint_check');
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT constraint_check');
      }

      const user = await tx.user.create({ data: { email: `cart-${suffix}@example.invalid`, passwordHash: 'test-hash' } });
      const kitchen = { name: 'Test Kitchen', deliveryFee: 2000, deliveryMinutesMin: 20, deliveryMinutesMax: 30, openingHours: { create: allDay } };
      const restaurant = await tx.restaurant.create({ data: { ...kitchen, slug: `cart-kitchen-${suffix}` } });
      const other = await tx.restaurant.create({ data: { ...kitchen, slug: `cart-other-${suffix}` } });
      const section = await tx.menuSection.create({ data: { restaurantId: restaurant.id, name: 'Mains' } });
      const otherSection = await tx.menuSection.create({ data: { restaurantId: other.id, name: 'Mains' } });
      const item = await tx.menuItem.create({ data: { restaurantId: restaurant.id, sectionId: section.id, name: 'Burger', price: 10000 } });
      const otherItem = await tx.menuItem.create({ data: { restaurantId: other.id, sectionId: otherSection.id, name: 'Pizza', price: 9000 } });
      const size = await tx.optionGroup.create({ data: { restaurantId: restaurant.id, name: 'Size', minSelect: 1, maxSelect: 1 } });
      const double = await tx.menuOption.create({ data: { optionGroupId: size.id, name: 'Double', extraPrice: 4000 } });
      await tx.menuItemOptionGroup.create({ data: { menuItemId: item.id, optionGroupId: size.id, restaurantId: restaurant.id } });

      // Carts: one per user, and every line in the cart's restaurant.
      const cart = await tx.cart.create({ data: { userId: user.id, restaurantId: restaurant.id } });
      await rejected(() => tx.cart.create({ data: { userId: user.id, restaurantId: other.id } }));
      const line = { cartId: cart.id, restaurantId: restaurant.id, menuItemId: item.id, quantity: 1 };
      await rejected(() => tx.cartItem.create({ data: { ...line, menuItemId: otherItem.id } }));
      await rejected(() => tx.cartItem.create({ data: { ...line, restaurantId: other.id, menuItemId: otherItem.id } }));
      await rejected(() => tx.cartItem.create({ data: { ...line, quantity: 0 } }));
      await rejected(() => tx.cartItem.create({ data: { ...line, quantity: 21 } }));
      await rejected(() => tx.cartItem.create({ data: { ...line, note: '  ' } }));
      await rejected(() => tx.cartItem.create({ data: { ...line, note: 'x'.repeat(201) } }));
      await tx.cart.delete({ where: { id: cart.id } });

      // The services, through Prisma, against the real tables.
      const db = insideTransaction(tx);
      const carts = new CartService(db);
      const orders = new OrderService(db);
      let summary = await carts.addItem(user.id, { menuItemId: item.id, quantity: 2, optionIds: [double.id], note: null });
      summary = await carts.addItem(user.id, { menuItemId: item.id, quantity: 1, optionIds: [double.id], note: null });
      assert.deepEqual([summary.items.length, summary.items[0].quantity, summary.subtotal, summary.total], [1, 3, 42000, 44000]);
      await assert.rejects(carts.addItem(user.id, { menuItemId: otherItem.id, quantity: 1, optionIds: [], note: null }),
        { status: 409, name: 'CartRestaurantConflictError' });

      const order = await orders.place(user.id, { address, phone: '+201012345678', paymentMethod: 'cash', note: null, expectedTotal: 44000 });
      assert.ok(order.number >= 1001);
      assert.deepEqual([order.status, order.total, order.items[0].itemPrice, order.items[0].unitPrice, order.items[0].options[0].name],
        ['placed', 44000, 10000, 14000, 'Double']);
      assert.equal(await carts.get(user.id), null);
      assert.equal((await orders.list(user.id, { page: 1, limit: 20 })).total, 1);
      assert.equal((await orders.cancel(user.id, order.id)).status, 'cancelled');

      // Orders: totals add up, a valid phone and address, cancelled_at only when cancelled.
      const row = {
        userId: user.id, restaurantId: restaurant.id, paymentMethod: 'cash', currency: 'EGP', subtotal: 10000,
        deliveryFee: 2000, total: 12000, phone: '+201012345678', area: 'Maadi', street: 'Road 9', building: '12',
      };
      await rejected(() => tx.order.create({ data: { ...row, total: 1 } }));
      await rejected(() => tx.order.create({ data: { ...row, subtotal: -1, total: 1999 } }));
      await rejected(() => tx.order.create({ data: { ...row, phone: '01012345678' } }));
      await rejected(() => tx.order.create({ data: { ...row, street: ' ' } }));
      await rejected(() => tx.order.create({ data: { ...row, latitude: 30 } }));
      await rejected(() => tx.order.create({ data: { ...row, latitude: 91, longitude: 31 } }));
      await rejected(() => tx.order.create({ data: { ...row, status: 'cancelled' } }));
      await rejected(() => tx.order.create({ data: { ...row, cancelledAt: new Date() } }));
      const lineRow = { position: 0, name: 'Burger', itemPrice: 10000, unitPrice: 10000, quantity: 2, lineTotal: 20000 };
      await rejected(() => tx.order.create({ data: { ...row, items: { create: [{ ...lineRow, lineTotal: 1 }] } } }));
      await rejected(() => tx.order.create({ data: { ...row, items: { create: [{ ...lineRow, unitPrice: 9000, lineTotal: 18000 }] } } }));
      const second = await tx.order.create({ data: { ...row, items: { create: [{ ...lineRow, menuItemId: item.id }] } } });
      // Numbers only go up. Failed inserts use numbers too (sequences ignore rollbacks), so gaps are normal.
      assert.ok(second.number > order.number);

      // Orders are kept: their user and restaurant can't be deleted; a deleted menu item leaves the copy.
      await rejected(() => tx.restaurant.delete({ where: { id: restaurant.id } }));
      await rejected(() => tx.user.delete({ where: { id: user.id } }));
      await tx.menuItem.delete({ where: { id: item.id } });
      const kept = await tx.orderItem.findFirst({ where: { orderId: second.id } });
      assert.deepEqual([kept.menuItemId, kept.name, kept.unitPrice], [null, 'Burger', 10000]);
      throw marker;
    }, { timeout: 20_000 }), error => error === marker);
  } finally {
    await database.disconnect();
  }
});

// Real concurrency needs committed rows and separate connections, so this test writes to the
// database and deletes what it created at the end.
test('PostgreSQL: parallel requests on one cart never double an order or a cart', {
  skip: process.env.RUN_DB_TESTS !== '1',
}, async () => {
  const { database } = require('../dist/db/index.js');
  const { CartService } = require('../dist/services/cart-service.js');
  const { OrderService } = require('../dist/services/order-service.js');
  const client = database.client;
  const suffix = randomUUID().slice(0, 8);
  let user;
  let restaurant;
  try {
    await database.connect();
    user = await client.user.create({ data: { email: `race-${suffix}@example.invalid`, passwordHash: 'test-hash' } });
    restaurant = await client.restaurant.create({ data: {
      slug: `race-${suffix}`, name: 'Race Kitchen', deliveryFee: 1000, deliveryMinutesMin: 10, deliveryMinutesMax: 20,
      openingHours: { create: allDay },
    } });
    const section = await client.menuSection.create({ data: { restaurantId: restaurant.id, name: 'Mains' } });
    const item = await client.menuItem.create({ data: { restaurantId: restaurant.id, sectionId: section.id, name: 'Wrap', price: 5000 } });
    const carts = new CartService(database);
    const orders = new OrderService(database);

    // Two first adds at once: one creates the cart, the other retries and adds to it.
    const add = { menuItemId: item.id, quantity: 2, optionIds: [], note: null };
    await Promise.all([carts.addItem(user.id, add), carts.addItem(user.id, add)]);
    const cart = await carts.get(user.id);
    assert.deepEqual([cart.items.length, cart.items[0].quantity, cart.total], [1, 4, 21000]);

    // Two checkouts at once: the second waits for the first's lock, then finds no cart.
    const input = { address, phone: '+201012345678', paymentMethod: 'cash', note: null, expectedTotal: 21000 };
    const results = await Promise.allSettled([orders.place(user.id, input), orders.place(user.id, input)]);
    assert.deepEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(results.find(result => result.status === 'rejected').reason.name, 'CartEmptyError');
    assert.equal(await client.order.count({ where: { userId: user.id } }), 1);
    assert.equal(await carts.get(user.id), null);
  } finally {
    if (user) {
      await client.order.deleteMany({ where: { userId: user.id } });
      await client.user.deleteMany({ where: { id: user.id } });
    }
    if (restaurant) await client.restaurant.deleteMany({ where: { id: restaurant.id } });
    await database.disconnect();
  }
});

// Runs the merchant services against PostgreSQL, inside a transaction that is rolled back.
test('PostgreSQL constraints and queries for restaurant members and order events', {
  skip: process.env.RUN_DB_TESTS !== '1',
}, async () => {
  const { database } = require('../dist/db/index.js');
  const { MemberService } = require('../dist/services/member-service.js');
  const { MerchantOrderService } = require('../dist/services/merchant-order-service.js');
  const marker = new Error('Rollback test data');
  try {
    await database.connect();
    await assert.rejects(database.client.$transaction(async (tx) => {
      const suffix = randomUUID().slice(0, 8);
      async function rejected(operation) {
        await tx.$executeRawUnsafe('SAVEPOINT constraint_check');
        await assert.rejects(operation, `Expected a rejection: ${operation}`);
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT constraint_check');
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT constraint_check');
      }
      const customer = await tx.user.create({ data: { email: `diner-${suffix}@example.invalid`, passwordHash: 'test-hash' } });
      const staff = await tx.user.create({ data: { email: `staff-${suffix}@example.invalid`, passwordHash: 'test-hash', firstName: 'Ali' } });
      const kitchen = { deliveryFee: 2000, deliveryMinutesMin: 20, deliveryMinutesMax: 30 };
      const zebra = await tx.restaurant.create({ data: { ...kitchen, name: 'Zebra', slug: `zebra-${suffix}` } });
      const apple = await tx.restaurant.create({ data: { ...kitchen, name: 'Apple', slug: `apple-${suffix}` } });

      const db = insideTransaction(tx);
      const members = new MemberService(db);
      const merchant = new MerchantOrderService(db);
      assert.equal(await members.findRole(staff.id, zebra.id), null);
      await members.setRole(staff.id, zebra.id, 'staff');
      await members.setRole(staff.id, apple.id, 'staff');
      await members.setRole(staff.id, apple.id, 'owner');
      assert.deepEqual((await members.listRestaurants(staff.id)).map(({ name, role }) => [name, role]), [['Apple', 'owner'], ['Zebra', 'staff']]);
      await rejected(() => tx.restaurantMember.create({ data: { userId: staff.id, restaurantId: zebra.id, role: 'owner' } }));

      const row = {
        userId: customer.id, restaurantId: zebra.id, paymentMethod: 'cash', currency: 'EGP', subtotal: 10000,
        deliveryFee: 2000, total: 12000, phone: '+201012345678', area: 'Maadi', street: 'Road 9', building: '12',
      };
      await rejected(() => tx.order.create({ data: { ...row, status: 'rejected' } }));
      await rejected(() => tx.order.create({ data: { ...row, status: 'rejected', rejectReason: '  ' } }));
      await rejected(() => tx.order.create({ data: { ...row, status: 'rejected', rejectReason: 'x'.repeat(201) } }));
      await rejected(() => tx.order.create({ data: { ...row, rejectReason: 'Closed' } }));

      const order = await tx.order.create({ data: row });
      assert.equal((await merchant.update(zebra.id, order.id, staff.id, { status: 'accepted', reason: null })).status, 'accepted');
      await rejected(() => tx.orderEvent.create({ data: { orderId: order.id, status: 'accepted' } }));
      await assert.rejects(merchant.update(zebra.id, order.id, staff.id, { status: 'rejected', reason: 'Closed' }), { status: 409 });
      await assert.rejects(merchant.update(apple.id, order.id, staff.id, { status: 'preparing', reason: null }), { status: 404 });
      const second = await tx.order.create({ data: row });
      const refused = await merchant.update(zebra.id, second.id, staff.id, { status: 'rejected', reason: 'Closed' });
      assert.deepEqual([refused.rejectReason, refused.history.map(event => [event.status, event.by])], ['Closed', [['rejected', 'Ali']]]);
      assert.deepEqual((await merchant.list(zebra.id, { tab: 'in_progress', page: 1, limit: 20 })).orders.map(({ id }) => id), [order.id]);
      assert.equal((await merchant.list(zebra.id, { tab: 'done', page: 1, limit: 20 })).total, 1);
      assert.equal((await merchant.list(apple.id, { tab: 'in_progress', page: 1, limit: 20 })).total, 0);

      // Deleting a team member removes the membership but keeps what they did, without a name.
      await tx.user.delete({ where: { id: staff.id } });
      assert.equal(await tx.restaurantMember.count({ where: { userId: staff.id } }), 0);
      assert.deepEqual((await merchant.get(zebra.id, order.id)).history.map(event => [event.status, event.by]), [['accepted', null]]);
      throw marker;
    }, { timeout: 20_000 }), error => error === marker);
  } finally {
    await database.disconnect();
  }
});

// Commits rows for the same reason as the cart test above, and deletes what it created.
test('PostgreSQL: accept, reject, and cancel at the same moment have exactly one winner', {
  skip: process.env.RUN_DB_TESTS !== '1',
}, async () => {
  const { database } = require('../dist/db/index.js');
  const { OrderService } = require('../dist/services/order-service.js');
  const { MerchantOrderService } = require('../dist/services/merchant-order-service.js');
  const client = database.client;
  const suffix = randomUUID().slice(0, 8);
  let user;
  let restaurant;
  try {
    await database.connect();
    user = await client.user.create({ data: { email: `accept-${suffix}@example.invalid`, passwordHash: 'test-hash' } });
    restaurant = await client.restaurant.create({ data: {
      slug: `accept-${suffix}`, name: 'Accept Kitchen', deliveryFee: 1000, deliveryMinutesMin: 10, deliveryMinutesMax: 20,
    } });
    const orders = new OrderService(database);
    const merchant = new MerchantOrderService(database);
    for (let round = 0; round < 20; round++) {
      const { id } = await client.order.create({ data: {
        userId: user.id, restaurantId: restaurant.id, paymentMethod: 'cash', currency: 'EGP', subtotal: 5000,
        deliveryFee: 1000, total: 6000, phone: '+201012345678', area: 'Maadi', street: 'Road 9', building: '12',
      } });
      const moves = [
        () => orders.cancel(user.id, id),
        () => merchant.update(restaurant.id, id, user.id, { status: 'accepted', reason: null }),
        () => merchant.update(restaurant.id, id, user.id, { status: 'accepted', reason: null }),
        () => merchant.update(restaurant.id, id, user.id, { status: 'rejected', reason: 'Closed' }),
      ];
      // A different one starts first each round.
      const results = await Promise.allSettled(moves.map((_, i) => moves[(i + round) % moves.length]()));
      const lost = results.filter(result => result.status === 'rejected');
      assert.equal(lost.length, 3);
      assert.ok(lost.every(({ reason }) => reason.status === 409), String(lost.map(({ reason }) => reason)));
      const { status, events } = await client.order.findUnique({ where: { id }, select: { status: true, events: true } });
      assert.deepEqual(events.map(event => event.status), [status]);
    }
  } finally {
    if (user) {
      await client.order.deleteMany({ where: { userId: user.id } });
      await client.user.deleteMany({ where: { id: user.id } });
    }
    if (restaurant) await client.restaurant.deleteMany({ where: { id: restaurant.id } });
    await database.disconnect();
  }
});
