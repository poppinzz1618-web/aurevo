import { describe, expect, it } from 'vitest';
import {
  CART_LIMITS,
  addItemToCart,
  buildCustomerOrderNotesPayload,
  calculateCartSummary,
  createOrderIdempotencyKey,
  parseCustomerInfoFromOrderNotes,
  setCartItemQuantity,
  updateCartItemNotes,
  validateCheckoutContact,
} from '../src/lib/cart';
import {
  filterGroupedMenuSections,
  formatMoneyMinor,
  groupMenuItemsByCategory,
} from '../src/lib/menu';
import type { FirestoreTimestamp, MenuCategory, MenuItem } from '../src/lib/firebase/types';

const MOCK_TS = {} as FirestoreTimestamp;

function makeCategory(
  id: string,
  name: string,
  sortOrder: number,
  isVisible = true
): MenuCategory {
  return {
    id,
    restaurantId: 'rest_1',
    name,
    description: `${name} selection`,
    sortOrder,
    isVisible,
    createdAt: MOCK_TS,
    updatedAt: MOCK_TS,
  };
}

function makeItem(
  id: string,
  categoryId: string,
  name: string,
  priceMinor: number,
  sortOrder: number,
  overrides: Partial<MenuItem> = {}
): MenuItem {
  return {
    id,
    restaurantId: 'rest_1',
    categoryId,
    name,
    description: `Freshly prepared ${name}`,
    priceMinor,
    currency: 'USD',
    imageUrl: `https://example.com/${id}.jpg`,
    isAvailable: true,
    isPublished: true,
    categoryVisible: true,
    dietaryTags: [],
    sortOrder,
    createdAt: MOCK_TS,
    updatedAt: MOCK_TS,
    ...overrides,
  };
}

describe('Customer Menu Grouping & Currency Formatting', () => {
  it('preserves all imported published items across ordered categories (50-item catalogue)', () => {
    const categories = [
      makeCategory('cat_2', 'Signature Cakes', 2),
      makeCategory('cat_1', 'Cupcakes & Bites', 1),
      makeCategory('cat_hidden', 'Seasonal Hidden', 3, false),
    ];

    const items: MenuItem[] = [];
    for (let i = 1; i <= 25; i += 1) {
      items.push(makeItem(`cup_${i}`, 'cat_1', `Cupcake ${i}`, 450 + i * 10, i));
      items.push(makeItem(`cake_${i}`, 'cat_2', `Cake ${i}`, 2800 + i * 50, i));
    }
    // Hidden category item should stay excluded
    items.push(
      makeItem('hidden_1', 'cat_hidden', 'Secret Loaf', 1200, 1, {
        categoryVisible: false,
      })
    );

    const grouped = groupMenuItemsByCategory(categories, items);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].category.id).toBe('cat_1');
    expect(grouped[1].category.id).toBe('cat_2');
    expect(grouped[0].items.length + grouped[1].items.length).toBe(50);

    const searched = filterGroupedMenuSections(grouped, 'Cupcake 12');
    expect(searched).toHaveLength(1);
    expect(searched[0].items.map((entry) => entry.id)).toEqual(['cup_12']);
  });

  it('formats minor currency units accurately across USD and zero-decimal currencies', () => {
    expect(formatMoneyMinor(1250, 'USD')).toContain('12.50');
    expect(formatMoneyMinor(500, 'JPY')).toContain('500');
  });
});

describe('Customer Cart, Contact Validation & Order Metadata', () => {
  it('adds, increments, decrements, updates notes, and calculates subtotal & total accurately', () => {
    const truffleCake = makeItem('item_1', 'cat_2', 'Dark Truffle Cake', 3200, 1);
    const icedLatte = makeItem('item_2', 'cat_1', 'Iced Matcha', 550, 2);
    const soldOutItem = makeItem('item_3', 'cat_1', 'Sold Out Tart', 800, 3, {
      isAvailable: false,
    });

    let cart = addItemToCart([], soldOutItem, 1);
    expect(cart).toHaveLength(0);

    cart = addItemToCart(cart, truffleCake, 1);
    cart = addItemToCart(cart, icedLatte, 2);
    cart = updateCartItemNotes(cart, 'item_2', 'Oat milk');

    expect(calculateCartSummary(cart, 'USD')).toEqual({
      lineCount: 2,
      totalUnits: 3,
      subtotalMinor: 3200 + 2 * 550,
      taxMinor: 0,
      totalMinor: 4300,
      currency: 'USD',
    });

    // Increment and decrement
    cart = setCartItemQuantity(cart, 'item_2', 3);
    expect(calculateCartSummary(cart, 'USD').totalMinor).toBe(3200 + 3 * 550);

    cart = setCartItemQuantity(cart, 'item_1', 0);
    expect(cart).toHaveLength(1);
    expect(cart[0].notes).toBe('Oat milk');
  });

  it('validates checkout contact fields and formats customerNotes cleanly within server limit', () => {
    expect(
      validateCheckoutContact({ customerName: 'A', customerPhone: '123' })
    ).toEqual({
      customerName: 'Enter your name (at least 2 characters).',
      customerPhone: 'Enter a valid phone number so the restaurant can reach you.',
    });

    expect(
      validateCheckoutContact({
        customerName: 'Maya Lin',
        customerPhone: '+1 (555) 234-5678',
      })
    ).toEqual({});

    const encoded = buildCustomerOrderNotesPayload({
      customerName: 'Maya Lin',
      customerPhone: '+1 555 234 5678',
      specialNotes: 'Write Happy Birthday on the box',
    });
    expect(encoded.length).toBeLessThanOrEqual(
      CART_LIMITS.maxCustomerNotesLength
    );

    expect(parseCustomerInfoFromOrderNotes(encoded)).toEqual({
      customerName: 'Maya Lin',
      customerPhone: '+1 555 234 5678',
      notes: 'Write Happy Birthday on the box',
    });
  });

  it('creates valid idempotency keys matching Cloud Function regex rules', () => {
    const key = createOrderIdempotencyKey();
    expect(key).toMatch(/^[a-zA-Z0-9_-]{8,128}$/);
  });
});
