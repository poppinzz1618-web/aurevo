import { describe, expect, it, beforeEach } from 'vitest';
import {
  executeCreateVerifiedOrder,
  VerifiedOrderServiceError,
  type DocumentReferenceLike,
  type DocumentSnapshotLike,
  type FirestoreLike,
  type TransactionLike,
} from '../functions/src/createVerifiedOrder';

class InMemoryFirestore implements FirestoreLike {
  private readonly store = new Map<string, Record<string, unknown>>();
  private idCounter = 0;

  seed(path: string, data: Record<string, unknown>): void {
    this.store.set(path, structuredClone(data));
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
    const pendingWrites = new Map<string, Record<string, unknown>>();
    const tx: TransactionLike = {
      get: async (ref: DocumentReferenceLike): Promise<DocumentSnapshotLike> => {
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
    for (const [path, data] of pendingWrites.entries()) {
      this.store.set(path, data);
    }
    return result;
  }
}

const SERVER_TS = { _type: 'serverTimestamp' };

describe('createVerifiedOrder server verification logic', () => {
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
      'cust_123',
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

  it('ignores modified client-side item prices and persists authoritative Firestore prices', async () => {
    const result = await executeCreateVerifiedOrder(
      db,
      'cust_123',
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
      'cust_123',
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
        'cust_123',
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
        'cust_123',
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
        'cust_123',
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
        'cust_123',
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
        'cust_123',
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
          'cust_123',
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
        'cust_123',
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
        'cust_123',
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
        null,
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
        '   ',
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
        'cust_123',
        {
          restaurantId: 'rest_suspended',
          tableNumber: '01',
          items: [{ menuItemId: 'item_scallops', quantity: 1 }],
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('deduplicates repeated submissions with the same idempotencyKey and rejects key reuse for modified carts', async () => {
    const first = await executeCreateVerifiedOrder(
      db,
      'cust_123',
      {
        restaurantId: 'rest_a',
        tableNumber: '08',
        items: [{ menuItemId: 'item_scallops', quantity: 2 }],
        idempotencyKey: 'idem_key_0001',
      },
      () => SERVER_TS
    );
    expect(first.deduplicated).toBe(false);
    expect(first.totalMinor).toBe(4800);

    const retry = await executeCreateVerifiedOrder(
      db,
      'cust_123',
      {
        restaurantId: 'rest_a',
        tableNumber: '08',
        items: [{ menuItemId: 'item_scallops', quantity: 2 }],
        idempotencyKey: 'idem_key_0001',
      },
      () => SERVER_TS
    );
    expect(retry.deduplicated).toBe(true);
    expect(retry.orderId).toBe(first.orderId);
    expect(retry.totalMinor).toBe(4800);
    expect(db.countByPrefix('restaurants/rest_a/orders/')).toBe(1);

    // Reusing the same idempotencyKey for a different cart must fail
    await expect(
      executeCreateVerifiedOrder(
        db,
        'cust_123',
        {
          restaurantId: 'rest_a',
          tableNumber: '08',
          items: [{ menuItemId: 'item_scallops', quantity: 3 }],
          idempotencyKey: 'idem_key_0001',
        },
        () => SERVER_TS
      )
    ).rejects.toMatchObject({ code: 'already-exists' });
  });
});
