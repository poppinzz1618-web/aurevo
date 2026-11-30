/**
 * Centralized Multi-Tenant Firestore Collection & Document Paths
 *
 * All tenant-owned data is nested under `restaurants/{restaurantId}` so that
 * tenant boundaries are structurally explicit and verifiable in firestore.rules.
 */

export const FIRESTORE_COLLECTIONS = {
  restaurants: 'restaurants',
  restaurantSlugs: 'restaurantSlugs',
  users: 'users',
  supportTickets: 'supportTickets',
  platformSettings: 'platformSettings',
} as const;

const SAFE_FIRESTORE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Validates that a Firestore document ID contains no path separators (`/`) or
 * traversal segments (`..`), matching the `isValidId` guard in `firestore.rules`.
 */
export function assertValidFirestoreId(value: string, label = 'document ID'): string {
  const trimmed = value.trim();
  if (!SAFE_FIRESTORE_ID_REGEX.test(trimmed)) {
    throw new Error(`Invalid Firestore ${label}: expected 1-128 alphanumeric, underscore, or hyphen characters.`);
  }
  return trimmed;
}

export const tenantPaths = {
  restaurantDoc: (restaurantId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}`,

  categoriesCollection: (restaurantId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/categories`,

  categoryDoc: (restaurantId: string, categoryId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/categories/${assertValidFirestoreId(categoryId, 'categoryId')}`,

  beveragesCollection: (restaurantId: string) =>
    `restaurants/${assertValidFirestoreId(restaurantId, 'restaurantId')}/beverages`,

  beverageDoc: (restaurantId: string, beverageId: string) =>
    `restaurants/${assertValidFirestoreId(restaurantId, 'restaurantId')}/beverages/${assertValidFirestoreId(beverageId, 'beverageId')}`,

  beverageMenuCollection: (restaurantId: string) =>
    `restaurants/${assertValidFirestoreId(restaurantId, 'restaurantId')}/beverageMenu`,

  beverageMenuDoc: (restaurantId: string, beverageId: string) =>
    `restaurants/${assertValidFirestoreId(restaurantId, 'restaurantId')}/beverageMenu/${assertValidFirestoreId(beverageId, 'beverageId')}`,

  menuItemsCollection: (restaurantId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/menuItems`,

  menuItemDoc: (restaurantId: string, itemId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/menuItems/${assertValidFirestoreId(itemId, 'itemId')}`,

  tablesCollection: (restaurantId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/tables`,

  tableDoc: (restaurantId: string, tableId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/tables/${assertValidFirestoreId(tableId, 'tableId')}`,

  ordersCollection: (restaurantId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/orders`,

  orderDoc: (restaurantId: string, orderId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/orders/${assertValidFirestoreId(orderId, 'orderId')}`,

  featureSettingsDoc: (restaurantId: string) =>
    `restaurants/${assertValidFirestoreId(restaurantId, 'restaurantId')}/featureSettings/current`,

  dailySnackDayDoc: (restaurantId: string, dayId: string) =>
    `restaurants/${assertValidFirestoreId(restaurantId, 'restaurantId')}/dailySnackDays/${assertValidFirestoreId(dayId, 'dayId')}`,

  subscriptionDoc: (restaurantId: string) =>
    `${FIRESTORE_COLLECTIONS.restaurants}/${assertValidFirestoreId(restaurantId, 'restaurantId')}/subscription/current`,

  slugDoc: (slug: string) =>
    `${FIRESTORE_COLLECTIONS.restaurantSlugs}/${normalizeRestaurantSlug(slug)}`,

  userDoc: (uid: string) =>
    `${FIRESTORE_COLLECTIONS.users}/${assertValidFirestoreId(uid, 'uid')}`,

  supportTicketDoc: (ticketId: string) =>
    `${FIRESTORE_COLLECTIONS.supportTickets}/${assertValidFirestoreId(ticketId, 'ticketId')}`,

  platformSettingsDoc: (docId = 'global') =>
    `${FIRESTORE_COLLECTIONS.platformSettings}/${assertValidFirestoreId(docId, 'platformSettingsId')}`,
} as const;

/**
 * Normalizes a restaurant slug for canonical URL routing (`/menu/:slug`)
 * and deterministic Firestore slug index lookups.
 */
export function normalizeRestaurantSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}
