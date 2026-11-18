import { createHash } from 'node:crypto';

export type VerifiedOrderErrorCode =
  | 'unauthenticated'
  | 'invalid-argument'
  | 'not-found'
  | 'failed-precondition'
  | 'permission-denied'
  | 'already-exists'
  | 'resource-exhausted';

export class VerifiedOrderServiceError extends Error {
  readonly code: VerifiedOrderErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    code: VerifiedOrderErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'VerifiedOrderServiceError';
    this.code = code;
    this.details = details;
  }
}

export interface AppCheckContext {
  appId?: string | null;
  exp?: number | null;
}

export interface VerifiedOrderCallerContext {
  uid: string | null | undefined;
  appCheck: AppCheckContext | null | undefined;
}

export interface CreateVerifiedOrderLineItemInput {
  menuItemId: string;
  quantity: number;
  notes?: string;
}

export interface CreateVerifiedOrderInput {
  restaurantId: string;
  tableNumber: string;
  items: CreateVerifiedOrderLineItemInput[];
  customerNotes?: string;
  idempotencyKey?: string;
}

export interface VerifiedOrderLineItem {
  menuItemId: string;
  name: string;
  unitPriceMinor: number;
  quantity: number;
  notes?: string;
}

export interface CreateVerifiedOrderResult {
  orderId: string;
  restaurantId: string;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  status: 'pending';
  pricingVerified: true;
  deduplicated: boolean;
}

export interface WritePreconditionLike {
  readonly lastUpdateTime?: unknown;
  readonly exists?: boolean;
}

export interface DocumentSnapshotLike {
  readonly id: string;
  readonly exists: boolean;
  readonly updateTime?: unknown;
  data(): Record<string, unknown> | undefined;
}

export interface DocumentReferenceLike {
  readonly id: string;
  readonly path: string;
}

export interface CollectionReferenceLike {
  doc(documentPath?: string): DocumentReferenceLike;
}

export interface TransactionLike {
  get(ref: DocumentReferenceLike): Promise<DocumentSnapshotLike>;
  create(ref: DocumentReferenceLike, data: Record<string, unknown>): unknown;
  set(ref: DocumentReferenceLike, data: Record<string, unknown>): unknown;
  update(
    ref: DocumentReferenceLike,
    data: Record<string, unknown>,
    precondition?: WritePreconditionLike
  ): unknown;
}

export interface ReadWriteTransactionOptionsLike {
  readOnly?: false;
  maxAttempts?: number;
}

export interface FirestoreLike {
  doc(documentPath: string): DocumentReferenceLike;
  collection(collectionPath: string): CollectionReferenceLike;
  runTransaction<T>(
    updateFunction: (tx: TransactionLike) => Promise<T>,
    transactionOptions?: ReadWriteTransactionOptionsLike
  ): Promise<T>;
}

export interface ExecuteCreateVerifiedOrderOptions {
  getNowMs?: () => number;
  maxTransactionAttempts?: number;
  maxContentionRetries?: number;
  waitMs?: (ms: number) => Promise<void>;
}

export const ORDER_RATE_LIMIT_MAX_ORDERS = 5;
export const ORDER_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const TABLE_NUMBER_REGEX = /^[a-zA-Z0-9_-]{1,24}$/;
const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;
const CURRENCY_REGEX = /^[A-Z]{3}$/;

const MAX_CART_LINES = 20;
const MAX_LINE_QUANTITY = 99;
const MAX_TOTAL_CART_UNITS = 200;
const MAX_PRICE_MINOR = 100_000_000;
const MAX_ITEM_NOTES_LENGTH = 200;
const MAX_CUSTOMER_NOTES_LENGTH = 400;

interface NormalizedLineItemRequest {
  menuItemId: string;
  quantity: number;
  notes?: string;
}

interface NormalizedOrderRequest {
  restaurantId: string;
  tableNumber: string;
  items: NormalizedLineItemRequest[];
  customerNotes?: string;
  idempotencyKey?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function computeOrderRateLimitDocId(uid: string): string {
  return sha256Hex(`uid:${uid}`);
}

function formatRetryWait(retryAfterSeconds: number): string {
  if (retryAfterSeconds < 60) {
    return `${retryAfterSeconds} second${retryAfterSeconds === 1 ? '' : 's'}`;
  }
  const minutes = Math.ceil(retryAfterSeconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

const DEFAULT_MAX_TRANSACTION_ATTEMPTS = 15;
const DEFAULT_MAX_CONTENTION_RETRIES = 12;

function isFirestoreTransactionContentionError(error: unknown): boolean {
  if (error instanceof VerifiedOrderServiceError) {
    return false;
  }
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const code = (error as { code?: unknown }).code;
  if (
    code === 6 || // gRPC ALREADY_EXISTS (e.g. tx.create lost race)
    code === 9 || // gRPC FAILED_PRECONDITION (e.g. lastUpdateTime precondition mismatch)
    code === 10 || // gRPC ABORTED (concurrent transaction lock contention)
    code === 409 // HTTP 409 Conflict
  ) {
    return true;
  }

  if (typeof code === 'string') {
    const normalized = code.trim().toUpperCase();
    if (
      normalized === '6' ||
      normalized === '9' ||
      normalized === '10' ||
      normalized === '409' ||
      normalized === 'ALREADY_EXISTS' ||
      normalized === 'FAILED_PRECONDITION' ||
      normalized === 'ABORTED'
    ) {
      return true;
    }
  }

  return false;
}

function defaultWaitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeContentionBackoffMs(retryIndex: number): number {
  const baseMs = Math.min(120, Math.round(15 * Math.pow(1.35, retryIndex)));
  const jitterMs = Math.floor(Math.random() * 25);
  return baseMs + jitterMs;
}

function assertValidCallerContext(
  caller: VerifiedOrderCallerContext,
  nowMs: number
): string {
  const appId = caller.appCheck?.appId;
  if (typeof appId !== 'string' || appId.trim().length === 0) {
    throw new VerifiedOrderServiceError(
      'unauthenticated',
      'Valid Firebase App Check attestation is required to submit an order.'
    );
  }

  const appCheckExp = caller.appCheck?.exp;
  if (typeof appCheckExp === 'number' && appCheckExp * 1000 <= nowMs) {
    throw new VerifiedOrderServiceError(
      'unauthenticated',
      'Firebase App Check token has expired. Refresh and try again.'
    );
  }

  if (typeof caller.uid !== 'string' || !SAFE_ID_REGEX.test(caller.uid.trim())) {
    throw new VerifiedOrderServiceError(
      'unauthenticated',
      'Customer authentication is required to submit an order.'
    );
  }

  return caller.uid.trim();
}

function validateAndNormalizeInput(rawData: unknown): NormalizedOrderRequest {
  if (!isPlainObject(rawData)) {
    throw new VerifiedOrderServiceError(
      'invalid-argument',
      'Order payload must be a JSON object.'
    );
  }

  const rawRestaurantId = rawData.restaurantId;
  if (typeof rawRestaurantId !== 'string') {
    throw new VerifiedOrderServiceError(
      'invalid-argument',
      'restaurantId is required.'
    );
  }
  const restaurantId = rawRestaurantId.trim();
  if (!SAFE_ID_REGEX.test(restaurantId)) {
    throw new VerifiedOrderServiceError(
      'invalid-argument',
      'Invalid restaurantId format.'
    );
  }

  const rawTableNumber = rawData.tableNumber;
  if (typeof rawTableNumber !== 'string') {
    throw new VerifiedOrderServiceError(
      'invalid-argument',
      'tableNumber is required.'
    );
  }
  const tableNumber = rawTableNumber.trim();
  if (!TABLE_NUMBER_REGEX.test(tableNumber)) {
    throw new VerifiedOrderServiceError(
      'invalid-argument',
      'Invalid tableNumber: expected 1-24 alphanumeric, underscore, or hyphen characters.'
    );
  }

  let customerNotes: string | undefined;
  if (rawData.customerNotes !== undefined && rawData.customerNotes !== null) {
    if (typeof rawData.customerNotes !== 'string') {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        'customerNotes must be a string.'
      );
    }
    const trimmedNotes = rawData.customerNotes.trim();
    if (trimmedNotes.length > MAX_CUSTOMER_NOTES_LENGTH) {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        `customerNotes exceeds maximum length of ${MAX_CUSTOMER_NOTES_LENGTH} characters.`
      );
    }
    if (trimmedNotes.length > 0) {
      customerNotes = trimmedNotes;
    }
  }

  let idempotencyKey: string | undefined;
  if (rawData.idempotencyKey !== undefined && rawData.idempotencyKey !== null) {
    if (typeof rawData.idempotencyKey !== 'string') {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        'idempotencyKey must be a string.'
      );
    }
    const trimmedKey = rawData.idempotencyKey.trim();
    if (!IDEMPOTENCY_KEY_REGEX.test(trimmedKey)) {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        'Invalid idempotencyKey: expected 8-128 alphanumeric, underscore, or hyphen characters.'
      );
    }
    idempotencyKey = trimmedKey;
  }

  if (!Array.isArray(rawData.items) || rawData.items.length === 0) {
    throw new VerifiedOrderServiceError(
      'invalid-argument',
      'Order must include at least one line item.'
    );
  }

  if (rawData.items.length > MAX_CART_LINES) {
    throw new VerifiedOrderServiceError(
      'invalid-argument',
      `Order cannot exceed ${MAX_CART_LINES} line items.`
    );
  }

  const normalizedItems: NormalizedLineItemRequest[] = [];
  let totalUnits = 0;

  for (let i = 0; i < rawData.items.length; i += 1) {
    const rawItem = rawData.items[i];
    if (!isPlainObject(rawItem)) {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        `Line item at index ${i} must be an object.`
      );
    }

    if (typeof rawItem.menuItemId !== 'string') {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        `Line item at index ${i} is missing menuItemId.`
      );
    }
    const menuItemId = rawItem.menuItemId.trim();
    if (!SAFE_ID_REGEX.test(menuItemId)) {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        `Invalid menuItemId at index ${i}.`
      );
    }

    const quantity = rawItem.quantity;
    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_LINE_QUANTITY
    ) {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        `Invalid quantity at index ${i}: expected integer between 1 and ${MAX_LINE_QUANTITY}.`
      );
    }

    totalUnits += quantity;
    if (totalUnits > MAX_TOTAL_CART_UNITS) {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        `Total cart item quantity cannot exceed ${MAX_TOTAL_CART_UNITS} units.`
      );
    }

    let notes: string | undefined;
    if (rawItem.notes !== undefined && rawItem.notes !== null) {
      if (typeof rawItem.notes !== 'string') {
        throw new VerifiedOrderServiceError(
          'invalid-argument',
          `Item notes at index ${i} must be a string.`
        );
      }
      const trimmedItemNotes = rawItem.notes.trim();
      if (trimmedItemNotes.length > MAX_ITEM_NOTES_LENGTH) {
        throw new VerifiedOrderServiceError(
          'invalid-argument',
          `Item notes at index ${i} exceed ${MAX_ITEM_NOTES_LENGTH} characters.`
        );
      }
      if (trimmedItemNotes.length > 0) {
        notes = trimmedItemNotes;
      }
    }

    // Security: intentionally ignore any client-supplied price, subtotal, tax, discount, or total fields.
    normalizedItems.push({
      menuItemId,
      quantity,
      ...(notes !== undefined ? { notes } : {}),
    });
  }

  return {
    restaurantId,
    tableNumber,
    items: normalizedItems,
    ...(customerNotes !== undefined ? { customerNotes } : {}),
    ...(idempotencyKey !== undefined ? { idempotencyKey } : {}),
  };
}

/**
 * Authoritative server-side order verification, App Check validation,
 * idempotency deduplication, and rolling-window rate limiting inside an
 * atomic Firestore transaction.
 */
export async function executeCreateVerifiedOrder(
  db: FirestoreLike,
  caller: VerifiedOrderCallerContext,
  rawData: unknown,
  createServerTimestamp: () => unknown,
  options?: ExecuteCreateVerifiedOrderOptions
): Promise<CreateVerifiedOrderResult> {
  const getNowMs = options?.getNowMs ?? (() => Date.now());
  const authenticatedUid = assertValidCallerContext(caller, getNowMs());
  const request = validateAndNormalizeInput(rawData);

  const restaurantRef = db.doc(`restaurants/${request.restaurantId}`);
  const uidHash = computeOrderRateLimitDocId(authenticatedUid);
  const rateLimitRef = db.doc(`orderRateLimits/${uidHash}`);

  const uniqueMenuItemIds = Array.from(
    new Set(request.items.map((item) => item.menuItemId))
  );
  const requestHash = sha256Hex(
    JSON.stringify({
      restaurantId: request.restaurantId,
      tableNumber: request.tableNumber,
      items: request.items,
      customerNotes: request.customerNotes ?? null,
    })
  );

  const idemDocId = request.idempotencyKey
    ? sha256Hex(`${authenticatedUid}:${request.restaurantId}:${request.idempotencyKey}`)
    : null;
  const idemRef = idemDocId
    ? db.doc(`restaurants/${request.restaurantId}/orderIdempotency/${idemDocId}`)
    : null;

  const maxTransactionAttempts =
    options?.maxTransactionAttempts ?? DEFAULT_MAX_TRANSACTION_ATTEMPTS;
  const maxContentionRetries =
    options?.maxContentionRetries ?? DEFAULT_MAX_CONTENTION_RETRIES;
  const waitMs = options?.waitMs ?? defaultWaitMs;

  const runAttempt = (): Promise<CreateVerifiedOrderResult> =>
    db.runTransaction(
      async (tx) => {
        const attemptNowMs = getNowMs();
        let idemSnapExisted = false;
        let idemSnapUpdateTime: unknown;

        // 1. Atomic idempotency check (duplicate retries do NOT consume extra rate-limit allowance)
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            idemSnapExisted = true;
            idemSnapUpdateTime = idemSnap.updateTime;
            const idemData = (idemSnap.data() ?? {}) as {
              orderId?: unknown;
              customerUid?: unknown;
              requestHash?: unknown;
            };

            if (
              idemData.customerUid !== authenticatedUid ||
              idemData.requestHash !== requestHash ||
              typeof idemData.orderId !== 'string'
            ) {
              throw new VerifiedOrderServiceError(
                'already-exists',
                'This idempotency key has already been used for a different order request.'
              );
            }

            const existingOrderSnap = await tx.get(
              db.doc(`restaurants/${request.restaurantId}/orders/${idemData.orderId}`)
            );
            if (existingOrderSnap.exists) {
              const existingOrder = existingOrderSnap.data() as {
                subtotalMinor: number;
                taxMinor: number;
                totalMinor: number;
                currency: string;
              };
              return {
                orderId: existingOrderSnap.id,
                restaurantId: request.restaurantId,
                subtotalMinor: existingOrder.subtotalMinor,
                taxMinor: existingOrder.taxMinor,
                totalMinor: existingOrder.totalMinor,
                currency: existingOrder.currency,
                status: 'pending',
                pricingVerified: true,
                deduplicated: true,
              };
            }
          }
        }

    // 2. Read parent restaurant and per-UID rate-limit record together before any writes
    const [restaurantSnap, rateLimitSnap] = await Promise.all([
      tx.get(restaurantRef),
      tx.get(rateLimitRef),
    ]);

    if (!restaurantSnap.exists) {
      throw new VerifiedOrderServiceError(
        'not-found',
        'Requested restaurant was not found.'
      );
    }

    const restaurantData = (restaurantSnap.data() ?? {}) as {
      status?: unknown;
      menuPublished?: unknown;
      currency?: unknown;
    };

    if (restaurantData.status !== 'active') {
      throw new VerifiedOrderServiceError(
        'failed-precondition',
        'Orders cannot be placed because this restaurant is not currently active.'
      );
    }

    if (restaurantData.menuPublished !== true) {
      throw new VerifiedOrderServiceError(
        'failed-precondition',
        'Orders cannot be placed because this restaurant menu is not published.'
      );
    }

    if (
      typeof restaurantData.currency !== 'string' ||
      !CURRENCY_REGEX.test(restaurantData.currency)
    ) {
      throw new VerifiedOrderServiceError(
        'failed-precondition',
        'Restaurant currency configuration is invalid.'
      );
    }
    const restaurantCurrency = restaurantData.currency;

    // 3. Fetch every requested menu item directly from this restaurant's subtree
    const menuItemSnaps = await Promise.all(
      uniqueMenuItemIds.map((itemId) =>
        tx.get(db.doc(`restaurants/${request.restaurantId}/menuItems/${itemId}`))
      )
    );

    const itemById = new Map<
      string,
      {
        name: string;
        priceMinor: number;
        categoryId: string;
        currency: string;
      }
    >();
    const uniqueCategoryIds = new Set<string>();

    for (let i = 0; i < uniqueMenuItemIds.length; i += 1) {
      const expectedItemId = uniqueMenuItemIds[i];
      const itemSnap = menuItemSnaps[i];

      if (!itemSnap.exists) {
        throw new VerifiedOrderServiceError(
          'not-found',
          `Menu item "${expectedItemId}" was not found for this restaurant.`
        );
      }

      const itemData = (itemSnap.data() ?? {}) as {
        restaurantId?: unknown;
        categoryId?: unknown;
        name?: unknown;
        priceMinor?: unknown;
        currency?: unknown;
        isPublished?: unknown;
        isAvailable?: unknown;
        categoryVisible?: unknown;
      };

      if (itemData.restaurantId !== request.restaurantId) {
        throw new VerifiedOrderServiceError(
          'permission-denied',
          `Menu item "${expectedItemId}" does not belong to restaurant "${request.restaurantId}".`
        );
      }

      if (itemData.isPublished !== true) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Menu item "${expectedItemId}" is not published.`
        );
      }

      if (itemData.isAvailable !== true) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Menu item "${expectedItemId}" is currently unavailable.`
        );
      }

      if (itemData.categoryVisible !== true) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Menu item "${expectedItemId}" belongs to a hidden category.`
        );
      }

      if (
        typeof itemData.categoryId !== 'string' ||
        !SAFE_ID_REGEX.test(itemData.categoryId)
      ) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Menu item "${expectedItemId}" has an invalid category reference.`
        );
      }

      if (typeof itemData.name !== 'string' || itemData.name.trim().length === 0) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Menu item "${expectedItemId}" has an invalid name.`
        );
      }

      if (
        typeof itemData.priceMinor !== 'number' ||
        !Number.isInteger(itemData.priceMinor) ||
        itemData.priceMinor < 0 ||
        itemData.priceMinor > MAX_PRICE_MINOR
      ) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Menu item "${expectedItemId}" has an invalid price.`
        );
      }

      if (itemData.currency !== restaurantCurrency) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Menu item "${expectedItemId}" currency does not match restaurant currency.`
        );
      }

      uniqueCategoryIds.add(itemData.categoryId);
      itemById.set(expectedItemId, {
        name: itemData.name.trim(),
        priceMinor: itemData.priceMinor,
        categoryId: itemData.categoryId,
        currency: itemData.currency,
      });
    }

    // 4. Verify live parent categories are also visible and owned by this restaurant
    const categoryIds = Array.from(uniqueCategoryIds);
    const categorySnaps = await Promise.all(
      categoryIds.map((catId) =>
        tx.get(db.doc(`restaurants/${request.restaurantId}/categories/${catId}`))
      )
    );

    for (let i = 0; i < categoryIds.length; i += 1) {
      const catId = categoryIds[i];
      const catSnap = categorySnaps[i];
      if (!catSnap.exists) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Parent category "${catId}" does not exist.`
        );
      }
      const catData = (catSnap.data() ?? {}) as {
        restaurantId?: unknown;
        isVisible?: unknown;
      };
      if (catData.restaurantId !== request.restaurantId || catData.isVisible !== true) {
        throw new VerifiedOrderServiceError(
          'failed-precondition',
          `Parent category "${catId}" is hidden or belongs to another restaurant.`
        );
      }
    }

    // 5. Enforce atomic rolling 10-minute rate limit (5 new orders per authenticated UID)
    const rawStoredTimestamps = rateLimitSnap.exists
      ? (rateLimitSnap.data()?.recentOrderTimestampsMs as unknown)
      : [];
    const windowStartMs = attemptNowMs - ORDER_RATE_LIMIT_WINDOW_MS;
    const activeTimestamps = Array.isArray(rawStoredTimestamps)
      ? rawStoredTimestamps
          .filter(
            (ts): ts is number =>
              typeof ts === 'number' &&
              Number.isFinite(ts) &&
              ts > windowStartMs
          )
          .sort((a, b) => a - b)
      : [];

    if (activeTimestamps.length >= ORDER_RATE_LIMIT_MAX_ORDERS) {
      const oldestBlockingTs =
        activeTimestamps[activeTimestamps.length - ORDER_RATE_LIMIT_MAX_ORDERS];
      const retryAfterMs = Math.max(
        1000,
        oldestBlockingTs + ORDER_RATE_LIMIT_WINDOW_MS - attemptNowMs
      );
      const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
      throw new VerifiedOrderServiceError(
        'resource-exhausted',
        `Order rate limit exceeded (maximum ${ORDER_RATE_LIMIT_MAX_ORDERS} orders per 10 minutes). Please retry in ${formatRetryWait(retryAfterSeconds)}.`,
        { retryAfterSeconds }
      );
    }

    // 6. Compute authoritative line items and totals on the server
    let subtotalMinor = 0;
    const verifiedItems: VerifiedOrderLineItem[] = request.items.map((reqItem) => {
      const catalogItem = itemById.get(reqItem.menuItemId)!;
      const lineTotal = catalogItem.priceMinor * reqItem.quantity;
      subtotalMinor += lineTotal;

      return {
        menuItemId: reqItem.menuItemId,
        name: catalogItem.name,
        unitPriceMinor: catalogItem.priceMinor,
        quantity: reqItem.quantity,
        ...(reqItem.notes !== undefined ? { notes: reqItem.notes } : {}),
      };
    });

    if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor < 0 || subtotalMinor > MAX_PRICE_MINOR) {
      throw new VerifiedOrderServiceError(
        'invalid-argument',
        'Calculated order subtotal exceeds allowed limits.'
      );
    }

    const taxMinor = 0;
    const totalMinor = subtotalMinor + taxMinor;

    // 7. Generate server order ID and timestamps, then write order, rate limit, and idempotency lock atomically
    const orderRef = db.collection(`restaurants/${request.restaurantId}/orders`).doc();
    const now = createServerTimestamp();

    const orderDocument: Record<string, unknown> = {
      id: orderRef.id,
      restaurantId: request.restaurantId,
      tableNumber: request.tableNumber,
      status: 'pending',
      items: verifiedItems,
      subtotalMinor,
      taxMinor,
      totalMinor,
      currency: restaurantCurrency,
      pricingVerified: true,
      customerUid: authenticatedUid,
      ...(request.customerNotes !== undefined
        ? { customerNotes: request.customerNotes }
        : {}),
      ...(request.idempotencyKey !== undefined
        ? { idempotencyKey: request.idempotencyKey }
        : {}),
      createdAt: now,
      updatedAt: now,
    };

    const rateLimitPayload: Record<string, unknown> = {
      uidHash,
      windowMs: ORDER_RATE_LIMIT_WINDOW_MS,
      maxOrders: ORDER_RATE_LIMIT_MAX_ORDERS,
      recentOrderTimestampsMs: [...activeTimestamps, attemptNowMs],
      expiresAtMs: attemptNowMs + ORDER_RATE_LIMIT_WINDOW_MS,
      updatedAt: now,
    };

    tx.create(orderRef, orderDocument);
    if (rateLimitSnap.exists) {
      const rateLimitPrecondition: WritePreconditionLike =
        rateLimitSnap.updateTime !== undefined
          ? { lastUpdateTime: rateLimitSnap.updateTime }
          : { exists: true };
      tx.update(rateLimitRef, rateLimitPayload, rateLimitPrecondition);
    } else {
      tx.create(rateLimitRef, rateLimitPayload);
    }

    if (idemRef) {
      const idemPayload: Record<string, unknown> = {
        orderId: orderRef.id,
        restaurantId: request.restaurantId,
        customerUid: authenticatedUid,
        requestHash,
        createdAt: now,
      };
      if (idemSnapExisted) {
        const idemPrecondition: WritePreconditionLike =
          idemSnapUpdateTime !== undefined
            ? { lastUpdateTime: idemSnapUpdateTime }
            : { exists: true };
        tx.update(idemRef, idemPayload, idemPrecondition);
      } else {
        tx.create(idemRef, idemPayload);
      }
    }

    return {
      orderId: orderRef.id,
      restaurantId: request.restaurantId,
      subtotalMinor,
      taxMinor,
      totalMinor,
      currency: restaurantCurrency,
      status: 'pending',
      pricingVerified: true,
      deduplicated: false,
    };
      },
      { maxAttempts: maxTransactionAttempts }
    );

  let lastContentionError: unknown;
  for (let retry = 0; retry <= maxContentionRetries; retry += 1) {
    try {
      return await runAttempt();
    } catch (error) {
      if (!isFirestoreTransactionContentionError(error) || retry === maxContentionRetries) {
        throw error;
      }
      lastContentionError = error;
      await waitMs(computeContentionBackoffMs(retry));
    }
  }
  throw lastContentionError;
}
