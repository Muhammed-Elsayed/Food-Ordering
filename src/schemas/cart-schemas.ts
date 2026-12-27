import { cartConfig } from "../config/index.js";
import { readInput, readUuid } from "./request-schemas.js";

// Money is in the smallest unit of `currency` (piasters for EGP), like the menu.

export interface AddCartItemInput {
  menuItemId: string;
  quantity: number;
  optionIds: string[];
  note: string | null;
}

// At least one of the two is set.
export interface UpdateCartItemInput {
  quantity?: number;
  note?: string | null;
}

// Why the cart cannot be checked out yet. Line issues carry the cartItemId to fix.
export type CartIssueCode =
  | "restaurant_unavailable" // hidden from the app
  | "restaurant_closed" // switch off or outside opening hours
  | "item_unavailable" // sold out or removed from the menu
  | "option_unavailable" // a chosen option is sold out or removed
  | "options_changed" // the item's choices changed, so the chosen options no longer fit
  | "below_minimum"; // subtotal under the restaurant's minimum order

export interface CartIssue {
  code: CartIssueCode;
  message: string;
  cartItemId?: string;
}

export interface CartLineOption {
  id: string;
  groupName: string;
  name: string;
  extraPrice: number;
}

export interface CartLine {
  id: string;
  menuItemId: string;
  name: string;
  imageUrl: string | null;
  quantity: number;
  note: string | null;
  options: CartLineOption[];
  // Item price plus the chosen options' extra prices, at today's menu prices.
  unitPrice: number;
  lineTotal: number;
  // False when this line has an issue.
  isAvailable: boolean;
}

export interface CartRestaurant {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  isOpen: boolean;
  deliveryMinutes: { min: number; max: number };
}

export interface PublicCart {
  restaurant: CartRestaurant;
  currency: string;
  items: CartLine[];
  // Sum of quantities.
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
  minimumOrder: number;
  issues: CartIssue[];
  canCheckout: boolean;
}

// The note on a cart line or an order: trimmed, empty means none.
export function readNote(value: unknown, fields: Record<string, string>, key = "note") {
  if (value === undefined || value === null) return null;
  const note = typeof value === "string" ? value.trim() : null;
  if (note === null || note.length > cartConfig.maxNoteLength) {
    fields[key] = `Use at most ${cartConfig.maxNoteLength} characters.`;
    return null;
  }
  return note || null;
}

function readQuantity(value: unknown, fields: Record<string, string>) {
  const { maxQuantity } = cartConfig;
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > maxQuantity) {
    fields.quantity = `Use a whole number from 1 to ${maxQuantity}.`;
  }
  return value as number;
}

// More ids than any item could need is a malformed request, not a big order.
const maxOptionIds = 30;

export function parseAddCartItem(body: unknown): AddCartItemInput {
  const { values, fields, throwIfInvalid } = readInput(body);

  const menuItemId = readUuid(values.menuItemId);
  if (!menuItemId) fields.menuItemId = "Send the id of a menu item.";

  const quantity = values.quantity === undefined ? 1 : readQuantity(values.quantity, fields);

  let optionIds: string[] = [];
  if (values.optionIds !== undefined) {
    const ids = Array.isArray(values.optionIds) ? values.optionIds.map(readUuid) : [null];
    if (ids.length > maxOptionIds || ids.some((id) => id === null)) {
      fields.optionIds = "Send a list of option ids from the menu.";
    } else if (new Set(ids).size !== ids.length) {
      fields.optionIds = "Choose each option once.";
    } else {
      optionIds = ids as string[];
    }
  }

  const note = readNote(values.note, fields);
  throwIfInvalid();
  return { menuItemId: menuItemId as string, quantity, optionIds, note };
}

export function parseUpdateCartItem(body: unknown): UpdateCartItemInput {
  const { values, fields, throwIfInvalid } = readInput(body);
  if (values.quantity === undefined && values.note === undefined) {
    fields.quantity = "Send quantity, note, or both.";
  }
  const input: UpdateCartItemInput = {};
  if (values.quantity !== undefined) input.quantity = readQuantity(values.quantity, fields);
  if (values.note !== undefined) input.note = readNote(values.note, fields);
  throwIfInvalid();
  return input;
}
