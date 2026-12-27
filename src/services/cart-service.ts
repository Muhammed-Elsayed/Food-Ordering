import { cartConfig } from "../config/index.js";
import { isUniqueViolation } from "../db/errors.js";
import { database, type Database } from "../db/index.js";
import type { Prisma } from "../db/generated/prisma/client.js";
import type {
  AddCartItemInput, CartIssue, CartLine, CartLineOption, PublicCart, UpdateCartItemInput,
} from "../schemas/cart-schemas.js";
import { readUuid } from "../schemas/request-schemas.js";
import { isWithinHours } from "../utilities/opening-hours.js";
import { WebError } from "../utilities/web-errors.js";

// Everything needed to price a cart and find its issues, at today's menu.
export const cartSelect = {
  id: true,
  restaurant: {
    select: {
      id: true, slug: true, name: true, logoUrl: true, currency: true, deliveryFee: true, minimumOrder: true,
      deliveryMinutesMin: true, deliveryMinutesMax: true, timeZone: true, isAcceptingOrders: true, isActive: true,
      openingHours: { select: { dayOfWeek: true, opensAt: true, closesAt: true } },
    },
  },
  items: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true, quantity: true, note: true,
      menuItem: {
        select: {
          id: true, name: true, imageUrl: true, price: true, isAvailable: true, isActive: true,
          section: { select: { isActive: true } },
          optionGroups: {
            orderBy: [{ sortOrder: "asc" }, { optionGroupId: "asc" }],
            select: { optionGroup: { select: { id: true, name: true, minSelect: true, maxSelect: true } } },
          },
        },
      },
      options: {
        select: {
          menuOption: {
            select: {
              id: true, name: true, extraPrice: true, isAvailable: true, isActive: true, sortOrder: true,
              optionGroupId: true, optionGroup: { select: { name: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.CartSelect;

// A menu item as needed to add it: only options still on the menu count.
const menuItemSelect = {
  id: true, restaurantId: true, name: true, isAvailable: true, isActive: true,
  section: { select: { isActive: true } },
  restaurant: { select: { name: true, isActive: true } },
  optionGroups: {
    orderBy: [{ sortOrder: "asc" }, { optionGroupId: "asc" }],
    select: {
      optionGroup: {
        select: {
          id: true, name: true, minSelect: true, maxSelect: true,
          options: { where: { isActive: true }, select: { id: true, name: true, isAvailable: true } },
        },
      },
    },
  },
} satisfies Prisma.MenuItemSelect;

type LoadedCart = Prisma.CartGetPayload<{ select: typeof cartSelect }>;
type LoadedLine = LoadedCart["items"][number];
type GroupRule = { name: string; minSelect: number; maxSelect: number };

// 3500 EGP piasters become "35.00 EGP".
const formatMoney = (amount: number, currency: string) => `${(amount / 100).toFixed(2)} ${currency}`;

// "Choose 1 option for Size.", "Choose at most 3 options for Extras.", "Choose 1 to 2 options for Sauce."
function groupRuleMessage({ name, minSelect, maxSelect }: GroupRule) {
  const options = (count: number) => `${count} option${count === 1 ? "" : "s"}`;
  if (minSelect === maxSelect) return `Choose ${options(minSelect)} for ${name}.`;
  if (minSelect === 0) return `Choose at most ${options(maxSelect)} for ${name}.`;
  return `Choose ${minSelect} to ${maxSelect} options for ${name}.`;
}

const countIn = (groupId: string, optionGroupIds: string[]) => optionGroupIds.filter((id) => id === groupId).length;

const unavailable = (message: string) => new WebError(409, "UnavailableError", message);

// Prices a line at today's menu and finds what, if anything, stops it from being ordered.
function priceLine(line: LoadedLine): { view: CartLine; issue?: CartIssue } {
  const item = line.menuItem;
  const groups = item.optionGroups.map(({ optionGroup }) => optionGroup);
  const groupOrder = new Map(groups.map((group, index) => [group.id, index]));
  const chosen = line.options.map(({ menuOption }) => menuOption).sort((a, b) =>
    (groupOrder.get(a.optionGroupId) ?? groups.length) - (groupOrder.get(b.optionGroupId) ?? groups.length) ||
    a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  const unitPrice = item.price + chosen.reduce((sum, option) => sum + option.extraPrice, 0);
  const options: CartLineOption[] = chosen.map((option) => ({
    id: option.id, groupName: option.optionGroup.name, name: option.name, extraPrice: option.extraPrice,
  }));

  const removedOption = chosen.find((option) => !option.isActive || !groupOrder.has(option.optionGroupId));
  const soldOutOption = chosen.find((option) => !option.isAvailable);
  const chosenGroupIds = chosen.map((option) => option.optionGroupId);
  const brokenRule = groups.some((group) => {
    const count = countIn(group.id, chosenGroupIds);
    return count < group.minSelect || count > group.maxSelect;
  });

  let issue: Omit<CartIssue, "cartItemId"> | undefined;
  if (!item.isActive || !item.section.isActive) {
    issue = { code: "item_unavailable", message: `${item.name} is no longer on the menu. Remove it to continue.` };
  } else if (!item.isAvailable) {
    issue = { code: "item_unavailable", message: `${item.name} is sold out. Remove it to continue.` };
  } else if (removedOption) {
    issue = {
      code: "option_unavailable",
      message: `${removedOption.name} is no longer offered for ${item.name}. Remove it and add it again.`,
    };
  } else if (soldOutOption) {
    issue = {
      code: "option_unavailable",
      message: `${soldOutOption.name} for ${item.name} is sold out. Remove it and add it again.`,
    };
  } else if (brokenRule) {
    issue = { code: "options_changed", message: `The choices for ${item.name} have changed. Remove it and add it again.` };
  }

  return {
    view: {
      id: line.id, menuItemId: item.id, name: item.name, imageUrl: item.imageUrl, quantity: line.quantity,
      note: line.note, options, unitPrice, lineTotal: unitPrice * line.quantity, isAvailable: !issue,
    },
    ...(issue && { issue: { ...issue, cartItemId: line.id } }),
  };
}

// The cart as the customer sees it, priced at today's menu. Checkout refuses a cart with any
// issue, so this is also exactly what checkout checks.
export function summarizeCart(cart: LoadedCart, now: Date): PublicCart {
  const restaurant = cart.restaurant;
  const isOpen = restaurant.isAcceptingOrders && isWithinHours(restaurant.openingHours, restaurant.timeZone, now);
  const lines = cart.items.map(priceLine);
  const subtotal = lines.reduce((sum, { view }) => sum + view.lineTotal, 0);

  const issues: CartIssue[] = [];
  if (!restaurant.isActive) {
    issues.push({
      code: "restaurant_unavailable",
      message: `${restaurant.name} is no longer on the app. Clear your cart to order from another restaurant.`,
    });
  } else if (!isOpen) {
    issues.push({ code: "restaurant_closed", message: `${restaurant.name} is closed right now.` });
  }
  for (const { issue } of lines) if (issue) issues.push(issue);
  if (subtotal < restaurant.minimumOrder) {
    issues.push({
      code: "below_minimum",
      message: `The minimum order at ${restaurant.name} is ${formatMoney(restaurant.minimumOrder, restaurant.currency)}. ` +
        `Add ${formatMoney(restaurant.minimumOrder - subtotal, restaurant.currency)} more.`,
    });
  }

  return {
    restaurant: {
      id: restaurant.id, slug: restaurant.slug, name: restaurant.name, logoUrl: restaurant.logoUrl, isOpen,
      deliveryMinutes: { min: restaurant.deliveryMinutesMin, max: restaurant.deliveryMinutesMax },
    },
    currency: restaurant.currency,
    items: lines.map(({ view }) => view),
    itemCount: lines.reduce((sum, { view }) => sum + view.quantity, 0),
    subtotal,
    deliveryFee: restaurant.deliveryFee,
    total: subtotal + restaurant.deliveryFee,
    minimumOrder: restaurant.minimumOrder,
    issues,
    canCheckout: issues.length === 0,
  };
}

export class CartService {
  constructor(private readonly db: Database, private readonly config = cartConfig) {}

  async get(userId: string): Promise<PublicCart | null> {
    return this.read(this.db.client, userId);
  }

  async addItem(userId: string, input: AddCartItemInput): Promise<PublicCart> {
    try {
      return await this.locked(userId, (tx, cart) => this.add(tx, userId, cart, input));
    } catch (error) {
      // Two first adds at once both try to create the cart; the loser retries and finds it.
      if (!isUniqueViolation(error)) throw error;
      return this.locked(userId, (tx, cart) => this.add(tx, userId, cart, input));
    }
  }

  async updateItem(userId: string, cartItemId: string, input: UpdateCartItemInput): Promise<PublicCart> {
    return this.locked(userId, async (tx, cart) => {
      const id = await this.findLine(tx, cart, cartItemId);
      await tx.cartItem.update({ where: { id }, data: input });
      return (await this.read(tx, userId)) as PublicCart;
    });
  }

  // Removing the last item deletes the cart, so the next add can pick any restaurant.
  async removeItem(userId: string, cartItemId: string): Promise<PublicCart | null> {
    return this.locked(userId, async (tx, cart) => {
      const id = await this.findLine(tx, cart, cartItemId);
      await tx.cartItem.deleteMany({ where: { id } });
      if (await tx.cartItem.count({ where: { cartId: cart!.id } }) === 0) {
        await tx.cart.deleteMany({ where: { id: cart!.id } });
      }
      return this.read(tx, userId);
    });
  }

  async clear(userId: string) {
    await this.db.client.cart.deleteMany({ where: { userId } });
  }

  // A cart with no lines (its menu items were deleted from the database) counts as empty.
  private async read(client: Prisma.TransactionClient, userId: string) {
    const cart = await client.cart.findUnique({ where: { userId }, select: cartSelect });
    return cart?.items.length ? summarizeCart(cart, new Date()) : null;
  }

  // Runs `work` in a transaction that first locks the user's cart row. An UPDATE holds the row
  // lock until the transaction ends (as SELECT ... FOR UPDATE would), so changes to one cart and
  // its checkout run one at a time and never see each other half done.
  private locked<T>(
    userId: string,
    work: (tx: Prisma.TransactionClient, cart: { id: string; restaurantId: string } | null) => Promise<T>,
  ) {
    return this.db.client.$transaction(async (tx) => {
      await tx.cart.updateMany({ where: { userId }, data: { updatedAt: new Date() } });
      const cart = await tx.cart.findUnique({
        where: { userId }, select: { id: true, restaurantId: true, items: { select: { id: true }, take: 1 } },
      });
      // Lines disappear without the app when a menu item is deleted; an empty cart must not
      // keep holding its restaurant.
      if (cart && cart.items.length === 0) {
        await tx.cart.deleteMany({ where: { id: cart.id } });
        return work(tx, null);
      }
      return work(tx, cart && { id: cart.id, restaurantId: cart.restaurantId });
    });
  }

  private async findLine(tx: Prisma.TransactionClient, cart: { id: string } | null, cartItemId: string) {
    const id = readUuid(cartItemId);
    const line = cart && id
      ? await tx.cartItem.findFirst({ where: { id, cartId: cart.id }, select: { id: true } })
      : null;
    if (!line) throw WebError.NotFound("This item is not in your cart.");
    return line.id;
  }

  // Every check runs before the first write.
  private async add(
    tx: Prisma.TransactionClient, userId: string, cart: { id: string; restaurantId: string } | null,
    input: AddCartItemInput,
  ): Promise<PublicCart> {
    const item = await tx.menuItem.findUnique({ where: { id: input.menuItemId }, select: menuItemSelect });
    if (!item || !item.isActive || !item.section.isActive || !item.restaurant.isActive) {
      throw WebError.NotFound("This item is not on the menu.");
    }

    if (cart && cart.restaurantId !== item.restaurantId) {
      const current = await tx.restaurant.findUnique({
        where: { id: cart.restaurantId }, select: { id: true, slug: true, name: true },
      });
      throw new WebError(409, "CartRestaurantConflictError",
        `Your cart has items from ${current?.name}. Clear it to order from ${item.restaurant.name}.`,
        { cartRestaurant: current });
    }

    // Same rule as the menu's isAvailable: a required choice needs enough options left.
    const groups = item.optionGroups.map(({ optionGroup }) => optionGroup);
    const choosable = groups.every((group) => group.options.filter((option) => option.isAvailable).length >= group.minSelect);
    if (!item.isAvailable || !choosable) throw unavailable(`${item.name} is sold out.`);
    this.checkOptions(groups, input.optionIds);

    const lines = cart
      ? await tx.cartItem.findMany({
        where: { cartId: cart.id, menuItemId: item.id },
        select: { id: true, quantity: true, note: true, options: { select: { menuOptionId: true } } },
      })
      : [];
    const wanted = [...input.optionIds].sort().join();
    const same = lines.find((line) => line.note === input.note &&
      line.options.map((option) => option.menuOptionId).sort().join() === wanted);

    if (same) {
      const quantity = same.quantity + input.quantity;
      if (quantity > this.config.maxQuantity) {
        throw WebError.BadRequest("Some fields are invalid.", { fields: {
          quantity: `You already have ${same.quantity} of this in your cart. The most is ${this.config.maxQuantity}.`,
        } });
      }
      await tx.cartItem.update({ where: { id: same.id }, data: { quantity } });
    } else {
      let cartId = cart?.id;
      if (cartId) {
        if (await tx.cartItem.count({ where: { cartId } }) >= this.config.maxLines) {
          throw new WebError(409, "CartFullError",
            `A cart can hold ${this.config.maxLines} different items. Remove some to add more.`);
        }
      } else {
        cartId = (await tx.cart.create({ data: { userId, restaurantId: item.restaurantId }, select: { id: true } })).id;
      }
      await tx.cartItem.create({
        data: {
          cartId, restaurantId: item.restaurantId, menuItemId: item.id, quantity: input.quantity, note: input.note,
          options: { create: input.optionIds.map((menuOptionId) => ({ menuOptionId })) },
        },
      });
    }
    return (await this.read(tx, userId)) as PublicCart;
  }

  // The chosen options must come from the item's groups, within each group's min and max, and
  // be in stock.
  private checkOptions(
    groups: (GroupRule & { id: string; options: { id: string; name: string; isAvailable: boolean }[] })[],
    optionIds: string[],
  ) {
    const invalid = (message: string) => WebError.BadRequest("Some fields are invalid.", { fields: { optionIds: message } });
    const found = optionIds.map((id) => {
      for (const group of groups) {
        const option = group.options.find((candidate) => candidate.id === id);
        if (option) return { ...option, groupId: group.id };
      }
      throw invalid("Choose options from this item's option groups.");
    });
    const chosenGroupIds = found.map((option) => option.groupId);
    for (const group of groups) {
      const count = countIn(group.id, chosenGroupIds);
      if (count < group.minSelect || count > group.maxSelect) throw invalid(groupRuleMessage(group));
    }
    const soldOut = found.find((option) => !option.isAvailable);
    if (soldOut) throw unavailable(`${soldOut.name} is sold out.`);
  }
}

export const cartService = new CartService(database);
