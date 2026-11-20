import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { signInAnonymously } from 'firebase/auth';
import { ensureAppCheckInitialized, getFirebaseServices } from './app';
import { mapFirebaseError, type AurevoServiceError } from './errors';
import { normalizeRestaurantSlug, tenantPaths } from './paths';
import type {
  CreateVerifiedOrderRequest,
  CreateVerifiedOrderResponse,
  MenuCategory,
  MenuItem,
  OrderRequestLineItem,
  RestaurantProfile,
  RestaurantSlugIndex,
} from './types';

export type FirestoreResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AurevoServiceError };

export interface PublishedMenuPayload {
  restaurant: RestaurantProfile;
  categories: MenuCategory[];
  items: MenuItem[];
}

export interface SubmitCustomerOrderInput {
  restaurantId: string;
  tableNumber: string;
  items: OrderRequestLineItem[];
  customerNotes?: string;
  idempotencyKey?: string;
}

/**
 * Resolves a public restaurant URL slug (`/menu/:slug`) via the public slug index
 * and fetches the isolated tenant's published categories and menu items.
 *
 * All public list queries explicitly include the visibility and publication
 * constraints required by `firestore.rules` (rules are never used as filters).
 */
export async function fetchPublishedMenuBySlug(
  rawSlug: string
): Promise<FirestoreResult<PublishedMenuPayload | null>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Cloud Firestore is not connected in this environment. Configure VITE_FIREBASE_* variables in .env.local to load live restaurant menus.',
      },
    };
  }

  const slug = normalizeRestaurantSlug(rawSlug);
  if (!slug || slug.length < 2 || slug.length > 80) {
    return { ok: true, data: null };
  }

  try {
    const slugSnap = await getDoc(doc(services.db, tenantPaths.slugDoc(slug)));
    if (!slugSnap.exists()) {
      return { ok: true, data: null };
    }

    const slugRecord = slugSnap.data() as RestaurantSlugIndex;
    if (!slugRecord.active || !slugRecord.restaurantId) {
      return { ok: true, data: null };
    }

    const restaurantId = slugRecord.restaurantId;
    const restaurantSnap = await getDoc(
      doc(services.db, tenantPaths.restaurantDoc(restaurantId))
    );
    if (!restaurantSnap.exists()) {
      return { ok: true, data: null };
    }

    const restaurant = {
      id: restaurantSnap.id,
      ...(restaurantSnap.data() as Omit<RestaurantProfile, 'id'>),
    };

    if (restaurant.status !== 'active' || !restaurant.menuPublished) {
      return { ok: true, data: null };
    }

    const categoriesQuery = query(
      collection(services.db, tenantPaths.categoriesCollection(restaurantId)),
      where('isVisible', '==', true),
      orderBy('sortOrder', 'asc'),
      limit(100)
    );
    const itemsQuery = query(
      collection(services.db, tenantPaths.menuItemsCollection(restaurantId)),
      where('isPublished', '==', true),
      where('categoryVisible', '==', true),
      orderBy('sortOrder', 'asc'),
      limit(500)
    );

    const [categoriesSnap, itemsSnap] = await Promise.all([
      getDocs(categoriesQuery),
      getDocs(itemsQuery),
    ]);

    const categories: MenuCategory[] = categoriesSnap.docs.map((entry) => ({
      id: entry.id,
      ...(entry.data() as Omit<MenuCategory, 'id'>),
    }));

    const visibleCategoryIds = new Set(categories.map((cat) => cat.id));

    const items: MenuItem[] = itemsSnap.docs
      .map((entry) => ({
        id: entry.id,
        ...(entry.data() as Omit<MenuItem, 'id'>),
      }))
      .filter((item) => visibleCategoryIds.has(item.categoryId));

    return {
      ok: true,
      data: { restaurant, categories, items },
    };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

/**
 * Submits a customer order exclusively through the `createVerifiedOrder`
 * Cloud Function v2 callable endpoint.
 *
 * Client-side price, tax, discount, and total values are never sent or trusted;
 * the server fetches authoritative prices from Firestore and returns the
 * verified order ID and total.
 */
export async function submitCustomerOrder(
  input: SubmitCustomerOrderInput
): Promise<FirestoreResult<CreateVerifiedOrderResponse>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Firebase services are not connected in this environment. Configure VITE_FIREBASE_* variables in .env.local to submit orders.',
      },
    };
  }

  if (!services.auth.currentUser) {
    try { await signInAnonymously(services.auth); } catch (error) { return { ok: false, error: mapFirebaseError(error) }; }
  }

  if (!services.auth.currentUser) {
    return {
      ok: false,
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Customer authentication is required before placing an order.',
      },
    };
  }

  try {
    ensureAppCheckInitialized(services.app);

    const requestPayload: CreateVerifiedOrderRequest = {
      restaurantId: input.restaurantId.trim(),
      tableNumber: input.tableNumber.trim(),
      items: input.items.map((item) => ({
        menuItemId: item.menuItemId.trim(),
        quantity: item.quantity,
        ...(item.notes?.trim() ? { notes: item.notes.trim() } : {}),
      })),
      ...(input.customerNotes?.trim()
        ? { customerNotes: input.customerNotes.trim() }
        : {}),
      ...(input.idempotencyKey?.trim()
        ? { idempotencyKey: input.idempotencyKey.trim() }
        : {}),
    };

    const createVerifiedOrderFn = httpsCallable<
      CreateVerifiedOrderRequest,
      CreateVerifiedOrderResponse
    >(services.functions, 'createVerifiedOrder');

    const response = await createVerifiedOrderFn(requestPayload);
    return { ok: true, data: response.data };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}
