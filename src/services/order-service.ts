import { database, type Database } from "../db/index.js";
import type { Prisma } from "../db/generated/prisma/client.js";
import type {
  OrderListQuery, OrderPage, OrderSummary, PlaceOrderInput, PublicOrder,
} from "../schemas/order-schemas.js";
import { readUuid } from "../schemas/request-schemas.js";
import { WebError } from "../utilities/web-errors.js";
import { cartSelect, summarizeCart } from "./cart-service.js";

const restaurantSelect = { select: { id: true, slug: true, name: true, logoUrl: true } } as const;

export const orderSelect = {
  id: true, number: true, status: true, currency: true, subtotal: true, deliveryFee: true, total: true,
  paymentMethod: true, phone: true, area: true, street: true, building: true, floor: true, apartment: true,
  landmark: true, addressNotes: true, latitude: true, longitude: true, note: true, placedAt: true, cancelledAt: true,
  rejectReason: true,
  restaurant: restaurantSelect,
  items: {
    orderBy: { position: "asc" },
    select: {
      id: true, menuItemId: true, name: true, itemPrice: true, unitPrice: true, quantity: true, lineTotal: true,
      note: true,
      options: { orderBy: { position: "asc" }, select: { groupName: true, name: true, extraPrice: true } },
    },
  },
} satisfies Prisma.OrderSelect;

const summarySelect = {
  id: true, number: true, status: true, currency: true, total: true, placedAt: true,
  restaurant: restaurantSelect, items: { select: { quantity: true } },
} satisfies Prisma.OrderSelect;

type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

export const toPublicOrder = ({
  area, street, building, floor, apartment, landmark, addressNotes, latitude, longitude, ...order
}: OrderRow): PublicOrder => ({
  ...order,
  address: { area, street, building, floor, apartment, landmark, notes: addressNotes, latitude, longitude },
  canCancel: order.status === "placed",
});

export const orderNotFound = () => WebError.NotFound("This order does not exist.");

export class OrderService {
  constructor(private readonly db: Database) {}

  // Turns the user's cart into an order in one transaction: lock the cart, check and price it
  // at today's menu, copy it into the order, delete the cart. A second tap on "Place order"
  // waits for the lock, then finds no cart, so it can never create a second order.
  async place(userId: string, input: PlaceOrderInput): Promise<PublicOrder> {
    return this.db.client.$transaction(async (tx) => {
      // An UPDATE holds the row lock until commit, like SELECT ... FOR UPDATE (see CartService).
      const locked = await tx.cart.updateMany({ where: { userId }, data: { updatedAt: new Date() } });
      const cart = locked.count ? await tx.cart.findUnique({ where: { userId }, select: cartSelect }) : null;
      if (!cart || cart.items.length === 0) throw new WebError(409, "CartEmptyError", "Your cart is empty.");

      const summary = summarizeCart(cart, new Date());
      if (!summary.canCheckout) {
        throw new WebError(409, "CartIssuesError", "Fix the problems in your cart, then place the order again.",
          { issues: summary.issues, cart: summary });
      }
      // The customer agreed to expectedTotal; never charge a different amount silently.
      if (summary.total !== input.expectedTotal) {
        throw new WebError(409, "PriceChangedError",
          "Your cart's total has changed. Check the new total, then place the order again.", { cart: summary });
      }

      const { address } = input;
      const order = await tx.order.create({
        data: {
          userId, restaurantId: summary.restaurant.id, paymentMethod: input.paymentMethod, currency: summary.currency,
          subtotal: summary.subtotal, deliveryFee: summary.deliveryFee, total: summary.total,
          phone: input.phone, area: address.area, street: address.street, building: address.building,
          floor: address.floor, apartment: address.apartment, landmark: address.landmark,
          addressNotes: address.notes, latitude: address.latitude, longitude: address.longitude, note: input.note,
          events: { create: [{ status: "placed", changedById: userId }] },
          items: {
            create: summary.items.map((line, position) => ({
              menuItemId: line.menuItemId, position, name: line.name,
              itemPrice: line.unitPrice - line.options.reduce((sum, option) => sum + option.extraPrice, 0),
              unitPrice: line.unitPrice, quantity: line.quantity, lineTotal: line.lineTotal, note: line.note,
              options: {
                create: line.options.map((option, optionPosition) => ({
                  menuOptionId: option.id, position: optionPosition, groupName: option.groupName, name: option.name,
                  extraPrice: option.extraPrice,
                })),
              },
            })),
          },
        },
        select: orderSelect,
      });
      await tx.cart.deleteMany({ where: { id: cart.id } });
      return toPublicOrder(order);
    });
  }

  // The user's orders, newest first.
  async list(userId: string, { page, limit }: OrderListQuery): Promise<OrderPage> {
    const where = { userId };
    const [rows, total] = await Promise.all([
      this.db.client.order.findMany({
        where, orderBy: [{ placedAt: "desc" }, { number: "desc" }], skip: (page - 1) * limit, take: limit,
        select: summarySelect,
      }),
      this.db.client.order.count({ where }),
    ]);
    const orders: OrderSummary[] = rows.map(({ items, ...order }) => ({
      ...order, itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    }));
    return { orders, page, limit, total };
  }

  // Someone else's order is a 404, the same as one that does not exist.
  async get(userId: string, orderId: string): Promise<PublicOrder> {
    const id = readUuid(orderId);
    const order = id ? await this.db.client.order.findFirst({ where: { id, userId }, select: orderSelect }) : null;
    if (!order) throw orderNotFound();
    return toPublicOrder(order);
  }

  // Only while placed. The status is part of the update's WHERE, so a cancel can never
  // overwrite a status the restaurant set at the same moment.
  async cancel(userId: string, orderId: string): Promise<PublicOrder> {
    const id = readUuid(orderId);
    if (!id) throw orderNotFound();
    await this.db.client.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id, userId, status: "placed" }, data: { status: "cancelled", cancelledAt: new Date() },
      });
      if (!count) {
        const exists = await tx.order.count({ where: { id, userId } });
        if (!exists) throw orderNotFound();
        throw WebError.Conflict("This order can no longer be cancelled.");
      }
      await tx.orderEvent.create({ data: { orderId: id, status: "cancelled", changedById: userId } });
    });
    return this.get(userId, id);
  }
}

export const orderService = new OrderService(database);
