import { readNote } from "./cart-schemas.js";
import { readInput, readPage, type PageQuery } from "./request-schemas.js";

// Money is in the smallest unit of `currency` (piasters for EGP), like the menu.

export type OrderStatus =
  | "placed" | "accepted" | "preparing" | "out_for_delivery" | "delivered" | "cancelled" | "rejected";

export type PaymentMethod = "cash";

export interface Address {
  area: string;
  street: string;
  building: string;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
  notes: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface PlaceOrderInput {
  address: Address;
  phone: string; // E.164
  paymentMethod: PaymentMethod;
  note: string | null;
  // The total the customer saw in the cart. Checkout refuses if the cart now costs anything else.
  expectedTotal: number;
}

export type OrderListQuery = PageQuery;

export interface OrderRestaurant {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
}

export interface OrderItemOptionView {
  groupName: string;
  name: string;
  extraPrice: number;
}

// Names and prices as they were when the order was placed.
export interface OrderItemView {
  id: string;
  menuItemId: string | null;
  name: string;
  itemPrice: number;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  note: string | null;
  options: OrderItemOptionView[];
}

export interface PublicOrder {
  id: string;
  number: number;
  status: OrderStatus;
  restaurant: OrderRestaurant;
  items: OrderItemView[];
  currency: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  address: Address;
  phone: string;
  note: string | null;
  placedAt: Date;
  cancelledAt: Date | null;
  // The restaurant's reason, only when the status is rejected.
  rejectReason: string | null;
  canCancel: boolean;
}

export interface OrderSummary {
  id: string;
  number: number;
  status: OrderStatus;
  restaurant: OrderRestaurant;
  itemCount: number;
  currency: string;
  total: number;
  placedAt: Date;
}

export interface OrderPage {
  orders: OrderSummary[];
  page: number;
  limit: number;
  total: number;
}

// Egyptian mobile numbers: 010, 011, 012, or 015 and 8 more digits, written locally
// (01012345678) or internationally (+201012345678, 00201012345678). Returns E.164.
export function normalizeEgyptianMobile(phone: string) {
  const compact = phone.replace(/[\s().-]/g, "");
  const match = compact.match(/^(?:\+20|0020|0)(1[0125][0-9]{8})$/);
  return match ? `+20${match[1]}` : null;
}

const addressLimits = { area: 100, street: 150, building: 50, floor: 20, apartment: 20, landmark: 150, notes: 200 };
// Far above any real order; keeps the number a safe integer.
const maxTotal = 100_000_000;

function readAddress(value: unknown, fields: Record<string, string>): Address {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fields.address = "Send the delivery address.";
    return {} as Address;
  }
  const address = value as Record<string, unknown>;
  const text = (key: keyof typeof addressLimits, required: boolean) => {
    const raw = address[key];
    const trimmed = typeof raw === "string" ? raw.trim() : raw == null ? "" : null;
    if (trimmed === null || trimmed.length > addressLimits[key] || (required && !trimmed)) {
      fields[`address.${key}`] = required
        ? `Enter 1 to ${addressLimits[key]} characters.` : `Use at most ${addressLimits[key]} characters.`;
      return null;
    }
    return trimmed || null;
  };

  const coordinate = (key: "latitude" | "longitude", limit: number) => {
    const raw = address[key];
    if (raw == null) return null;
    if (typeof raw !== "number" || !Number.isFinite(raw) || Math.abs(raw) > limit) {
      fields[`address.${key}`] = `Use a number from -${limit} to ${limit}.`;
      return null;
    }
    return raw;
  };
  const latitude = coordinate("latitude", 90);
  const longitude = coordinate("longitude", 180);
  if ((address.latitude == null) !== (address.longitude == null)) {
    fields["address.latitude"] ??= "Send latitude and longitude together, or neither.";
  }

  return {
    area: text("area", true) as string, street: text("street", true) as string,
    building: text("building", true) as string, floor: text("floor", false), apartment: text("apartment", false),
    landmark: text("landmark", false), notes: text("notes", false), latitude, longitude,
  };
}

export function parsePlaceOrder(body: unknown): PlaceOrderInput {
  const { values, fields, text, throwIfInvalid } = readInput(body);
  const address = readAddress(values.address, fields);

  const phone = normalizeEgyptianMobile(text("phone") ?? "");
  if (!phone) fields.phone = "Enter an Egyptian mobile number, for example 01012345678.";

  if (values.paymentMethod !== "cash") fields.paymentMethod = 'Only "cash" is accepted for now.';

  const note = readNote(values.note, fields);

  const expectedTotal = values.expectedTotal;
  if (!Number.isInteger(expectedTotal) || (expectedTotal as number) < 0 || (expectedTotal as number) > maxTotal) {
    fields.expectedTotal = "Send the cart's total as shown to the customer, in the smallest currency unit.";
  }

  throwIfInvalid();
  return { address, phone: phone as string, paymentMethod: "cash", note, expectedTotal: expectedTotal as number };
}

export function parseOrderListQuery(query: unknown): OrderListQuery {
  const input = readInput(query);
  const page = readPage(input);
  input.throwIfInvalid();
  return page;
}
