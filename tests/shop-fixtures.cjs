// A small menu and a logged-in customer for the cart and order tests.
const { setup } = require('./app-harness.cjs');

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const allWeek = restaurantId => [0, 1, 2, 3, 4, 5, 6].map(dayOfWeek => ({ restaurantId, dayOfWeek, opensAt: 0, closesAt: 1440 }));
// Copies a response out of the app's vm context so deepEqual compares plain values.
const plain = value => JSON.parse(JSON.stringify(value));

const ids = {
  pizzaHut: id(10), buffaloBurger: id(11),
  margherita: id(30), garlicBread: id(31), wings: id(32), removed: id(33), inRetiredSection: id(34), classicBurger: id(35), fries: id(36),
  size: id(40), toppings: id(41), dip: id(42),
  medium: id(50), large: id(51), olives: id(52), mushrooms: id(53), peppers: id(54), retiredTopping: id(55), ranch: id(56),
};

// Pizza Hut: Margherita needs a Size and takes up to 2 Toppings; Peppers is sold out; Fries
// needs a Dip whose only option is sold out. Minimum order 150.00 EGP. Buffalo Burger: one burger.
const catalog = {
  restaurant: [
    { id: ids.pizzaHut, slug: 'pizza-hut', name: 'Pizza Hut', logoUrl: 'https://img.example/ph.png', deliveryFee: 2500, minimumOrder: 15000, deliveryMinutesMin: 30, deliveryMinutesMax: 45 },
    { id: ids.buffaloBurger, slug: 'buffalo-burger', name: 'Buffalo Burger', deliveryFee: 2000, deliveryMinutesMin: 25, deliveryMinutesMax: 40 },
  ],
  openingHours: [...allWeek(ids.pizzaHut), ...allWeek(ids.buffaloBurger)],
  menuSection: [
    { id: id(20), restaurantId: ids.pizzaHut, name: 'Pizzas' },
    { id: id(21), restaurantId: ids.pizzaHut, name: 'Sides' },
    { id: id(22), restaurantId: ids.buffaloBurger, name: 'Burgers' },
    { id: id(23), restaurantId: ids.pizzaHut, name: 'Retired', isActive: false },
  ],
  menuItem: [
    { id: ids.margherita, restaurantId: ids.pizzaHut, sectionId: id(20), name: 'Margherita', price: 14000, imageUrl: 'https://img.example/m.jpg' },
    { id: ids.garlicBread, restaurantId: ids.pizzaHut, sectionId: id(21), name: 'Garlic bread', price: 4000 },
    { id: ids.wings, restaurantId: ids.pizzaHut, sectionId: id(21), name: 'Wings', price: 9000, isAvailable: false },
    { id: ids.removed, restaurantId: ids.pizzaHut, sectionId: id(21), name: 'Removed', price: 1000, isActive: false },
    { id: ids.inRetiredSection, restaurantId: ids.pizzaHut, sectionId: id(23), name: 'In a retired section', price: 1000 },
    { id: ids.classicBurger, restaurantId: ids.buffaloBurger, sectionId: id(22), name: 'Classic Burger', price: 12500 },
    { id: ids.fries, restaurantId: ids.pizzaHut, sectionId: id(21), name: 'Fries', price: 4500 },
  ],
  optionGroup: [
    { id: ids.size, restaurantId: ids.pizzaHut, name: 'Size', minSelect: 1, maxSelect: 1 },
    { id: ids.toppings, restaurantId: ids.pizzaHut, name: 'Toppings', minSelect: 0, maxSelect: 2 },
    { id: ids.dip, restaurantId: ids.pizzaHut, name: 'Dip', minSelect: 1, maxSelect: 1 },
  ],
  menuItemOptionGroup: [
    { menuItemId: ids.margherita, optionGroupId: ids.size, restaurantId: ids.pizzaHut, sortOrder: 1 },
    { menuItemId: ids.margherita, optionGroupId: ids.toppings, restaurantId: ids.pizzaHut, sortOrder: 2 },
    { menuItemId: ids.fries, optionGroupId: ids.dip, restaurantId: ids.pizzaHut },
  ],
  menuOption: [
    { id: ids.medium, optionGroupId: ids.size, name: 'Medium', sortOrder: 1 },
    { id: ids.large, optionGroupId: ids.size, name: 'Large', extraPrice: 6000, sortOrder: 2 },
    { id: ids.olives, optionGroupId: ids.toppings, name: 'Olives', extraPrice: 1500, sortOrder: 1 },
    { id: ids.mushrooms, optionGroupId: ids.toppings, name: 'Mushrooms', extraPrice: 1500, sortOrder: 2 },
    { id: ids.peppers, optionGroupId: ids.toppings, name: 'Peppers', extraPrice: 1500, sortOrder: 3, isAvailable: false },
    { id: ids.retiredTopping, optionGroupId: ids.toppings, name: 'Retired topping', isActive: false },
    { id: ids.ranch, optionGroupId: ids.dip, name: 'Ranch', isAvailable: false },
  ],
};

// A large Margherita with olives: 140 + 60 + 15 = 215.00 EGP.
const largeWithOlives = { menuItemId: ids.margherita, optionIds: [ids.large, ids.olives] };

const address = { area: 'Maadi', street: '9 Road 233', building: '12', floor: '3', apartment: '7', landmark: 'Next to the bakery' };

// A checkout for one largeWithOlives: 215.00 plus 25.00 delivery.
const checkout = (overrides = {}) => ({
  address, phone: '0101 234 5678', paymentMethod: 'cash', note: 'Ring twice', expectedTotal: 24000, ...overrides,
});

// A fresh app with the menu and a signed-up customer. Every helper sends that customer's token.
// member() signs up someone on a restaurant's team; their helpers use the /merchant endpoints.
async function shop() {
  const app = setup(undefined, { users: [], catalog });
  const customer = async (email, firstName = 'Sara', lastName = 'Adel') => {
    const session = (await app.signUp({ email, password: 'correct horse battery', firstName, lastName })).body;
    const authorization = `Bearer ${session.accessToken}`;
    const call = (method, path, body) => app.call(method, path, { body, authorization });
    return {
      authorization, call, userId: session.user.id,
      cart: () => call('GET', '/cart'),
      add: body => call('POST', '/cart/items', body),
      update: (lineId, body) => call('PATCH', `/cart/items/${lineId}`, body),
      remove: lineId => call('DELETE', `/cart/items/${lineId}`),
      clear: () => call('DELETE', '/cart'),
      place: body => call('POST', '/orders', body),
      orders: (query = '') => call('GET', `/orders${query}`),
      order: orderId => call('GET', `/orders/${orderId}`),
      cancel: orderId => call('POST', `/orders/${orderId}/cancel`),
    };
  };
  const member = async (firstName, role, restaurantId = ids.pizzaHut) => {
    const person = await customer(`${firstName.toLowerCase()}@example.com`, firstName, 'Team');
    app.table('restaurantMember').push({ userId: person.userId, restaurantId, role });
    const orders = `/merchant/restaurants/${restaurantId}/orders`;
    return {
      ...person,
      restaurants: () => person.call('GET', '/merchant/restaurants'),
      list: (query = '') => person.call('GET', orders + query),
      open: orderId => person.call('GET', `${orders}/${orderId}`),
      move: (orderId, status, reason) => person.call('PATCH', `${orders}/${orderId}`, { status, reason }),
    };
  };
  return { app, customer, member, sara: await customer('sara@example.com') };
}

module.exports = { shop, ids, plain, largeWithOlives, address, checkout };
