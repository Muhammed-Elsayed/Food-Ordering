const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shop, ids, plain, largeWithOlives, checkout } = require('./shop-fixtures.cjs');

const statuses = ['placed', 'accepted', 'preparing', 'out_for_delivery', 'delivered', 'cancelled', 'rejected'];
const placeOrder = async person => {
  await person.add(largeWithOlives);
  return plain((await person.place(checkout())).body.order);
};

test('my restaurants lists where I work and my role in each', async () => {
  const { app, member, sara } = await shop();
  const mona = await member('Mona', 'manager');
  app.table('restaurantMember').push({ userId: mona.userId, restaurantId: ids.buffaloBurger, role: 'staff' });
  const res = await mona.restaurants();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(plain(res.body), { restaurants: [
    { id: ids.pizzaHut, slug: 'pizza-hut', name: 'Pizza Hut', logoUrl: 'https://img.example/ph.png', role: 'manager' },
    { id: ids.buffaloBurger, slug: 'buffalo-burger', name: 'Buffalo Burger', logoUrl: null, role: 'staff' },
  ] });
  assert.deepEqual(plain((await sara.call('GET', '/merchant/restaurants')).body), { restaurants: [] });
});

for (const role of ['owner', 'manager', 'staff']) {
  test(`${role}: an order moves from placed to out for delivery, with a history`, async () => {
    const { member, sara } = await shop();
    const ali = await member('Ali', role);
    const { id } = await placeOrder(sara);

    for (const status of ['accepted', 'preparing', 'out_for_delivery']) {
      const res = await ali.move(id, status);
      assert.equal(res.statusCode, 200, status);
      assert.equal(res.body.order.status, status);
      assert.equal((await sara.order(id)).body.order.status, status);
      assert.equal((await sara.order(id)).body.order.canCancel, false);
    }
    const { order } = plain((await ali.open(id)).body);
    assert.deepEqual(order.history.map(event => [event.status, event.by]), [
      ['placed', 'Sara Adel'], ['accepted', 'Ali Team'], ['preparing', 'Ali Team'], ['out_for_delivery', 'Ali Team'],
    ]);
    assert.ok(order.history.every(event => !Number.isNaN(Date.parse(event.at))));
  });
}

test('the team sees everything needed to make and deliver the order', async () => {
  const { member, sara } = await shop();
  const ali = await member('Ali', 'staff');
  const placed = await placeOrder(sara);
  const { order } = plain((await ali.open(placed.id)).body);
  const { restaurant, canCancel, ...shared } = placed;
  assert.deepEqual({ ...order, history: undefined }, { ...shared, history: undefined });
  assert.deepEqual([order.phone, order.address.street, order.items[0].options.length], ['+201012345678', '9 Road 233', 2]);
});

test('a rejection needs a reason, and the customer sees it', async () => {
  const { app, member, sara } = await shop();
  const ali = await member('Ali', 'staff');
  const { id } = await placeOrder(sara);
  for (const reason of [undefined, '', '   ', 'x'.repeat(201), 5]) {
    const res = await ali.move(id, 'rejected', reason);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(plain(res.body.fields), { reason: 'Tell the customer why, in 1 to 200 characters.' });
  }
  const res = await ali.move(id, 'rejected', '  We ran out of dough. ');
  assert.equal(res.statusCode, 200);
  assert.deepEqual([res.body.order.status, res.body.order.rejectReason], ['rejected', 'We ran out of dough.']);
  const { order } = (await sara.order(id)).body;
  assert.deepEqual([order.status, order.rejectReason, order.canCancel], ['rejected', 'We ran out of dough.', false]);
  assert.equal((await sara.cancel(id)).statusCode, 409);
  assert.deepEqual(app.table('orderEvent').map(event => event.status), ['placed', 'rejected']);
});

test('steps cannot be skipped, repeated, or reversed', async () => {
  const { app, member, sara } = await shop();
  const ali = await member('Ali', 'staff');
  const { id } = await placeOrder(sara);
  const row = app.orders.find(order => order.id === id);
  const allowed = { accepted: 'placed', rejected: 'placed', preparing: 'accepted', out_for_delivery: 'preparing' };
  for (const from of statuses) {
    for (const [to, previous] of Object.entries(allowed)) {
      if (from === previous) continue;
      row.status = from;
      const res = await ali.move(id, to, to === 'rejected' ? 'Closed' : undefined);
      assert.equal(res.statusCode, 409, `${from} to ${to}`);
      assert.deepEqual([res.body.error, res.body.status, row.status], ['OrderStatusConflictError', from, from]);
    }
  }
  assert.equal(app.table('orderEvent').length, 1);
  row.status = 'out_for_delivery';
  assert.equal((await ali.move(id, 'preparing')).body.message,
    "This order is out for delivery, so it can't be changed to preparing.");
  assert.equal((await ali.move(id, 'out_for_delivery')).body.message, 'This order is already out for delivery.');
});

test('statuses the restaurant does not set are refused', async () => {
  const { member, sara } = await shop();
  const ali = await member('Ali', 'owner');
  const { id } = await placeOrder(sara);
  for (const status of ['placed', 'cancelled', 'delivered', 'toString', '', undefined, 3]) {
    const res = await ali.move(id, status);
    assert.equal(res.statusCode, 400, String(status));
    assert.deepEqual(plain(res.body.fields), { status: 'Use accepted, rejected, preparing, or out_for_delivery.' });
  }
  assert.deepEqual(plain((await ali.move(id, 'accepted', 'why not')).body.fields), { reason: 'Only a rejected order has a reason.' });
});

test('a cancelled order cannot be accepted, and the cancel is in the history', async () => {
  const { member, sara } = await shop();
  const ali = await member('Ali', 'staff');
  const { id } = await placeOrder(sara);
  await sara.cancel(id);
  const res = await ali.move(id, 'accepted');
  assert.deepEqual([res.statusCode, res.body.status], [409, 'cancelled']);
  const { order } = plain((await ali.open(id)).body);
  assert.deepEqual(order.history.map(event => [event.status, event.by]), [['placed', 'Sara Adel'], ['cancelled', 'Sara Adel']]);
});

test('each tab lists its own statuses: open orders oldest first, done ones newest first', async () => {
  const { app, member, sara } = await shop();
  const ali = await member('Ali', 'staff');
  for (const status of [...statuses, ...statuses]) {
    const { id } = await placeOrder(sara);
    app.orders.find(order => order.id === id).status = status;
  }
  const numbers = async query => plain((await ali.list(query)).body.orders.map(order => [order.number, order.status]));
  assert.deepEqual(await numbers(''), [[1001, 'placed'], [1008, 'placed']]);
  assert.deepEqual(await numbers('?tab=new'), await numbers(''));
  assert.deepEqual(await numbers('?tab=in_progress'), [[1002, 'accepted'], [1003, 'preparing'], [1009, 'accepted'], [1010, 'preparing']]);
  assert.deepEqual((await numbers('?tab=done')).map(([number]) => number), [1014, 1013, 1012, 1011, 1007, 1006, 1005, 1004]);

  const page = plain((await ali.list('?tab=done&page=2&limit=3')).body);
  assert.deepEqual([page.page, page.limit, page.total, page.orders.map(order => order.number)], [2, 3, 8, [1011, 1007, 1006]]);
  assert.deepEqual(Object.keys(page.orders[0]).sort(), ['currency', 'id', 'itemCount', 'number', 'placedAt', 'status', 'total']);
  for (const query of ['?tab=old', '?tab=toString', '?tab=new&tab=done']) {
    assert.deepEqual(plain((await ali.list(query)).body.fields), { tab: 'Use new, in_progress, or done.' }, query);
  }
  assert.equal((await ali.list('?limit=51')).statusCode, 400);
});

test('only the restaurant\'s own team gets in; everyone else sees a 404', async () => {
  const { app, member, sara } = await shop();
  const ali = await member('Ali', 'staff');
  const omar = await member('Omar', 'owner', ids.buffaloBurger);
  const { id } = await placeOrder(sara);
  const orders = `/merchant/restaurants/${ids.pizzaHut}/orders`;
  const noRestaurant = { error: 'NotFoundError', message: 'This restaurant does not exist.' };
  const accept = { status: 'accepted' };

  // Another restaurant's owner, and the customer who placed the order.
  for (const person of [omar, sara]) {
    for (const [method, path, body] of [['GET', orders], ['GET', `${orders}/${id}`], ['PATCH', `${orders}/${id}`, accept], ['PATCH', `${orders}/${id}`, {}]]) {
      const res = await person.call(method, path, body);
      assert.equal(res.statusCode, 404, `${method} ${path}`);
      assert.deepEqual(plain(res.body), noRestaurant);
    }
  }
  // Pizza Hut's order through Buffalo Burger's URL.
  for (const res of [await omar.open(id), await omar.move(id, 'accepted')]) {
    assert.equal(res.statusCode, 404);
    assert.deepEqual(plain(res.body), { error: 'NotFoundError', message: 'This order does not exist.' });
  }
  assert.deepEqual(plain((await omar.list()).body.orders), []);
  for (const bad of ['not-a-uuid', ids.margherita]) {
    assert.equal((await ali.call('GET', `/merchant/restaurants/${bad}/orders`)).statusCode, 404);
    assert.equal((await ali.open(bad)).statusCode, 404);
    assert.equal((await ali.move(bad, 'accepted')).statusCode, 404);
  }
  assert.equal(app.orders[0].status, 'placed');
});

test('someone removed from the team loses access at once, with the same token', async () => {
  const { app, member } = await shop();
  const ali = await member('Ali', 'staff');
  assert.equal((await ali.list()).statusCode, 200);
  app.table('restaurantMember').pop();
  assert.equal((await ali.list()).statusCode, 404);
});

test('merchant endpoints need a login', async () => {
  const { app } = await shop();
  const orders = `/merchant/restaurants/${ids.pizzaHut}/orders`;
  for (const [method, path] of [['GET', '/merchant/restaurants'], ['GET', orders], ['GET', `${orders}/${ids.margherita}`], ['PATCH', `${orders}/${ids.margherita}`]]) {
    assert.equal((await app.call(method, path, { body: {} })).statusCode, 401, `${method} ${path}`);
  }
});
