const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shop, ids, plain, largeWithOlives, address } = require('./shop-fixtures.cjs');

// A large Margherita with olives (215.00) plus 25.00 delivery.
const checkout = (overrides = {}) => ({
  address, phone: '0101 234 5678', paymentMethod: 'cash', note: 'Ring twice', expectedTotal: 24000, ...overrides,
});

test('placing an order copies the cart into the order and empties the cart', async () => {
  const { app, sara } = await shop();
  await sara.add({ ...largeWithOlives, note: 'extra crispy' });
  const res = await sara.place(checkout({ address: { ...address, area: '  Maadi ', floor: '', notes: null } }));
  assert.equal(res.statusCode, 201);
  const { order } = plain(res.body);
  assert.match(order.id, /^[0-9a-f-]{36}$/);
  assert.equal(typeof order.placedAt, 'string');
  assert.deepEqual({ ...order, id: undefined, placedAt: undefined, items: undefined }, {
    id: undefined, number: 1001, status: 'placed',
    restaurant: { id: ids.pizzaHut, slug: 'pizza-hut', name: 'Pizza Hut', logoUrl: 'https://img.example/ph.png' },
    currency: 'EGP', subtotal: 21500, deliveryFee: 2500, total: 24000, paymentMethod: 'cash',
    address: {
      area: 'Maadi', street: '9 Road 233', building: '12', floor: null, apartment: '7', landmark: 'Next to the bakery',
      notes: null, latitude: null, longitude: null,
    },
    phone: '+201012345678', note: 'Ring twice', placedAt: undefined, cancelledAt: null, canCancel: true, items: undefined,
  });
  assert.deepEqual(order.items.map(({ id, ...item }) => item), [{
    menuItemId: ids.margherita, name: 'Margherita', itemPrice: 14000, unitPrice: 21500, quantity: 1, lineTotal: 21500,
    note: 'extra crispy',
    options: [{ groupName: 'Size', name: 'Large', extraPrice: 6000 }, { groupName: 'Toppings', name: 'Olives', extraPrice: 1500 }],
  }]);

  assert.deepEqual(plain((await sara.cart()).body), { cart: null });
  assert.equal(app.carts.length, 0);
  assert.equal(app.cartItems.length, 0);
  assert.deepEqual(plain((await sara.order(order.id)).body), { order });
});

test('an order keeps the names and prices it was placed with', async () => {
  const { app, sara } = await shop();
  await sara.add(largeWithOlives);
  const { order } = (await sara.place(checkout())).body;
  app.menuItems.find(item => item.id === ids.margherita).price = 99000;
  Object.assign(app.menuOptions.find(option => option.id === ids.large), { name: 'XL', extraPrice: 50000 });
  app.restaurants.find(row => row.id === ids.pizzaHut).deliveryFee = 9900;

  const { order: later } = plain((await sara.order(order.id)).body);
  assert.deepEqual([later.total, later.items[0].unitPrice, later.items[0].options[0].name], [24000, 21500, 'Large']);
});

test('a changed total is refused until the customer confirms the new one', async () => {
  const { app, sara } = await shop();
  await sara.add(largeWithOlives);
  app.menuItems.find(item => item.id === ids.margherita).price = 15000;

  const res = await sara.place(checkout());
  assert.equal(res.statusCode, 409);
  const body = plain(res.body);
  assert.equal(body.error, 'PriceChangedError');
  assert.equal(body.message, "Your cart's total has changed. Check the new total, then place the order again.");
  assert.equal(body.cart.total, 25000);
  assert.equal(app.orders.length, 0);
  assert.equal((await sara.cart()).body.cart.total, 25000);

  const confirmed = await sara.place(checkout({ expectedTotal: 25000 }));
  assert.equal(confirmed.statusCode, 201);
  assert.equal(confirmed.body.order.total, 25000);
});

test('a cart with issues is refused, with the issues to fix', async () => {
  const { app, sara } = await shop();
  await sara.add({ menuItemId: ids.garlicBread });
  let res = await sara.place(checkout({ expectedTotal: 6500 }));
  assert.equal(res.statusCode, 409);
  assert.deepEqual(plain(res.body.issues), [
    { code: 'below_minimum', message: 'The minimum order at Pizza Hut is 150.00 EGP. Add 110.00 EGP more.' },
  ]);
  assert.equal(res.body.error, 'CartIssuesError');
  assert.equal(res.body.cart.canCheckout, false);

  await sara.add(largeWithOlives);
  app.restaurants.find(row => row.id === ids.pizzaHut).isAcceptingOrders = false;
  res = await sara.place(checkout({ expectedTotal: 28000 }));
  assert.deepEqual(plain(res.body.issues.map(issue => issue.code)), ['restaurant_closed']);
  assert.equal(app.orders.length, 0);
  assert.equal(app.cartItems.length, 2);
});

test('an empty cart cannot be ordered, so a second tap never makes a second order', async () => {
  const { app, sara } = await shop();
  let res = await sara.place(checkout());
  assert.equal(res.statusCode, 409);
  assert.deepEqual(plain(res.body), { error: 'CartEmptyError', message: 'Your cart is empty.' });

  await sara.add(largeWithOlives);
  const [first, second] = await Promise.all([sara.place(checkout()), sara.place(checkout())]);
  assert.deepEqual([first.statusCode, second.statusCode].sort(), [201, 409]);
  assert.equal(app.orders.length, 1);
});

test('invalid checkout details name every bad field', async () => {
  const { sara } = await shop();
  await sara.add(largeWithOlives);
  const res = await sara.place({
    address: { area: ' ', street: 'x'.repeat(151), building: 12, latitude: 30.0 },
    phone: '0223456789', paymentMethod: 'card', note: 'x'.repeat(201), expectedTotal: '24000',
  });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(plain(res.body.fields), {
    'address.area': 'Enter 1 to 100 characters.', 'address.street': 'Enter 1 to 150 characters.',
    'address.building': 'Enter 1 to 50 characters.', 'address.latitude': 'Send latitude and longitude together, or neither.',
    phone: 'Enter an Egyptian mobile number, for example 01012345678.', paymentMethod: 'Only "cash" is accepted for now.',
    note: 'Use at most 200 characters.',
    expectedTotal: "Send the cart's total as shown to the customer, in the smallest currency unit.",
  });
  assert.deepEqual(plain((await sara.place({ ...checkout(), address: 'Maadi' })).body.fields), { address: 'Send the delivery address.' });
  assert.equal((await sara.place(checkout({ address: { ...address, latitude: 91, longitude: 31 } }))).body.fields['address.latitude'],
    'Use a number from -90 to 90.');
});

test('Egyptian mobile numbers are accepted in local or international form', async () => {
  const { normalizeEgyptianMobile } = require('../dist/schemas/order-schemas.js');
  for (const phone of ['01012345678', '010 1234 5678', '+20 101 234 5678', '00201012345678', '(010) 1234-5678']) {
    assert.equal(normalizeEgyptianMobile(phone), '+201012345678', phone);
  }
  assert.equal(normalizeEgyptianMobile('01512345678'), '+201512345678');
  for (const phone of ['0223456789', '01312345678', '1012345678', '+14155550100', '010123456789']) {
    assert.equal(normalizeEgyptianMobile(phone), null, phone);
  }
});

test('coordinates are optional and kept when sent', async () => {
  const { sara } = await shop();
  await sara.add(largeWithOlives);
  const res = await sara.place(checkout({ address: { ...address, latitude: 29.9602, longitude: 31.2569 } }));
  assert.deepEqual(plain([res.body.order.address.latitude, res.body.order.address.longitude]), [29.9602, 31.2569]);
});

test('customers see only their own orders, newest first', async () => {
  const { customer, sara } = await shop();
  const omar = await customer('omar@example.com');
  await sara.add(largeWithOlives);
  const first = (await sara.place(checkout())).body.order;
  await sara.add({ ...largeWithOlives, quantity: 2 });
  const second = (await sara.place(checkout({ expectedTotal: 45500 }))).body.order;
  assert.deepEqual([first.number, second.number], [1001, 1002]);

  const res = await sara.orders();
  assert.equal(res.statusCode, 200);
  const page = plain(res.body);
  assert.deepEqual({ ...page, orders: undefined }, { orders: undefined, page: 1, limit: 20, total: 2 });
  assert.deepEqual(page.orders.map(order => [order.number, order.itemCount, order.total]), [[1002, 2, 45500], [1001, 1, 24000]]);
  assert.deepEqual(Object.keys(page.orders[0]).sort(), ['currency', 'id', 'itemCount', 'number', 'placedAt', 'restaurant', 'status', 'total']);
  assert.deepEqual(plain((await sara.orders('?page=2&limit=1')).body.orders.map(order => order.number)), [1001]);
  assert.equal((await sara.orders('?limit=51')).statusCode, 400);

  assert.deepEqual(plain((await omar.orders()).body), { orders: [], page: 1, limit: 20, total: 0 });
  for (const orderId of [first.id, 'not-a-uuid', '00000000-0000-4000-8000-000000009999']) {
    const missing = await omar.order(orderId);
    assert.equal(missing.statusCode, 404);
    assert.deepEqual(plain(missing.body), { error: 'NotFoundError', message: 'This order does not exist.' });
  }
});

test('an order can be cancelled only while it is placed', async () => {
  const { app, customer, sara } = await shop();
  const omar = await customer('omar@example.com');
  await sara.add(largeWithOlives);
  const { order } = (await sara.place(checkout())).body;

  assert.equal((await omar.cancel(order.id)).statusCode, 404);
  const res = await sara.cancel(order.id);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.order.status, 'cancelled');
  assert.equal(res.body.order.canCancel, false);
  assert.equal(typeof plain(res.body.order).cancelledAt, 'string');

  const again = await sara.cancel(order.id);
  assert.equal(again.statusCode, 409);
  assert.deepEqual(plain(again.body), { error: 'ConflictError', message: 'This order can no longer be cancelled.' });

  await sara.add(largeWithOlives);
  const accepted = (await sara.place(checkout())).body.order;
  app.orders.find(row => row.id === accepted.id).status = 'accepted';
  assert.equal((await sara.cancel(accepted.id)).statusCode, 409);
  assert.equal((await sara.cancel('not-a-uuid')).statusCode, 404);
});

test('orders need a login', async () => {
  const { app } = await shop();
  for (const [method, path] of [['POST', '/orders'], ['GET', '/orders'], ['GET', `/orders/${ids.margherita}`], ['POST', `/orders/${ids.margherita}/cancel`]]) {
    assert.equal((await app.call(method, path, { body: checkout() })).statusCode, 401, `${method} ${path}`);
  }
});

test('placing orders is limited to 20 attempts an hour per customer', async () => {
  const { sara } = await shop();
  for (let n = 0; n < 20; n++) assert.equal((await sara.place(checkout())).statusCode, 409);
  const res = await sara.place(checkout());
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.message, 'Too many order attempts. Try again later.');
});
