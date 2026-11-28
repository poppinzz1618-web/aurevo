import type { MenuItem } from './firebase/types';

export const CART_LIMITS = {
  maxLines: 20,
  maxLineQuantity: 99,
  maxTotalUnits: 200,
  maxItemNotesLength: 200,
  maxCustomerNotesLength: 400,
} as const;

export interface CartLineItem {
  menuItemId: string;
  name: string;
  priceMinor: number;
  currency: string;
  imageUrl: string | null;
  quantity: number;
  notes?: string;
}

export interface CartSummary {
  lineCount: number;
  totalUnits: number;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
}

export interface CustomerCheckoutContactInput {
  customerName: string;
  customerPhone: string;
  specialNotes?: string;
}

export interface ParsedCustomerOrderInfo {
  customerName: string | null;
  customerPhone: string | null;
  notes: string | null;
}

export function getTotalCartUnits(cart: CartLineItem[]): number {
  return cart.reduce((sum, item) => sum + item.quantity, 0);
}

export function addItemToCart(
  cart: CartLineItem[],
  menuItem: Pick<
    MenuItem,
    'id' | 'name' | 'priceMinor' | 'currency' | 'imageUrl' | 'isAvailable' | 'itemType'
  >,
  quantityToAdd = 1,
  notes?: string
): CartLineItem[] {
  if (!menuItem.isAvailable) {
    return cart;
  }

  const safeAdd = Math.max(1, Math.trunc(quantityToAdd));
  const currentTotalUnits = getTotalCartUnits(cart);
  const existingIndex = cart.findIndex(
    (entry) => entry.menuItemId === menuItem.id
  );
  const trimmedNotes =
    notes !== undefined
      ? notes.trim().slice(0, CART_LIMITS.maxItemNotesLength)
      : undefined;

  if (existingIndex === -1) {
    if (cart.length >= CART_LIMITS.maxLines) {
      return cart;
    }
    const allowedQty = Math.min(
      safeAdd,
      CART_LIMITS.maxLineQuantity,
      CART_LIMITS.maxTotalUnits - currentTotalUnits
    );
    if (allowedQty <= 0) {
      return cart;
    }

    return [
      ...cart,
      {
        menuItemId: menuItem.id,
        name: menuItem.name,
        priceMinor: menuItem.priceMinor,
        currency: menuItem.currency,
        imageUrl: menuItem.imageUrl,
        quantity: allowedQty,
        ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      },
    ];
  }

  const existing = cart[existingIndex];
  const remainingGlobalCapacity =
    CART_LIMITS.maxTotalUnits - (currentTotalUnits - existing.quantity);
  const nextQuantity = Math.min(
    existing.quantity + safeAdd,
    CART_LIMITS.maxLineQuantity,
    remainingGlobalCapacity
  );

  const updatedItem: CartLineItem = {
    ...existing,
    priceMinor: menuItem.priceMinor,
    name: menuItem.name,
    imageUrl: menuItem.imageUrl,
    quantity: nextQuantity,
    ...(trimmedNotes !== undefined
      ? trimmedNotes
        ? { notes: trimmedNotes }
        : { notes: undefined }
      : {}),
  };

  return cart.map((entry, idx) => (idx === existingIndex ? updatedItem : entry));
}

export function setCartItemQuantity(
  cart: CartLineItem[],
  menuItemId: string,
  nextQuantity: number
): CartLineItem[] {
  const safeTarget = Math.trunc(nextQuantity);
  if (safeTarget <= 0) {
    return cart.filter((entry) => entry.menuItemId !== menuItemId);
  }

  const existing = cart.find((entry) => entry.menuItemId === menuItemId);
  if (!existing) {
    return cart;
  }

  const otherUnits = cart
    .filter((entry) => entry.menuItemId !== menuItemId)
    .reduce((sum, entry) => sum + entry.quantity, 0);

  const clampedQty = Math.min(
    safeTarget,
    CART_LIMITS.maxLineQuantity,
    CART_LIMITS.maxTotalUnits - otherUnits
  );

  if (clampedQty <= 0) {
    return cart.filter((entry) => entry.menuItemId !== menuItemId);
  }

  return cart.map((entry) =>
    entry.menuItemId === menuItemId ? { ...entry, quantity: clampedQty } : entry
  );
}

export function updateCartItemNotes(
  cart: CartLineItem[],
  menuItemId: string,
  notes: string
): CartLineItem[] {
  const cleanNotes = notes.trim().slice(0, CART_LIMITS.maxItemNotesLength);
  return cart.map((entry) =>
    entry.menuItemId === menuItemId
      ? { ...entry, notes: cleanNotes || undefined }
      : entry
  );
}

export function calculateCartSummary(
  cart: CartLineItem[],
  fallbackCurrency = 'USD'
): CartSummary {
  let subtotalMinor = 0;
  let totalUnits = 0;

  for (const item of cart) {
    totalUnits += item.quantity;
    subtotalMinor += item.priceMinor * item.quantity;
  }

  const taxMinor = 0;
  return {
    lineCount: cart.length,
    totalUnits,
    subtotalMinor,
    taxMinor,
    totalMinor: subtotalMinor + taxMinor,
    currency: cart[0]?.currency ?? fallbackCurrency,
  };
}

export function validateCheckoutContact(
  input: CustomerCheckoutContactInput
): { customerName?: string; customerPhone?: string } {
  const errors: { customerName?: string; customerPhone?: string } = {};
  const cleanName = input.customerName.trim();
  const cleanPhone = input.customerPhone.trim();
  const digitCount = cleanPhone.replace(/\D/g, '').length;

  if (cleanName.length < 2) {
    errors.customerName = 'Enter your name (at least 2 characters).';
  }
  if (!cleanPhone || digitCount < 7 || digitCount > 15 || !/^[+\d\s\-().]+$/.test(cleanPhone)) {
    errors.customerPhone = 'Enter a valid phone number so the restaurant can reach you.';
  }

  return errors;
}

/**
 * Formats required customer contact details and optional instructions inside
 * `customerNotes` within `createVerifiedOrder`'s 400-character limit.
 */
export function buildCustomerOrderNotesPayload(
  input: CustomerCheckoutContactInput
): string {
  const cleanName = input.customerName.trim().replace(/\|/g, '/').slice(0, 80);
  const cleanPhone = input.customerPhone.trim().replace(/\|/g, '/').slice(0, 32);
  const cleanSpecial = (input.specialNotes ?? '')
    .trim()
    .replace(/\|/g, '/');

  const prefix = `Customer: ${cleanName} | Phone: ${cleanPhone}`;
  if (!cleanSpecial) {
    return prefix.slice(0, CART_LIMITS.maxCustomerNotesLength);
  }

  const combined = `${prefix} | Notes: ${cleanSpecial}`;
  return combined.slice(0, CART_LIMITS.maxCustomerNotesLength);
}

/**
 * Extracts structured customer contact info from persisted `customerNotes`
 * for the Restaurant Owner live orders board.
 */
export function parseCustomerInfoFromOrderNotes(
  rawNotes?: string | null
): ParsedCustomerOrderInfo {
  const trimmed = rawNotes?.trim() ?? '';
  if (!trimmed) {
    return { customerName: null, customerPhone: null, notes: null };
  }

  const parts = trimmed.split('|').map((part) => part.trim());
  let customerName: string | null = null;
  let customerPhone: string | null = null;
  const leftoverNotes: string[] = [];

  for (const part of parts) {
    if (part.toLowerCase().startsWith('customer:')) {
      customerName = part.slice('customer:'.length).trim() || null;
    } else if (part.toLowerCase().startsWith('phone:')) {
      customerPhone = part.slice('phone:'.length).trim() || null;
    } else if (part.toLowerCase().startsWith('notes:')) {
      const value = part.slice('notes:'.length).trim();
      if (value) leftoverNotes.push(value);
    } else if (part) {
      leftoverNotes.push(part);
    }
  }

  return {
    customerName,
    customerPhone,
    notes: leftoverNotes.length > 0 ? leftoverNotes.join(' · ') : null,
  };
}

export function createOrderIdempotencyKey(): string {
  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '')
      : `${Math.random().toString(36).slice(2, 10)}${Math.random()
          .toString(36)
          .slice(2, 10)}`;
  return `ord_${Date.now()}_${randomSuffix}`.slice(0, 64);
}
