import { FirebaseError } from 'firebase/app';
import { signInAnonymously } from 'firebase/auth';
import { getToken } from 'firebase/app-check';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { ensureAppCheckInitialized, getFirebaseServices } from './app';
import { mapFirebaseError, type AurevoServiceError } from './errors';
import {
  assertValidFirestoreId,
  normalizeRestaurantSlug,
  tenantPaths,
} from './paths';
import { buildCustomerMenuPath, isValidTableNumberInput } from '../qr';
import type {
  CreateVerifiedOrderRequest,
  CreateVerifiedOrderResponse,
  DiningTable,
  MenuCategory,
  MenuItem,
  BeverageMenuItem,
  Order,
  OrderRequestLineItem,
  OrderStatus,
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

    const beveragesQuery = query(collection(services.db, tenantPaths.beverageMenuCollection(restaurantId)), where('isPublished', '==', true), orderBy('sortOrder', 'asc'), limit(200));
    const [categoriesSnap, itemsSnap, beveragesSnap] = await Promise.all([getDocs(categoriesQuery), getDocs(itemsQuery), getDocs(beveragesQuery)]);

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

    const beverages: MenuItem[] = beveragesSnap.docs.map(entry => { const b = { id: entry.id, ...(entry.data() as Omit<BeverageMenuItem, 'id'>) }; return { id:b.id, restaurantId, categoryId:'common-beverages', itemType:'beverage' as const, name:b.name, description:b.description||'', priceMinor:b.priceMinor, currency:b.currency, imageUrl:b.imageUrl||null, isAvailable:b.isAvailable===true && b.stockAvailable>0, isPublished:b.isPublished, categoryVisible:true, dietaryTags:[], sortOrder:b.sortOrder, createdAt:b.createdAt, updatedAt:b.updatedAt }; });
    const beverageCategory: MenuCategory = { id:'common-beverages', restaurantId, name:'Common Beverages', description:'Bottled drinks and other stocked beverages', sortOrder:9999, isVisible:true, createdAt:restaurant.createdAt, updatedAt:restaurant.updatedAt };
    return { ok: true, data: { restaurant, categories:[...categories, ...(beverages.length?[beverageCategory]:[])], items:[...items, ...beverages] } };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

/**
 * Resolves a public restaurant URL slug and attaches live Firestore listeners
 * so owner price, availability, and item updates appear immediately in the
 * customer digital menu while complying with `firestore.rules` filters.
 */
export function subscribePublishedMenuBySlug(
  rawSlug: string,
  onData: (payload: PublishedMenuPayload | null) => void,
  onError: (error: AurevoServiceError) => void
): Unsubscribe {
  const services = getFirebaseServices();
  if (!services) {
    onError({
      code: 'FIREBASE_NOT_CONFIGURED',
      message:
        'Cloud Firestore is not connected in this environment. Configure VITE_FIREBASE_* variables in .env.local to load live restaurant menus.',
    });
    return () => {};
  }

  const slug = normalizeRestaurantSlug(rawSlug);
  if (!slug || slug.length < 2 || slug.length > 80) {
    onData(null);
    return () => {};
  }

  let cancelled = false;
  let unsubRestaurant: Unsubscribe | null = null;
  let unsubCategories: Unsubscribe | null = null;
  let unsubItems: Unsubscribe | null = null;
  let unsubBeverages: Unsubscribe | null = null;

  const cleanupListeners = () => {
    unsubRestaurant?.();
    unsubCategories?.();
    unsubItems?.();
    unsubBeverages?.();
    unsubBeverages = null;
    unsubRestaurant = null;
    unsubCategories = null;
    unsubItems = null;
  };

  void (async () => {
    try {
      const slugSnap = await getDoc(doc(services.db, tenantPaths.slugDoc(slug)));
      if (cancelled) return;

      if (!slugSnap.exists()) {
        onData(null);
        return;
      }

      const slugRecord = slugSnap.data() as RestaurantSlugIndex;
      if (!slugRecord.active || !slugRecord.restaurantId) {
        onData(null);
        return;
      }

      const restaurantId = slugRecord.restaurantId;
      let latestRestaurant: RestaurantProfile | null = null;
      let latestCategories: MenuCategory[] = [];
      let latestItems: MenuItem[] = [];
      let latestBeverages: MenuItem[] = [];
      let readyBeverages = false;
      let readyRestaurant = false;
      let readyCategories = false;
      let readyItems = false;

      const emitIfReady = () => {
        if (cancelled || !readyRestaurant || !readyCategories || !readyItems || !readyBeverages) {
          return;
        }
        if (
          !latestRestaurant ||
          latestRestaurant.status !== 'active' ||
          !latestRestaurant.menuPublished
        ) {
          onData(null);
          return;
        }

        const visibleCategoryIds = new Set(
          latestCategories.map((cat) => cat.id)
        );
        const publishedItems = latestItems.filter((item) =>
          visibleCategoryIds.has(item.categoryId)
        );

        const beverageCategory: MenuCategory = { id:'common-beverages', restaurantId, name:'Common Beverages', description:'Bottled drinks and other stocked beverages', sortOrder:9999, isVisible:true, createdAt:latestRestaurant.createdAt, updatedAt:latestRestaurant.updatedAt };
        onData({ restaurant:latestRestaurant, categories:[...latestCategories, ...(latestBeverages.length?[beverageCategory]:[])], items:[...publishedItems, ...latestBeverages] });
      };

      unsubRestaurant = onSnapshot(
        doc(services.db, tenantPaths.restaurantDoc(restaurantId)),
        (snap) => {
          readyRestaurant = true;
          latestRestaurant = snap.exists()
            ? {
                id: snap.id,
                ...(snap.data() as Omit<RestaurantProfile, 'id'>),
              }
            : null;
          emitIfReady();
        },
        (error) => {
          if (!cancelled) onError(mapFirebaseError(error));
        }
      );

      const categoriesQuery = query(
        collection(services.db, tenantPaths.categoriesCollection(restaurantId)),
        where('isVisible', '==', true),
        orderBy('sortOrder', 'asc'),
        limit(100)
      );
      unsubCategories = onSnapshot(
        categoriesQuery,
        (snap) => {
          readyCategories = true;
          latestCategories = snap.docs.map((entry) => ({
            id: entry.id,
            ...(entry.data() as Omit<MenuCategory, 'id'>),
          }));
          emitIfReady();
        },
        (error) => {
          if (!cancelled) onError(mapFirebaseError(error));
        }
      );

      const itemsQuery = query(
        collection(services.db, tenantPaths.menuItemsCollection(restaurantId)),
        where('isPublished', '==', true),
        where('categoryVisible', '==', true),
        orderBy('sortOrder', 'asc'),
        limit(500)
      );
      unsubItems = onSnapshot(
        itemsQuery,
        (snap) => {
          readyItems = true;
          latestItems = snap.docs.map((entry) => ({
            id: entry.id,
            ...(entry.data() as Omit<MenuItem, 'id'>),
          }));
          emitIfReady();
        },
        (error) => {
          if (!cancelled) onError(mapFirebaseError(error));
        }
      );

      const beveragesQuery = query(collection(services.db, tenantPaths.beverageMenuCollection(restaurantId)), where('isPublished', '==', true), orderBy('sortOrder', 'asc'), limit(200));
      unsubBeverages = onSnapshot(beveragesQuery, snap => {
        readyBeverages = true;
        latestBeverages = snap.docs.map(entry => {
          const b = { id:entry.id, ...(entry.data() as Omit<BeverageMenuItem, 'id'>) };
          return { id:b.id, restaurantId, categoryId:'common-beverages', itemType:'beverage' as const, name:b.name, description:b.description||'', priceMinor:b.priceMinor, currency:b.currency, imageUrl:b.imageUrl||null, isAvailable:b.isAvailable===true && b.stockAvailable>0, isPublished:b.isPublished, categoryVisible:true, dietaryTags:[], sortOrder:b.sortOrder, createdAt:b.createdAt, updatedAt:b.updatedAt };
        });
        emitIfReady();
      }, error => { if (!cancelled) onError(mapFirebaseError(error)); });
    } catch (error) {
      if (!cancelled) {
        onError(mapFirebaseError(error));
      }
    }
  })();

  return () => {
    cancelled = true;
    cleanupListeners();
  };
}

/**
 * Submits a customer order to the Spark-compatible Cloudflare Worker.
 * Firebase Auth and App Check tokens are verified server-side; prices are
 * re-read from Firestore by the Worker. No direct client order write occurs.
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
        message: 'Firebase services are not connected in this environment.',
      },
    };
  }

  const apiUrl = (
    import.meta.env as ImportMetaEnv & { VITE_AUREVO_ORDER_API_URL?: string }
  ).VITE_AUREVO_ORDER_API_URL?.trim();

  if (!apiUrl) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message: 'Secure order service is not configured yet. Please try again later.',
      },
    };
  }

  try {
    ensureAppCheckInitialized(services.app);

    if (!services.auth.currentUser) {
      try {
        await signInAnonymously(services.auth);
      } catch (authError) {
        if (
          authError instanceof FirebaseError &&
          (authError.code === 'auth/admin-restricted-operation' ||
            authError.code === 'auth/operation-not-allowed')
        ) {
          return {
            ok: false,
            error: {
              code: 'FAILED_PRECONDITION',
              message:
                'Guest order placement requires Anonymous Authentication to be enabled in Firebase Authentication Console.',
            },
          };
        }
        return { ok: false, error: mapFirebaseError(authError) };
      }
    }

    if (!services.appCheck) {
      return {
        ok: false,
        error: {
          code: 'UNAUTHENTICATED',
          message: 'App Check is not configured. Please contact the restaurant.',
        },
      };
    }

    const currentUser = services.auth.currentUser;
    if (!currentUser) {
      return {
        ok: false,
        error: { code: 'UNAUTHENTICATED', message: 'Customer authentication is required.' },
      };
    }

    const [idToken, appCheckToken] = await Promise.all([
      currentUser.getIdToken(),
      getToken(services.appCheck),
    ]);

    const requestPayload: CreateVerifiedOrderRequest = {
      restaurantId: input.restaurantId.trim(),
      tableNumber: input.tableNumber.trim(),
      items: input.items.map((item) => ({
        menuItemId: item.menuItemId.trim(),
        itemType: item.itemType ?? 'menu',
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

    const response = await fetch(`${apiUrl.replace(/\/+$/, '')}/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'X-Firebase-AppCheck': appCheckToken.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestPayload),
    });

    const responseText = await response.text();
    let payload: {
      ok?: boolean;
      data?: CreateVerifiedOrderResponse;
      orderId?: string;
      restaurantId?: string;
      subtotalMinor?: number;
      taxMinor?: number;
      totalMinor?: number;
      currency?: string;
      status?: 'pending';
      pricingVerified?: true;
      deduplicated?: boolean;
      error?: { code?: string; message?: string };
    };

    try {
      payload = JSON.parse(responseText) as typeof payload;
    } catch {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN_ERROR',
          message: response.ok
            ? 'The order service returned an unreadable response. Please check your order status before retrying.'
            : 'Unable to place the order securely. Please try again.',
        },
      };
    }

    // The Worker returns the successful order object directly (HTTP 200),
    // while errors use { ok: false, error }. Accept the older wrapped
    // success shape as well for backward compatibility.
    const orderData = payload.data ?? (
      payload.orderId &&
      payload.restaurantId &&
      payload.status === 'pending' &&
      payload.pricingVerified === true
        ? {
            orderId: payload.orderId,
            restaurantId: payload.restaurantId,
            subtotalMinor: payload.subtotalMinor ?? 0,
            taxMinor: payload.taxMinor ?? 0,
            totalMinor: payload.totalMinor ?? 0,
            currency: payload.currency ?? 'INR',
            status: 'pending' as const,
            pricingVerified: true as const,
            deduplicated: payload.deduplicated ?? false,
          }
        : undefined
    );

    if (!response.ok || (payload.ok === false) || !orderData) {
      const code = (payload.error?.code || '').toUpperCase().replace(/-/g, '_');
      const mappedCode: AurevoServiceError['code'] =
        code === 'UNAUTHENTICATED' ? 'UNAUTHENTICATED' :
        code === 'INVALID_ARGUMENT' ? 'INVALID_ARGUMENT' :
        code === 'NOT_FOUND' ? 'NOT_FOUND' :
        code === 'FAILED_PRECONDITION' ? 'FAILED_PRECONDITION' :
        code === 'ALREADY_EXISTS' ? 'ALREADY_EXISTS' :
        code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' :
        code === 'RESOURCE_EXHAUSTED' ? 'TOO_MANY_REQUESTS' :
        'UNKNOWN_ERROR';
      return {
        ok: false,
        error: {
          code: mappedCode,
          message: payload.error?.message || 'Unable to place the order securely. Please try again.',
        },
      };
    }

    return { ok: true, data: orderData };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

export interface TenantTablesPayload {
  restaurant: RestaurantProfile | null;
  tables: DiningTable[];
}

export interface CreateTenantTableInput {
  restaurantId: string;
  restaurantSlug: string;
  tableNumber: string;
  label?: string;
  seatCapacity?: number;
}

/**
 * Fetches an authenticated owner's isolated restaurant profile and dining tables
 * from `restaurants/{restaurantId}` and `restaurants/{restaurantId}/tables`.
 */
export async function fetchTenantRestaurantAndTables(
  restaurantId: string
): Promise<FirestoreResult<TenantTablesPayload>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Cloud Firestore is not connected in this environment. Configure VITE_FIREBASE_* variables in .env.local to manage dining tables.',
      },
    };
  }

  let cleanRestaurantId: string;
  try {
    cleanRestaurantId = assertValidFirestoreId(restaurantId, 'restaurantId');
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ARGUMENT',
        message:
          error instanceof Error ? error.message : 'Invalid restaurant identifier.',
      },
    };
  }

  try {
    const restaurantRef = doc(
      services.db,
      tenantPaths.restaurantDoc(cleanRestaurantId)
    );
    const tablesQuery = query(
      collection(services.db, tenantPaths.tablesCollection(cleanRestaurantId)),
      orderBy('tableNumber', 'asc'),
      limit(200)
    );

    const [restaurantSnap, tablesSnap] = await Promise.all([
      getDoc(restaurantRef),
      getDocs(tablesQuery),
    ]);

    const restaurant: RestaurantProfile | null = restaurantSnap.exists()
      ? {
          id: restaurantSnap.id,
          ...(restaurantSnap.data() as Omit<RestaurantProfile, 'id'>),
        }
      : null;

    const tables: DiningTable[] = tablesSnap.docs.map((entry) => ({
      id: entry.id,
      ...(entry.data() as Omit<DiningTable, 'id'>),
    }));

    return {
      ok: true,
      data: { restaurant, tables },
    };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

/**
 * Creates a dining table document strictly conforming to `isValidTableData` in
 * `firestore.rules` while preserving AUREVO's `/menu/{slug}?table={tableNumber}` QR path.
 */
export async function createTenantTable(
  input: CreateTenantTableInput
): Promise<FirestoreResult<DiningTable>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Cloud Firestore is not connected in this environment. Configure VITE_FIREBASE_* variables in .env.local to add dining tables.',
      },
    };
  }

  let cleanRestaurantId: string;
  try {
    cleanRestaurantId = assertValidFirestoreId(input.restaurantId, 'restaurantId');
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ARGUMENT',
        message:
          error instanceof Error ? error.message : 'Invalid restaurant identifier.',
      },
    };
  }

  const trimmedNumber = input.tableNumber.trim();
  if (!isValidTableNumberInput(trimmedNumber)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ARGUMENT',
        message:
          'Table number must be 1–24 alphanumeric, hyphen, or underscore characters.',
      },
    };
  }

  const seatCapacity =
    typeof input.seatCapacity === 'number' && Number.isInteger(input.seatCapacity)
      ? input.seatCapacity
      : 4;
  if (seatCapacity < 1 || seatCapacity > 100) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'Seat capacity must be an integer between 1 and 100.',
      },
    };
  }

  const qrPath = buildCustomerMenuPath(
    input.restaurantSlug || cleanRestaurantId,
    trimmedNumber
  );
  if (!qrPath || qrPath.length > 200) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'Unable to construct a valid customer menu QR path for this table.',
      },
    };
  }

  const trimmedLabel = (input.label?.trim() || `Table ${trimmedNumber}`).slice(
    0,
    60
  );

  try {
    const tableRef = doc(
      collection(services.db, tenantPaths.tablesCollection(cleanRestaurantId))
    );
    const payload: DiningTable = {
      id: tableRef.id,
      restaurantId: cleanRestaurantId,
      tableNumber: trimmedNumber,
      label: trimmedLabel,
      seatCapacity,
      active: true,
      qrPath,
    };

    await setDoc(tableRef, payload);
    return { ok: true, data: payload };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

export const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<
  OrderStatus,
  readonly OrderStatus[]
> = {
  pending: ['confirmed', 'preparing', 'cancelled'],
  confirmed: ['preparing', 'ready', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: [],
  cancelled: [],
};

/**
 * Streams genuine incoming verified orders for an authenticated restaurant owner.
 */
export function subscribeTenantOrders(
  restaurantId: string,
  onOrders: (orders: Order[]) => void,
  onError: (error: AurevoServiceError) => void
): Unsubscribe {
  const services = getFirebaseServices();
  if (!services) {
    onError({
      code: 'FIREBASE_NOT_CONFIGURED',
      message:
        'Cloud Firestore is not connected in this environment. Configure VITE_FIREBASE_* variables to view orders.',
    });
    return () => {};
  }

  let cleanRestaurantId: string;
  try {
    cleanRestaurantId = assertValidFirestoreId(restaurantId, 'restaurantId');
  } catch (error) {
    onError({
      code: 'INVALID_ARGUMENT',
      message:
        error instanceof Error ? error.message : 'Invalid restaurant identifier.',
    });
    return () => {};
  }

  const ordersQuery = query(
    collection(services.db, tenantPaths.ordersCollection(cleanRestaurantId)),
    orderBy('createdAt', 'desc'),
    limit(100)
  );

  return onSnapshot(
    ordersQuery,
    (snap) => {
      const orders: Order[] = snap.docs.map((entry) => ({
        id: entry.id,
        ...(entry.data() as Omit<Order, 'id'>),
      }));
      onOrders(orders);
    },
    (error) => {
      onError(mapFirebaseError(error));
    }
  );
}

/**
 * Updates an order's operational status in Firestore (`status` + `updatedAt`)
 * strictly matching `isValidOrderStatusTransition` in `firestore.rules`.
 */
export async function updateTenantOrderStatus(
  restaurantId: string,
  orderId: string,
  prevStatus: OrderStatus,
  nextStatus: OrderStatus
): Promise<FirestoreResult<{ orderId: string; status: OrderStatus }>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message: 'Cloud Firestore is not connected in this environment.',
      },
    };
  }

  if (!ALLOWED_ORDER_STATUS_TRANSITIONS[prevStatus].includes(nextStatus)) {
    return {
      ok: false,
      error: {
        code: 'FAILED_PRECONDITION',
        message: `Cannot transition order from "${prevStatus}" to "${nextStatus}".`,
      },
    };
  }

  try {
    const cleanRestaurantId = assertValidFirestoreId(restaurantId, 'restaurantId');
    const cleanOrderId = assertValidFirestoreId(orderId, 'orderId');
    await updateDoc(
      doc(services.db, tenantPaths.orderDoc(cleanRestaurantId, cleanOrderId)),
      {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      }
    );
    return { ok: true, data: { orderId: cleanOrderId, status: nextStatus } };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}
