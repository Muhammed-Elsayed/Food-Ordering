import type { Prisma } from "../db/generated/prisma/client.js";
import { database, type Database } from "../db/index.js";
import {
  orderTabs, previousStatus, type MerchantOrder, type MerchantOrderListQuery, type MerchantOrderPage,
  type UpdateOrderInput,
} from "../schemas/merchant-schemas.js";
import { readUuid } from "../schemas/request-schemas.js";
import { WebError } from "../utilities/web-errors.js";
import { orderNotFound, orderSelect, toPublicOrder } from "./order-service.js";

const merchantOrderSelect = {
  ...orderSelect,
  events: {
    orderBy: { createdAt: "asc" },
    select: { status: true, createdAt: true, changedBy: { select: { firstName: true, lastName: true } } },
  },
} satisfies Prisma.OrderSelect;

const fullName = (person: { firstName: string | null; lastName: string | null } | null) =>
  [person?.firstName, person?.lastName].filter(Boolean).join(" ") || null;

// The restaurant's side of orders. Callers have already checked that the user is a member of
// restaurantId (requireRestaurantMember); every query is limited to that restaurant.
export class MerchantOrderService {
  constructor(private readonly db: Database) {}

  // Open orders are oldest first, so nobody waits behind a newer order; done ones newest first.
  async list(restaurantId: string, { tab, page, limit }: MerchantOrderListQuery): Promise<MerchantOrderPage> {
    const where = { restaurantId, status: { in: [...orderTabs[tab]] } };
    const direction = tab === "done" ? "desc" : "asc";
    const [rows, total] = await Promise.all([
      this.db.client.order.findMany({
        where, orderBy: [{ placedAt: direction }, { number: direction }], skip: (page - 1) * limit, take: limit,
        select: {
          id: true, number: true, status: true, currency: true, total: true, placedAt: true,
          items: { select: { quantity: true } },
        },
      }),
      this.db.client.order.count({ where }),
    ]);
    const orders = rows.map(({ items, ...order }) => ({
      ...order, itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    }));
    return { orders, page, limit, total };
  }

  // Another restaurant's order is a 404, the same as one that does not exist.
  async get(restaurantId: string, orderId: string): Promise<MerchantOrder> {
    const id = readUuid(orderId);
    const row = id
      ? await this.db.client.order.findFirst({ where: { id, restaurantId }, select: merchantOrderSelect }) : null;
    if (!row) throw orderNotFound();
    const { events, ...order } = row;
    const { restaurant: _restaurant, canCancel: _canCancel, ...shared } = toPublicOrder(order);
    const history = events.map((event) => ({
      status: event.status, at: event.createdAt, by: fullName(event.changedBy),
    }));
    return { ...shared, history };
  }

  // The previous status is part of the update's WHERE, so when two people act at once (or the
  // customer cancels), the first one wins and the other gets a 409 with the current status.
  async update(
    restaurantId: string, orderId: string, userId: string, { status, reason }: UpdateOrderInput,
  ): Promise<MerchantOrder> {
    const id = readUuid(orderId);
    if (!id) throw orderNotFound();
    await this.db.client.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id, restaurantId, status: previousStatus[status] }, data: { status, rejectReason: reason },
      });
      if (!count) {
        const current = await tx.order.findFirst({ where: { id, restaurantId }, select: { status: true } });
        if (!current) throw orderNotFound();
        const [now, next] = [current.status, status].map((value) => value.replaceAll("_", " "));
        throw new WebError(409, "OrderStatusConflictError",
          now === next ? `This order is already ${now}.` : `This order is ${now}, so it can't be changed to ${next}.`,
          { status: current.status });
      }
      await tx.orderEvent.create({ data: { orderId: id, status, changedById: userId } });
    });
    return this.get(restaurantId, id);
  }
}

export const merchantOrderService = new MerchantOrderService(database);
