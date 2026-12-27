const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shop, ids, plain, largeWithOlives } = require('./shop-fixtures.cjs');

const invalid = fields => ({ error: 'BadRequestError', message: 'Some fields are invalid.', fields });

test('the cart needs a login', async () => {
  const { app } = await shop();
  for (const [method, path] of [['GET', '/cart'], ['POST', '/cart/items'], ['DELETE', '/cart'], ['DELETE', `/cart/items/${ids.margherita}`]]) {
    const res = await app.call(method, path, { body: largeWithOlives });
    assert.equal(res.statusCode, 401, `${method} ${path}`);
    assert.equal(res.body.error, 'MissingTokenError');
  }
});

test('an empty cart is null', async () => {
  const { sara } = await shop();
  const res = await sara.cart();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(plain(res.body), { cart: null });
});

test('adding an item returns the priced cart, with options in menu order and a trimmed note', async () => {
  const { sara } = await shop();
  const res = await sara.add({ menuItemId: ids.margherita, quantity: 2, optionIds: [ids.olives, ids.large], note: '  extra crispy  ' });
  assert.equal(res.statusCode, 200);
  const { cart } = plain(res.body);
  const lineId = cart.items[0].id;
  assert.match(lineId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(cart, {
    restaurant: {
      id: ids.pizzaHut, slug: 'pizza-hut', name: 'Pizza Hut', logoUrl: 'https://img.example/ph.png', isOpen: true,
      deliveryMinutes: { min: 30, max: 45 },
    },
    currency: 'EGP',
    items: [{
      id: lineId, menuItemId: ids.margherita, name: 'Margherita', imageUrl: 'https://img.example/m.jpg', quantity: 2,
      note: 'extra crispy',
      options: [
        { id: ids.large, groupName: 'Size', name: 'Large', extraPrice: 6000 },
        { id: ids.olives, groupName: 'Toppings', name: 'Olives', extraPrice: 1500 },
      ],
      unitPrice: 21500, lineTotal: 43000, isAvailable: true,
    }],
    itemCount: 2, subtotal: 43000, deliveryFee: 2500, total: 45500, minimumOrder: 15000, issues: [], canCheckout: true,
  });
  assert.deepEqual(plain((await sara.cart()).body), { cart });
});

test('the same item with the same options and note is merged; anything different is a new line', async () => {
  const { app, sara } = await shop();
  await sara.add(largeWithOlives);
  let { cart } = (await sara.add({ ...largeWithOlives, optionIds: [ids.olives, ids.large], quantity: 3 })).body;
  assert.deepEqual(cart.items.map(line => line.quantity), [4]);

  ({ cart } = (await sara.add({ ...largeWithOlives, note: 'no basil' })).body);
  ({ cart } = (await sara.add({ menuItemId: ids.margherita, optionIds: [ids.medium] })).body);
  assert.deepEqual(plain(cart.items.map(line => [line.quantity, line.note, line.options.map(o => o.name)])), [
    [4, null, ['Large', 'Olives']], [1, 'no basil', ['Large', 'Olives']], [1, null, ['Medium']],
  ]);
  assert.equal(cart.itemCount, 6);
  assert.equal(app.carts.length, 1);
});

test('a line holds at most 20, also when merging', async () => {
  const { sara } = await shop();
  await sara.add({ ...largeWithOlives, quantity: 18 });
  const res = await sara.add({ ...largeWithOlives, quantity: 3 });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(plain(res.body), invalid({ quantity: 'You already have 18 of this in your cart. The most is 20.' }));
  assert.equal((await sara.cart()).body.cart.items[0].quantity, 18);
  assert.equal((await sara.add({ ...largeWithOlives, quantity: 2 })).body.cart.items[0].quantity, 20);
});

test('options must follow the item\'s groups', async () => {
  const { app, sara } = await shop();
  const cases = [
    [[], 'Choose 1 option for Size.'],
    [[ids.medium, ids.large], 'Choose 1 option for Size.'],
    [[ids.medium, ids.olives, ids.mushrooms, ids.peppers], 'Choose at most 2 options for Toppings.'],
    [[ids.medium, ids.ranch], "Choose options from this item's option groups."],
    [[ids.medium, ids.retiredTopping], "Choose options from this item's option groups."],
    [[ids.medium, '00000000-0000-4000-8000-000000009999'], "Choose options from this item's option groups."],
  ];
  for (const [optionIds, message] of cases) {
    const res = await sara.add({ menuItemId: ids.margherita, optionIds });
    assert.equal(res.statusCode, 400, message);
    assert.deepEqual(plain(res.body), invalid({ optionIds: message }));
  }
  const soldOut = await sara.add({ menuItemId: ids.margherita, optionIds: [ids.medium, ids.peppers] });
  assert.equal(soldOut.statusCode, 409);
  assert.deepEqual(plain(soldOut.body), { error: 'UnavailableError', message: 'Peppers is sold out.' });
  assert.equal(app.carts.length, 0);
});

test('invalid add requests name every bad field', async () => {
  const { sara } = await shop();
  const res = await sara.add({ menuItemId: 'pizza', quantity: 0, optionIds: 'large', note: 'x'.repeat(201) });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(plain(res.body), invalid({
    menuItemId: 'Send the id of a menu item.', quantity: 'Use a whole number from 1 to 20.',
    optionIds: 'Send a list of option ids from the menu.', note: 'Use at most 200 characters.',
  }));
  for (const body of [{ ...largeWithOlives, quantity: 21 }, { ...largeWithOlives, quantity: 1.5 }, { ...largeWithOlives, quantity: '2' }]) {
    assert.equal((await sara.add(body)).body.fields.quantity, 'Use a whole number from 1 to 20.');
  }
  const twice = await sara.add({ menuItemId: ids.margherita, optionIds: [ids.large, ids.large] });
  assert.equal(twice.body.fields.optionIds, 'Choose each option once.');
});

test('items not on the menu are 404; sold-out items are 409', async () => {
  const { sara } = await shop();
  for (const menuItemId of ['00000000-0000-4000-8000-000000009999', ids.removed, ids.inRetiredSection]) {
    const res = await sara.add({ menuItemId });
    assert.equal(res.statusCode, 404, menuItemId);
    assert.deepEqual(plain(res.body), { error: 'NotFoundError', message: 'This item is not on the menu.' });
  }
  // Fries needs a Dip, and the only Dip is sold out.
  for (const [menuItemId, name] of [[ids.wings, 'Wings'], [ids.fries, 'Fries']]) {
    const res = await sara.add({ menuItemId });
    assert.equal(res.statusCode, 409);
    assert.deepEqual(plain(res.body), { error: 'UnavailableError', message: `${name} is sold out.` });
  }
});

test('a cart holds one restaurant; clearing it allows another', async () => {
  const { app, sara } = await shop();
  await sara.add(largeWithOlives);
  const res = await sara.add({ menuItemId: ids.classicBurger });
  assert.equal(res.statusCode, 409);
  assert.deepEqual(plain(res.body), {
    error: 'CartRestaurantConflictError',
    message: 'Your cart has items from Pizza Hut. Clear it to order from Buffalo Burger.',
    cartRestaurant: { id: ids.pizzaHut, slug: 'pizza-hut', name: 'Pizza Hut' },
  });

  const cleared = await sara.clear();
  assert.equal(cleared.statusCode, 204);
  assert.deepEqual(plain((await sara.cart()).body), { cart: null });
  assert.equal(app.cartItems.length, 0);
  const burger = await sara.add({ menuItemId: ids.classicBurger });
  assert.equal(burger.statusCode, 200);
  assert.equal(burger.body.cart.restaurant.slug, 'buffalo-burger');
});

test('a cart whose lines were deleted with their menu items counts as empty', async () => {
  const { app, sara } = await shop();
  await sara.add(largeWithOlives);
  // What ON DELETE CASCADE does when a menu item is deleted from the database.
  app.table('cartItem').length = 0;
  assert.deepEqual(plain((await sara.cart()).body), { cart: null });
  const res = await sara.add({ menuItemId: ids.classicBurger });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.cart.restaurant.slug, 'buffalo-burger');
  assert.equal(app.carts.length, 1);
});

test('lines can change quantity and note; removing the last line deletes the cart', async () => {
  const { app, sara } = await shop();
  await sara.add(largeWithOlives);
  const { cart } = (await sara.add({ menuItemId: ids.garlicBread })).body;
  const [pizza, bread] = cart.items.map(line => line.id);

  let res = await sara.update(pizza, { quantity: 3, note: 'well done' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(plain(res.body.cart.items.map(line => [line.quantity, line.note])), [[3, 'well done'], [1, null]]);
  res = await sara.update(pizza, { note: '   ' });
  assert.equal(res.body.cart.items[0].note, null);
  assert.equal(res.body.cart.subtotal, 3 * 21500 + 4000);

  assert.deepEqual(plain((await sara.update(pizza, {})).body.fields), { quantity: 'Send quantity, note, or both.' });
  assert.equal((await sara.update(pizza, { quantity: 0 })).statusCode, 400);

  res = await sara.remove(bread);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.cart.items.map(line => line.id), [pizza]);
  res = await sara.remove(pizza);
  assert.deepEqual(plain(res.body), { cart: null });
  assert.equal(app.carts.length, 0);
  assert.equal(app.cartItems.length, 0);
});

test('a line id that is not in your cart is 404', async () => {
  const { customer, sara } = await shop();
  const omar = await customer('omar@example.com');
  const { cart } = (await omar.add(largeWithOlives)).body;
  await sara.add(largeWithOlives);
  for (const lineId of [cart.items[0].id, 'not-a-uuid', '00000000-0000-4000-8000-000000009999']) {
    for (const res of [await sara.update(lineId, { quantity: 2 }), await sara.remove(lineId)]) {
      assert.equal(res.statusCode, 404, lineId);
      assert.deepEqual(plain(res.body), { error: 'NotFoundError', message: 'This item is not in your cart.' });
    }
  }
  assert.equal((await omar.cart()).body.cart.items[0].quantity, 1);
});

test('a cart holds at most 30 different lines', async () => {
  const { sara } = await shop();
  for (let n = 1; n <= 30; n++) assert.equal((await sara.add({ menuItemId: ids.garlicBread, note: `#${n}` })).statusCode, 200);
  const res = await sara.add({ menuItemId: ids.garlicBread, note: '#31' });
  assert.equal(res.statusCode, 409);
  assert.deepEqual(plain(res.body), { error: 'CartFullError', message: 'A cart can hold 30 different items. Remove some to add more.' });
  // Adding more of an existing line still works.
  assert.equal((await sara.add({ menuItemId: ids.garlicBread, note: '#1' })).statusCode, 200);
});

test('the cart is priced at today\'s menu', async () => {
  const { app, sara } = await shop();
  await sara.add(largeWithOlives);
  app.menuItems.find(item => item.id === ids.margherita).price = 15000;
  app.menuOptions.find(option => option.id === ids.olives).extraPrice = 2000;
  const { cart } = plain((await sara.cart()).body);
  assert.deepEqual([cart.items[0].unitPrice, cart.subtotal, cart.total], [23000, 23000, 25500]);
});

test('menu changes show up as issues on the lines they affect', async () => {
  const { app, sara } = await shop();
  const current = async () => {
    const { cart } = plain((await sara.cart()).body);
    return { cart, lineIds: cart.items.map(line => line.id) };
  };
  await sara.add(largeWithOlives);
  await sara.add({ menuItemId: ids.garlicBread });
  const { lineIds: [pizza, bread] } = await current();

  const item = app.menuItems.find(row => row.id === ids.garlicBread);
  item.isAvailable = false;
  app.menuOptions.find(row => row.id === ids.olives).isActive = false;
  let { cart } = await current();
  assert.deepEqual(cart.issues, [
    { code: 'option_unavailable', message: 'Olives is no longer offered for Margherita. Remove it and add it again.', cartItemId: pizza },
    { code: 'item_unavailable', message: 'Garlic bread is sold out. Remove it to continue.', cartItemId: bread },
  ]);
  assert.deepEqual(cart.items.map(line => line.isAvailable), [false, false]);
  assert.equal(cart.canCheckout, false);

  item.isAvailable = true;
  item.isActive = false;
  app.menuOptions.find(row => row.id === ids.olives).isActive = true;
  app.menuOptions.find(row => row.id === ids.large).isAvailable = false;
  ({ cart } = await current());
  assert.deepEqual(cart.issues.map(issue => [issue.code, issue.message]), [
    ['option_unavailable', 'Large for Margherita is sold out. Remove it and add it again.'],
    ['item_unavailable', 'Garlic bread is no longer on the menu. Remove it to continue.'],
  ]);

  // A new required choice: the pizza's chosen options no longer fit.
  app.menuOptions.find(row => row.id === ids.large).isAvailable = true;
  item.isActive = true;
  app.table('menuItemOptionGroup').push({ menuItemId: ids.margherita, optionGroupId: ids.dip, restaurantId: ids.pizzaHut, sortOrder: 3 });
  ({ cart } = await current());
  assert.deepEqual(cart.issues, [
    { code: 'options_changed', message: 'The choices for Margherita have changed. Remove it and add it again.', cartItemId: pizza },
  ]);
});

test('a closed or hidden restaurant and a small order are cart issues', async () => {
  const { app, sara } = await shop();
  await sara.add({ menuItemId: ids.garlicBread });
  let { cart } = plain((await sara.cart()).body);
  assert.deepEqual(cart.issues, [
    { code: 'below_minimum', message: 'The minimum order at Pizza Hut is 150.00 EGP. Add 110.00 EGP more.' },
  ]);

  const restaurant = app.restaurants.find(row => row.id === ids.pizzaHut);
  restaurant.isAcceptingOrders = false;
  ({ cart } = plain((await sara.cart()).body));
  assert.equal(cart.restaurant.isOpen, false);
  assert.deepEqual(cart.issues.map(issue => issue.code), ['restaurant_closed', 'below_minimum']);
  assert.equal(cart.issues[0].message, 'Pizza Hut is closed right now.');

  restaurant.isActive = false;
  ({ cart } = plain((await sara.cart()).body));
  assert.deepEqual(cart.issues[0], {
    code: 'restaurant_unavailable',
    message: 'Pizza Hut is no longer on the app. Clear your cart to order from another restaurant.',
  });
});

test('adding is allowed while the restaurant is closed', async () => {
  const { app, sara } = await shop();
  app.restaurants.find(row => row.id === ids.pizzaHut).isAcceptingOrders = false;
  const res = await sara.add(largeWithOlives);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(plain(res.body.cart.issues.map(issue => issue.code)), ['restaurant_closed']);
});
