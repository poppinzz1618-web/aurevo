import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { getFirebaseServices } from './app';
import { mapFirebaseError, type AurevoServiceError } from './errors';
import { normalizeRestaurantSlug, tenantPaths } from './paths';
import type {
  CreateOrderPayload,
  MenuCategory,
  MenuItem,
  OrderLineItem,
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
  items: OrderLineItem[];
  subtotalMinor: number;
  taxMinor: number;
  currency: string;
  customerNotes?: string;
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
 * Submits a validated pending customer order using server timestamps (`serverTimestamp()`)
 * and `pricingVerified: false` so server-side verification can confirm catalog totals.
 */
export async function submitCustomerOrder(
  input: SubmitCustomerOrderInput
): Promise<FirestoreResult<{ orderId: string }>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Cloud Firestore is not connected in this environment. Configure VITE_FIREBASE_* variables in .env.local to submit orders.',
      },
    };
  }

  try {
    const ordersRef = collection(
      services.db,
      tenantPaths.ordersCollection(input.restaurantId)
    );
    const orderDocRef = doc(ordersRef);
    const currentUid = services.auth.currentUser?.uid;

    const payload: CreateOrderPayload = {
      id: orderDocRef.id,
      restaurantId: input.restaurantId,
      tableNumber: input.tableNumber.trim(),
      status: 'pending',
      items: input.items,
      subtotalMinor: input.subtotalMinor,
      taxMinor: input.taxMinor,
      totalMinor: input.subtotalMinor + input.taxMinor,
      currency: input.currency,
      pricingVerified: false,
      ...(input.customerNotes?.trim()
        ? { customerNotes: input.customerNotes.trim() }
        : {}),
      ...(currentUid ? { customerUid: currentUid } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(orderDocRef, payload);
    return { ok: true, data: { orderId: orderDocRef.id } };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}
