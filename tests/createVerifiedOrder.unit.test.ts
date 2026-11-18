import { describe, expect, it, beforeEach } from 'vitest';
import {
  computeOrderRateLimitDocId,
  executeCreateVerifiedOrder,
  ORDER_RATE_LIMIT_MAX_ORDERS,
  ORDER_RATE_LIMIT_WINDOW_MS,
  VerifiedOrderServiceError,
  type DocumentReferenceLike,
  type DocumentSnapshotLike,
  type FirestoreLike,
  type TransactionLike,
  type VerifiedOrderCallerContext,
} from '../functions/src/createVerifiedOrder';

class InMemoryFirestore implements FirestoreLike {
  private readonly store = new Map<string, Record<string, unknown>>();
  private readonly versions = new Map<string, number>();
  private idCounter = 0;

  seed(path: string, data: Record<string, unknown>): void {
    this.store.set(path, structuredClone(data));
    this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
  }

  read(path: string): Record<string, unknown> | undefined {
    const val = this.store.get(path);
    return val ? structuredClone(val) : undefined;
  }

  countByPrefix(prefix: string): number {
    let count = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) count += 1;
    }
    return count;
  }

  doc(documentPath: string): DocumentReferenceLike {
    const parts = documentPath.split('/');
    return {
      id: parts[parts.length - 1],
      path: documentPath,
    };
  }

  collection(collectionPath: string) {
    return {
      doc: (documentPath?: string): DocumentReferenceLike => {
        const id = documentPath ?? `srv_order_${++this.idCounter}`;
        return {
          id,
          path: `${collectionPath}/${id}`,
        };
      },
    };
  }

  async runTransaction<T>(
    updateFunction: (tx: TransactionLike) => Promise<T>
  ): Promise<T> {
    const maxAttempts = 25;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const readVersions = new Map<string, number>();
      const pendingWrites = new Map<string, Record<string, unknown>>();

      const tx: TransactionLike = {
        get: async (ref: DocumentReferenceLike): Promise<DocumentSnapshotLike> => {
          // Force async yield so concurrent Promise.all transactions interleave realistically
          await Promise.resolve();
          if (!readVersions.has(ref.path)) {
            readVersions.set(ref.path, this.versions.get(ref.path) ?? 0);
          }
          const staged = pendingWrites.get(ref.path);
          const existing = staged ?? this.store.get(ref.path);
          return {
            id: ref.id,
            exists: existing !== undefined,
            data: () => (existing ? structuredClone(existing) : undefined),
          };
        },
        set: (ref: DocumentReferenceLike, data: Record<string, unknown>) => {
          pendingWrites.set(ref.path, structuredClone(data));
        },
      };

      const result = await updateFunction(tx);

      // Optimistic concurrency check: abort and retry if any read document changed
      let conflict = false;
      for (const [path, seenVersion] of readVersions.entries()) {
        if ((this.versions.get(path) ?? 0) !== seenVersion) {
          conflict = true;
          break;
        }
      }
      if (conflict) {
        continue;
      }

      for (const [path, data] of pendingWrites.entries()) {
        this.store.set(path, data);
        this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
      }
      return result;
    }

    throw new Error('Transaction aborted due to persistent contention.');
  }
}

const SERVER_TS = { _type: 'serverTimestamp' };

function validCaller(uid = 'cust_123'): VerifiedOrderCallerContext {
  return {
    uid,
    appCheck: {
      appId: '1:1234567890:web:aurevo',
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
  };
}

describe('createVerifiedOrder server verification, App Check, and rate limiting', () => {
  let db: InMemoryFirestore;

  beforeEach(() => {
    db = new InMemoryFirestore();

    db.seed('restaurants/rest_a', {
      id: 'rest_a',
      slug: 'harbor-kitchen',
      name: 'Harbor Kitchen',
      status: 'active',
      menuPublished: true,
      currency: 'USD',
    });

    db.seed('restaurants/rest_suspended', {
      id: 'rest_suspended',
      slug: 'bistro-north',
      name: 'Bistro North',
      status: 'suspended',
      menuPublished: false,
      currency: 'USD',
    });

    db.seed('restaurants/rest_a/categories/cat_visible', {
      id: 'cat_visible',
      restaurantId: 'rest_a',
      name: 'Mains',
      isVisible: true,
    });

    db.seed('restaurants/rest_a/categories/cat_hidden', {
      id: 'cat_hidden',
      restaurantId: 'rest_a',
      name: 'Hidden Drafts',
      isVisible: false,
    });

    db.seed('restaurants/rest_a/menuItems/item_scallops', {
      id: 'item_scallops',
      restaurantId: 'rest_a',
      categoryId: 'cat_visible',
      name: 'Seared Scallops',
      priceMinor: 2400,
      currency: 'USD',
      isPublished: true,
      isAvailable: true,
      categoryVisible: true,
    });

    db.seed('restaurants/rest_a/menuItems/item_risotto', {
      id: 'item_risotto',
      restaurantId: 'rest_a',
      categoryId: 'cat_visible',
      name: 'Wild Mushroom Risotto',
      priceMinor: 1950,
      currency: 'USD',
      isPublished: true,
      isAvailable: true,
      categoryVisible: true,
    });

    db.seed('restaurants/rest_a/menuItems/item_unpublished', {
      id: 'item_unpublished',
      restaurantId: 'rest_a',
      categoryId: 'cat_visible',
      name: 'Draft Dish',
      priceMinor: 1500,
      currency: 'USD',
      isPublished: false,
      isAvailable: true,
      categoryVisible: true,
    });

    db.seed('restaurants/rest_a/menuItems/item_unavailable', {
      id: 'item_unavailable',
      restaurantId: 'rest_a',
      categoryId: 'cat_visible',
      name: 'Sold Out Dish',
      priceMinor: 1800,
      currency: 'USD',
      isPublished: true,
      isAvailable: false,
      categoryVisible: true,
    });

    db.seed('restaurants/rest_a/menuItems/item_hidden_cat', {
      id: 'item_hidden_cat',
      restaurantId: 'rest_a',
      categoryId: 'cat_hidden',
      name: 'Secret Dish',
      priceMinor: 2200,
      currency: 'USD',
      isPublished: true,
      isAvailable: true,
      categoryVisible: false,
    });

    db.seed('restaurants/rest_other/menuItems/item_foreign', {
      id: 'item_foreign',
      restaurantId: 'rest_other',
      categoryId: 'cat_other',
      name: 'Foreign Dish',
      priceMinor: 1000,
      currency: 'USD',
      isPublished: true,
      isAvailable: true,
      categoryVisible: true,
    });
  });

  it('creates a verified order with server-generated ID, timestamps, authoritative prices, and pricingVerified=true', async () => {
    const result = await executeCreateVerifiedOrder(
      db,
      validCaller('cust_123'),
      {
        restaurantId: 'rest_a',
        tableNumber: '08',
        items: [
          { menuItemId: 'item_scallops', quantity: 2, notes: 'No dairy' },
          { menuItemId: 'item_risotto', quantity: 1 },
        ],
        customerNotes: 'Allergy check please',
      },
      () => SERVER_TS
    );

    expect(result).toEqual({
      orderId: 'srv_order_1',
      restaurantId: 'rest_a',
      subtotalMinor: 6750,
      taxMinor: 0,
      totalMinor: 6750,
      currency: 'USD',
      status: 'pending',
      pricingVerified: true,
      deduplicated: false,
    });

    const saved = db.read(`restaurants/rest_a/orders/${result.orderId}`);
    expect(saved).toEqual({
      id: 'srv_order_1',
      restaurantId: 'rest_a',
      tableNumber: '08',
      status: 'pending',
      items: [
        {
          menuItemId: 'item_scallops',
          name: 'Seared Scallops',
          unitPriceMinor: 2400,
          quantity: 2,
          notes: 'No dairy',
        },
        {
          menuItemId: 'item_risotto',
          name: 'Wild Mushroom Risotto',
          unitPriceMinor: 1950,
          quantity: 1,
        },
      ],
      subtotalMinor: 6750,
      taxMinor: 0,
      totalMinor: 6750,
      currency: 'USD',
      pricingVerified: true,
      customerUid: 'cust_123',
      customerNotes: 'Allergy check please',
      createdAt: SERVER_TS,
      updatedAt: SERVER_TS,
    });
  });

  it('rejects requests missing or carrying invalid/expired App Check context', async () => {
    const payload = {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [{ menuItemId: 'item_scallops', quantity: 1 }],
    };

    await expect(
      executeCreateVerifiedOrder(
        db,
        { uid: 'cust_123', appCheck: null },
        payload,
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'unauthenticated' });

    await expect(
      executeCreateVerifiedOrder(
        db,
        { uid: 'cust_123', appCheck: { appId: '' } },
        payload,
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'unauthenticated' });

    const fixedNowMs = 1_700_000_000_000;
    await expect(
      executeCreateVerifiedOrder(
        db,
        {
          uid: 'cust_123',
          appCheck: {
            appId: '1:1234567890:web:aurevo',
            exp: Math.floor((fixedNowMs - 5_000) / 1000),
          },
        },
        payload,
        () => SERVER_TS,
        { getNowMs: () => fixedNowMs }
      )
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('ignores modified client-side item prices and persists authoritative Firestore prices', async () => {
    const result = await executeCreateVerifiedOrder(
      db,
      validCaller('cust_123'),
      {
        restaurantId: 'rest_a',
        tableNumber: '04',
        items: [
          {
            menuItemId: 'item_scallops',
            quantity: 2,
            unitPriceMinor: 1,
            priceMinor: 0,
          },
        ],
      },
      () => SERVER_TS
    );

    expect(result.subtotalMinor).toBe(4800);
    expect(result.totalMinor).toBe(4800);
    const saved = db.read(`restaurants/rest_a/orders/${result.orderId}`) as {
      items: Array<{ unitPriceMinor: number }>;
      totalMinor: number;
    };
    expect(saved.items[0].unitPriceMinor).toBe(2400);
    expect(saved.totalMinor).toBe(4800);
  });

  it('ignores modified client-side totals, discounts, status, and pricingVerified flags', async () => {
    const result = await executeCreateVerifiedOrder(
      db,
      validCaller('cust_123'),
      {
        id: 'spoofed_order_id',
        restaurantId: 'rest_a',
        tableNumber: '05',
        status: 'served',
        pricingVerified: false,
        subtotalMinor: 1,
        taxMinor: 0,
        discountMinor: 4799,
        totalMinor: 1,
        items: [{ menuItemId: 'item_scallops', quantity: 2 }],
      },
      () => SERVER_TS
    );

    expect(result.orderId).toBe('srv_order_1');
    expect(result.status).toBe('pending');
    expect(result.pricingVerified).toBe(true);
    expect(result.subtotalMinor).toBe(4800);
    expect(result.totalMinor).toBe(4800);
  });

  it('rejects unpublished menu items', async () => {
    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('cust_123'),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: [{ menuItemId: 'item_unpublished', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({
      code: 'failed-precondition',
    } satisfies Partial<VerifiedOrderServiceError>);

    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(0);
  });

  it('rejects unavailable menu items and items in hidden categories', async () => {
    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('cust_123'),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: [{ menuItemId: 'item_unavailable', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'failed-precondition' });

    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('cust_123'),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: [{ menuItemId: 'item_hidden_cat', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'failed-precondition' });

    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(0);
  });

  it('rejects items belonging to another restaurant', async () => {
    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('cust_123'),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: [{ menuItemId: 'item_foreign', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'not-found' });

    // Even if a document under rest_a carries a mismatched restaurantId field
    db.seed('restaurants/rest_a/menuItems/item_mismatched', {
      id: 'item_mismatched',
      restaurantId: 'rest_other',
      categoryId: 'cat_visible',
      name: 'Cross-Tenant Tamper',
      priceMinor: 100,
      currency: 'USD',
      isPublished: true,
      isAvailable: true,
      categoryVisible: true,
    });

    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('cust_123'),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: [{ menuItemId: 'item_mismatched', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('rejects invalid quantities and cart line limits', async () => {
    for (const badQty of [0, -1, 1.5, 100, NaN]) {
      await expect(
        executeCreateVerifiedOrder(
          db,
          validCaller('cust_123'),
          {
            restaurantId: 'rest_a',
            tableNumber: '01',
            items: [{ menuItemId: 'item_scallops', quantity: badQty }],
          },
          () => SERVER_TS
        )
      ).rejects.toMatchObject({ code: 'invalid-argument' });
    }

    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('cust_123'),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: [],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'invalid-argument' });

    const tooManyLines = Array.from({ length: 21 }, () => ({
      menuItemId: 'item_scallops',
      quantity: 1,
    }));
    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('cust_123'),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: tooManyLines,
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('rejects unauthenticated customers', async () => {
    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller(null as unknown as string),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'unauthenticated' });

    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('   '),
        {
          restaurantId: 'rest_a',
          tableNumber: '01',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('rejects orders for suspended restaurants', async () => {
    await expect(
      executeCreateVerifiedOrder(
        db,
        validCaller('cust_123'),
        {
          restaurantId: 'rest_suspended',
          tableNumber: '01',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('allows 5 orders in a rolling 10-minute window, rejects the 6th with retry info, and hashes UID in doc ID', async () => {
    let nowMs = 1_700_000_000_000;
    const caller = {
      uid: 'cust_rate_1',
      appCheck: { appId: '1:1234567890:web:aurevo', exp: Math.floor((nowMs + 3600_000) / 1000) },
    };

    for (let i = 0; i < ORDER_RATE_LIMIT_MAX_ORDERS; i += 1) {
      nowMs += 1_000;
      const res = await executeCreateVerifiedOrder(
        db,
        caller,
        {
          restaurantId: 'rest_a',
          tableNumber: '08',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS,
        { getNowMs: () => nowMs }
      );
      expect(res.pricingVerified).toBe(true);
    }

    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(5);

    // Rate-limit record uses SHA-256 hashed UID, never raw UID
    const expectedDocId = computeOrderRateLimitDocId('cust_rate_1');
    expect(expectedDocId).not.toContain('cust_rate_1');
    expect(expectedDocId).toMatch(/^[a-f0-9]{64}$/);
    const rateDoc = db.read(`orderRateLimits/${expectedDocId}`);
    expect(rateDoc).toBeDefined();

    // 6th order within 10 minutes must be rejected with resource-exhausted and retry details
    await expect(
      executeCreateVerifiedOrder(
        db,
        caller,
        {
          restaurantId: 'rest_a',
          tableNumber: '08',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS,
        { getNowMs: () => nowMs + 1_000 }
      )
    ).rejects.toMatchObject({
      code: 'resource-exhausted',
      message: expect.stringContaining('retry in'),
    });

    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(5);
  });

  it('allows new orders again once the rolling 10-minute window expires', async () => {
    const t0 = 1_700_000_000_000;
    let clockMs = t0;
    const caller = {
      uid: 'cust_window',
      appCheck: { appId: '1:1234567890:web:aurevo', exp: Math.floor((t0 + 7200_000) / 1000) },
    };

    for (let i = 0; i < 5; i += 1) {
      clockMs = t0 + i * 10_000;
      await executeCreateVerifiedOrder(
        db,
        caller,
        {
          restaurantId: 'rest_a',
          tableNumber: '03',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS,
        { getNowMs: () => clockMs }
      );
    }

    // At t0 + 9m 59s, oldest timestamp (t0) is still within the 10-minute window
    await expect(
      executeCreateVerifiedOrder(
        db,
        caller,
        {
          restaurantId: 'rest_a',
          tableNumber: '03',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS,
        { getNowMs: () => t0 + ORDER_RATE_LIMIT_WINDOW_MS - 1 }
      )
    ).rejects.toMatchObject({ code: 'resource-exhausted' });

    // At t0 + 10m 00s, the oldest slot has expired from the rolling window
    const afterWindow = await executeCreateVerifiedOrder(
      db,
      caller,
      {
        restaurantId: 'rest_a',
        tableNumber: '03',
        items: [{ menuItemId: 'item_scallops', quantity: 1 }],
      },
      () => SERVER_TS,
      { getNowMs: () => t0 + ORDER_RATE_LIMIT_WINDOW_MS }
    );
    expect(afterWindow.deduplicated).toBe(false);
    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(6);
  });

  it('prevents concurrent order bursts from bypassing the 5-order rate limit', async () => {
    const nowMs = 1_700_000_000_000;
    const caller = {
      uid: 'cust_concurrent',
      appCheck: { appId: '1:1234567890:web:aurevo', exp: Math.floor((nowMs + 3600_000) / 1000) },
    };

    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        executeCreateVerifiedOrder(
          db,
          caller,
          {
            restaurantId: 'rest_a',
            tableNumber: '09',
            items: [{ menuItemId: 'item_scallops', quantity: 1 }],
          },
          () => SERVER_TS,
          { getNowMs: () => nowMs }
        )
      )
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(5);
    expect(rejected).toHaveLength(3);
    for (const failure of rejected) {
      expect(failure.reason).toMatchObject({ code: 'resource-exhausted' });
    }
    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(5);
  });

  it('deduplicates idempotent retries without consuming extra rate-limit allowance even at the limit', async () => {
    const nowMs = 1_700_000_000_000;
    const caller = {
      uid: 'cust_idem',
      appCheck: { appId: '1:1234567890:web:aurevo', exp: Math.floor((nowMs + 3600_000) / 1000) },
    };

    // Place 4 normal orders + 1 idempotent order (#5, reaching the limit of 5)
    for (let i = 0; i < 4; i += 1) {
      await executeCreateVerifiedOrder(
        db,
        caller,
        {
          restaurantId: 'rest_a',
          tableNumber: '08',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS,
        { getNowMs: () => nowMs + i * 100 }
      );
    }

    const fifth = await executeCreateVerifiedOrder(
      db,
      caller,
      {
        restaurantId: 'rest_a',
        tableNumber: '08',
        items: [{ menuItemId: 'item_scallops', quantity: 2 }],
        idempotencyKey: 'idem_key_0001',
      },
      () => SERVER_TS,
      { getNowMs: () => nowMs + 500 }
    );
    expect(fifth.deduplicated).toBe(false);
    expect(fifth.totalMinor).toBe(4800);

    // Retrying the 5th order with the same idempotencyKey MUST succeed without hitting rate limit
    const retry = await executeCreateVerifiedOrder(
      db,
      caller,
      {
        restaurantId: 'rest_a',
        tableNumber: '08',
        items: [{ menuItemId: 'item_scallops', quantity: 2 }],
        idempotencyKey: 'idem_key_0001',
      },
      () => SERVER_TS,
      { getNowMs: () => nowMs + 600 }
    );
    expect(retry.deduplicated).toBe(true);
    expect(retry.orderId).toBe(fifth.orderId);
    expect(retry.totalMinor).toBe(4800);
    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(5);

    // Reusing the same idempotencyKey for a different cart must still fail
    await expect(
      executeCreateVerifiedOrder(
        db,
        caller,
        {
          restaurantId: 'rest_a',
          tableNumber: '08',
          items: [{ menuItemId: 'item_scallops', quantity: 3 }],
          idempotencyKey: 'idem_key_0001',
        },
        () => SERVER_TS,
        { getNowMs: () => nowMs + 700 }
      )
    ).rejects.toMatchObject({ code: 'already-exists' });

    // A genuinely new 6th order still fails with resource-exhausted
    await expect(
      executeCreateVerifiedOrder(
        db,
        caller,
        {
          restaurantId: 'rest_a',
          tableNumber: '08',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
          idempotencyKey: 'idem_key_0002',
        },
        () => SERVER_TS,
        { getNowMs: () => nowMs + 800 }
      )
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
  });

  it('tracks independent rate limits for different authenticated users', async () => {
    const nowMs = 1_700_000_000_000;
    const callerA = {
      uid: 'cust_alpha',
      appCheck: { appId: '1:1234567890:web:aurevo', exp: Math.floor((nowMs + 3600_000) / 1000) },
    };
    const callerB = {
      uid: 'cust_beta',
      appCheck: { appId: '1:1234567890:web:aurevo', exp: Math.floor((nowMs + 3600_000) / 1000) },
    };

    for (let i = 0; i < 5; i += 1) {
      await executeCreateVerifiedOrder(
        db,
        callerA,
        {
          restaurantId: 'rest_a',
          tableNumber: '02',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS,
        { getNowMs: () => nowMs + i * 100 }
      );
    }

    await expect(
      executeCreateVerifiedOrder(
        db,
        callerA,
        {
          restaurantId: 'rest_a',
          tableNumber: '02',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS,
        { getNowMs: () => nowMs + 600 }
      )
    ).rejects.toMatchObject({ code: 'resource-exhausted' });

    // Different authenticated user still has full allowance
    const betaOrder = await executeCreateVerifiedOrder(
      db,
      callerB,
      {
        restaurantId: 'rest_a',
        tableNumber: '03',
        items: [{ menuItemId: 'item_scallops', quantity: 1 }],
      },
      () => SERVER_TS,
      { getNowMs: () => nowMs + 700 }
    );
    expect(betaOrder.pricingVerified).toBe(true);
    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(6);
  });
});
