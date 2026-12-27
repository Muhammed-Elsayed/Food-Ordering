// Sample catalog for local development: the two launch categories with one restaurant each.
// Run with `npm run db:seed`. Every row has a fixed id derived from its name, so running it
// again updates the same rows (resetting them to these values) instead of adding copies.
// Rows added by hand are left alone. Prices are in piasters: 12500 is 125.00 EGP.
import { createHash } from "node:crypto";
import { database } from "../src/db/index.js";

// A stable UUID for a seed row. scripts/generate-api-docs.cjs derives the same ids for the
// ready-to-send Postman requests.
export const seedId = (key: string) => {
  const hex = createHash("sha256").update(`food-ordering-seed:${key}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

interface SeedGroup {
  key: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: [name: string, extraPrice: number][];
}

interface SeedItem {
  name: string;
  description: string;
  price: number;
  groups?: string[];
  isAvailable?: boolean;
}

interface SeedRestaurant {
  slug: string;
  name: string;
  description: string;
  category: string;
  deliveryFee: number;
  minimumOrder: number;
  deliveryMinutes: [min: number, max: number];
  // Every day, in minutes from midnight; closesAt before opensAt ends the next day.
  hours: { opensAt: number; closesAt: number };
  groups: SeedGroup[];
  sections: { name: string; description?: string; items: SeedItem[] }[];
}

const categories = [
  { slug: "burger", name: "Burger", sortOrder: 1 },
  { slug: "pizza", name: "Pizza", sortOrder: 2 },
];

const drinkSize: SeedGroup = { key: "drink-size", name: "Drink size", minSelect: 1, maxSelect: 1, options: [["Regular", 0], ["Large", 1000]] };

const restaurants: SeedRestaurant[] = [
  {
    slug: "buffalo-burger", name: "Buffalo Burger", description: "Burgers, fries, and shakes.", category: "burger",
    deliveryFee: 2000, minimumOrder: 0, deliveryMinutes: [25, 40], hours: { opensAt: 12 * 60, closesAt: 2 * 60 },
    groups: [
      { key: "burger-size", name: "Size", minSelect: 1, maxSelect: 1, options: [["Single", 0], ["Double", 6000]] },
      {
        key: "add-ons", name: "Add-ons", minSelect: 0, maxSelect: 4,
        options: [["Cheese slice", 1500], ["Beef bacon", 2500], ["Jalapeños", 1000], ["Fried egg", 1500]],
      },
      { key: "fries-size", name: "Fries size", minSelect: 1, maxSelect: 1, options: [["Regular", 0], ["Large", 1500]] },
      drinkSize,
    ],
    sections: [
      {
        name: "Beef Burgers", description: "Fresh beef, grilled to order.",
        items: [
          { name: "Classic Burger", description: "Beef patty, lettuce, tomato, pickles, and house sauce.", price: 12500, groups: ["burger-size", "add-ons"] },
          { name: "Mushroom Swiss", description: "Sautéed mushrooms and Swiss cheese.", price: 15000, groups: ["burger-size", "add-ons"] },
          { name: "Spicy Jalapeño", description: "Pepper jack, jalapeños, and chipotle mayo.", price: 14500, groups: ["burger-size", "add-ons"] },
        ],
      },
      {
        name: "Chicken",
        items: [
          { name: "Crispy Chicken Sandwich", description: "Fried chicken breast, coleslaw, and pickles.", price: 13000, groups: ["add-ons"] },
          { name: "Grilled Chicken Burger", description: "Grilled chicken, lettuce, and garlic mayo.", price: 13500, groups: ["add-ons"] },
        ],
      },
      {
        name: "Sides",
        items: [
          { name: "Fries", description: "Crispy and salted.", price: 4500, groups: ["fries-size"] },
          { name: "Onion Rings", description: "Beer-battered.", price: 5500 },
          { name: "Coleslaw", description: "Sold out, to show how the app handles it.", price: 3000, isAvailable: false },
        ],
      },
      {
        name: "Drinks",
        items: [
          { name: "Soft Drink", description: "Cola, orange, or lemon.", price: 2500, groups: ["drink-size"] },
          { name: "Vanilla Shake", description: "Thick and creamy.", price: 7500 },
        ],
      },
    ],
  },
  {
    slug: "pizza-hut", name: "Pizza Hut", description: "Pizza, sides, and desserts.", category: "pizza",
    deliveryFee: 2500, minimumOrder: 15000, deliveryMinutes: [30, 45], hours: { opensAt: 11 * 60, closesAt: 1 * 60 },
    groups: [
      { key: "pizza-size", name: "Size", minSelect: 1, maxSelect: 1, options: [["Medium", 0], ["Large", 6000], ["Family", 11000]] },
      { key: "crust", name: "Crust", minSelect: 1, maxSelect: 1, options: [["Classic", 0], ["Thin", 0], ["Stuffed crust", 3500]] },
      {
        key: "toppings", name: "Extra toppings", minSelect: 0, maxSelect: 3,
        options: [["Olives", 1500], ["Mushrooms", 1500], ["Green peppers", 1500], ["Extra cheese", 2500]],
      },
      { key: "dip", name: "Dip", minSelect: 1, maxSelect: 1, options: [["Garlic", 0], ["Ranch", 0], ["BBQ", 0]] },
      drinkSize,
    ],
    sections: [
      {
        name: "Pizzas", description: "Hand-stretched dough, baked to order.",
        items: [
          { name: "Margherita", description: "Tomato sauce and mozzarella.", price: 14000, groups: ["pizza-size", "crust", "toppings"] },
          { name: "Pepperoni", description: "Beef pepperoni and mozzarella.", price: 16000, groups: ["pizza-size", "crust", "toppings"] },
          { name: "Chicken Ranch", description: "Grilled chicken, ranch, and onions.", price: 17500, groups: ["pizza-size", "crust", "toppings"] },
          { name: "Vegetarian", description: "Peppers, mushrooms, olives, and onions.", price: 15000, groups: ["pizza-size", "crust", "toppings"] },
        ],
      },
      {
        name: "Sides",
        items: [
          { name: "Garlic Bread", description: "With herb butter.", price: 4000 },
          { name: "Chicken Wings", description: "Six pieces with a dip.", price: 9000, groups: ["dip"] },
          { name: "Potato Wedges", description: "Seasoned and baked.", price: 4500 },
        ],
      },
      { name: "Desserts", items: [{ name: "Chocolate Lava Cake", description: "Warm, with a molten center.", price: 6500 }] },
      {
        name: "Drinks",
        items: [
          { name: "Soft Drink", description: "Cola, orange, or lemon.", price: 2500, groups: ["drink-size"] },
          { name: "Mineral Water", description: "500 ml.", price: 1000 },
        ],
      },
    ],
  },
];

async function seed() {
  await database.connect();
  await database.client.$transaction(async (tx) => {
    const categoryIds = new Map<string, string>();
    for (const category of categories) {
      const { id } = await tx.category.upsert({
        where: { slug: category.slug }, create: { id: seedId(`category/${category.slug}`), ...category }, update: category,
      });
      categoryIds.set(category.slug, id);
    }

    for (const [index, { slug, category, deliveryMinutes, hours, groups, sections, ...fields }] of restaurants.entries()) {
      const data = {
        ...fields, deliveryMinutesMin: deliveryMinutes[0], deliveryMinutesMax: deliveryMinutes[1],
        sortOrder: index + 1, isActive: true, isAcceptingOrders: true,
      };
      const { id: restaurantId } = await tx.restaurant.upsert({
        where: { slug }, create: { id: seedId(`restaurant/${slug}`), slug, ...data }, update: data,
      });
      const categoryId = categoryIds.get(category)!;
      await tx.restaurantCategory.upsert({
        where: { restaurantId_categoryId: { restaurantId, categoryId } }, create: { restaurantId, categoryId }, update: {},
      });
      // Nothing points at opening hours, so they are simply replaced.
      await tx.openingHours.deleteMany({ where: { restaurantId } });
      await tx.openingHours.createMany({
        data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ restaurantId, dayOfWeek, ...hours })),
      });

      const groupIds = new Map<string, string>();
      for (const group of groups) {
        const id = seedId(`${slug}/group/${group.key}`);
        const groupData = { restaurantId, name: group.name, minSelect: group.minSelect, maxSelect: group.maxSelect };
        await tx.optionGroup.upsert({ where: { id }, create: { id, ...groupData }, update: groupData });
        groupIds.set(group.key, id);
        for (const [sortOrder, [name, extraPrice]] of group.options.entries()) {
          const optionId = seedId(`${slug}/group/${group.key}/${name}`);
          const optionData = { optionGroupId: id, name, extraPrice, sortOrder, isAvailable: true, isActive: true };
          await tx.menuOption.upsert({ where: { id: optionId }, create: { id: optionId, ...optionData }, update: optionData });
        }
      }

      for (const [sectionOrder, section] of sections.entries()) {
        const sectionId = seedId(`${slug}/section/${section.name}`);
        const sectionData = {
          restaurantId, name: section.name, description: section.description ?? null, sortOrder: sectionOrder, isActive: true,
        };
        await tx.menuSection.upsert({ where: { id: sectionId }, create: { id: sectionId, ...sectionData }, update: sectionData });
        for (const [itemOrder, item] of section.items.entries()) {
          const menuItemId = seedId(`${slug}/item/${item.name}`);
          const itemData = {
            restaurantId, sectionId, name: item.name, description: item.description, price: item.price,
            isAvailable: item.isAvailable ?? true, isActive: true, sortOrder: itemOrder,
          };
          await tx.menuItem.upsert({ where: { id: menuItemId }, create: { id: menuItemId, ...itemData }, update: itemData });
          for (const [sortOrder, key] of (item.groups ?? []).entries()) {
            const optionGroupId = groupIds.get(key)!;
            await tx.menuItemOptionGroup.upsert({
              where: { menuItemId_optionGroupId: { menuItemId, optionGroupId } },
              create: { menuItemId, optionGroupId, restaurantId, sortOrder }, update: { sortOrder },
            });
          }
        }
      }
    }
  }, { timeout: 30_000 });
  console.log(`Seeded ${categories.length} categories and ${restaurants.length} restaurants: ` +
    restaurants.map((restaurant) => restaurant.slug).join(", "));
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => database.disconnect());
