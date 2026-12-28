import type { OrderStatus, PublicOrder } from "./order-schemas.js";
import { readInput, readPage, type AuthenticatedLocals, type PageQuery } from "./request-schemas.js";

export const restaurantRoles = ["owner", "manager", "staff"] as const;
export type RestaurantRole = (typeof restaurantRoles)[number];

// Set by requireRestaurantMember, after verifyToken.
export interface MemberLocals extends AuthenticatedLocals {
  membership: { restaurantId: string; role: RestaurantRole };
}

export interface MyRestaurant {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  role: RestaurantRole;
}

// The tabs of the orders screen and the statuses in each.
export const orderTabs = {
  new: ["placed"],
  in_progress: ["accepted", "preparing"],
  done: ["out_for_delivery", "delivered", "rejected", "cancelled"],
} satisfies Record<string, OrderStatus[]>;
export type OrderTab = keyof typeof orderTabs;

export interface MerchantOrderListQuery extends PageQuery {
  tab: OrderTab;
}

// Every status the restaurant can set, and the only status it can be set from.
export const previousStatus = {
  accepted: "placed",
  rejected: "placed",
  preparing: "accepted",
  out_for_delivery: "preparing",
} as const satisfies Partial<Record<OrderStatus, OrderStatus>>;
export type MerchantStatus = keyof typeof previousStatus;

export interface UpdateOrderInput {
  status: MerchantStatus;
  // Set exactly when status is rejected.
  reason: string | null;
}

export interface OrderEventView {
  status: OrderStatus;
  at: Date;
  // Full name of the customer or team member; null if they have no name or deleted their account.
  by: string | null;
}

export interface MerchantOrder extends Omit<PublicOrder, "restaurant" | "canCancel"> {
  history: OrderEventView[];
}

export interface MerchantOrderSummary {
  id: string;
  number: number;
  status: OrderStatus;
  itemCount: number;
  currency: string;
  total: number;
  placedAt: Date;
}

export interface MerchantOrderPage extends PageQuery {
  orders: MerchantOrderSummary[];
  total: number;
}

// Matches the CHECK constraint on orders.reject_reason.
const maxReasonLength = 200;

export function parseMerchantOrderListQuery(query: unknown): MerchantOrderListQuery {
  const input = readInput(query);
  const tab = input.values.tab === undefined ? "new" : input.text("tab") ?? "";
  if (!Object.hasOwn(orderTabs, tab)) input.fields.tab = "Use new, in_progress, or done.";
  const page = readPage(input);
  input.throwIfInvalid();
  return { ...page, tab: tab as OrderTab };
}

export function parseUpdateOrder(body: unknown): UpdateOrderInput {
  const { values, fields, text, throwIfInvalid } = readInput(body);
  const status = text("status") ?? "";
  const reason = text("reason")?.trim() || null;
  if (!Object.hasOwn(previousStatus, status)) {
    fields.status = "Use accepted, rejected, preparing, or out_for_delivery.";
  } else if (status === "rejected") {
    if (!reason || reason.length > maxReasonLength) {
      fields.reason = `Tell the customer why, in 1 to ${maxReasonLength} characters.`;
    }
  } else if (values.reason != null) {
    fields.reason = "Only a rejected order has a reason.";
  }
  throwIfInvalid();
  return { status: status as MerchantStatus, reason };
}
