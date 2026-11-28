import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-aurevo-rules-test';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

let testEnv: RulesTestEnvironment;

function ownerContext(uid: string, restaurantId: string) {
  return testEnv.authenticatedContext(uid, {
    role: 'restaurant_owner',
    restaurantId,
  });
}

function superAdminContext(uid = 'super_admin_1') {
  return testEnv.authenticatedContext(uid, {
    role: 'super_admin',
  });
}

async function seedBaselineData() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();

    // Restaurant A (active, published, owned by owner_a)
    await setDoc(doc(db, 'restaurantSlugs/harbor-kitchen'), {
      slug: 'harbor-kitchen',
      restaurantId: 'rest_a',
      active: true,
    });
    await setDoc(doc(db, 'restaurantSlugs/inactive-slug'), {
      slug: 'inactive-slug',
      restaurantId: 'rest_a',
      active: false,
    });

    await setDoc(doc(db, 'restaurants/rest_a'), {
      id: 'rest_a',
      slug: 'harbor-kitchen',
      name: 'Harbor Kitchen',
      description: 'Coastal dining',
      ownerUid: 'owner_a',
      status: 'active',
      menuPublished: true,
      currency: 'USD',
      timezone: 'America/Los_Angeles',
      logoUrl: null,
      coverImageUrl: null,
      address: '100 Pier Ave',
      phone: '+1 555 0100',
      openingHours: '11:00 - 22:00',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_a/categories/cat_visible'), {
      id: 'cat_visible',
      restaurantId: 'rest_a',
      name: 'Starters',
      description: 'Small plates',
      sortOrder: 1,
      isVisible: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_a/categories/cat_hidden'), {
      id: 'cat_hidden',
      restaurantId: 'rest_a',
      name: 'Seasonal Drafts',
      description: 'Internal drafts',
      sortOrder: 2,
      isVisible: false,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_a/menuItems/item_public'), {
      id: 'item_public',
      restaurantId: 'rest_a',
      categoryId: 'cat_visible',
      name: 'Seared Scallops',
      description: 'Citrus butter',
      priceMinor: 2400,
      currency: 'USD',
      imageUrl: null,
      isAvailable: true,
      isPublished: true,
      categoryVisible: true,
      dietaryTags: ['GF'],
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_a/menuItems/item_unpublished'), {
      id: 'item_unpublished',
      restaurantId: 'rest_a',
      categoryId: 'cat_visible',
      name: 'Chef Draft Dish',
      description: 'Not yet public',
      priceMinor: 3100,
      currency: 'USD',
      imageUrl: null,
      isAvailable: true,
      isPublished: false,
      categoryVisible: true,
      dietaryTags: [],
      sortOrder: 2,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_a/menuItems/item_in_hidden_cat'), {
      id: 'item_in_hidden_cat',
      restaurantId: 'rest_a',
      categoryId: 'cat_hidden',
      name: 'Hidden Category Item',
      description: 'Should never leak publicly',
      priceMinor: 1900,
      currency: 'USD',
      imageUrl: null,
      isAvailable: true,
      isPublished: true,
      categoryVisible: false,
      dietaryTags: [],
      sortOrder: 3,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_a/beverages/bev_water'), {
      id: 'bev_water', restaurantId: 'rest_a', name: 'Mineral Water', description: '',
      priceMinor: 2000, currency: 'USD', imageUrl: null, isPublished: true, isAvailable: true,
      stockAvailable: 90,
      batches: [{ batchId: 'batch_1', receivedAt: '2026-01-01T00:00:00.000Z', receivedQuantity: 100, remainingQuantity: 90, unitCostMinor: 1000 }],
      stockAdjustments: [], sortOrder: 1, createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'restaurants/rest_a/beverageMenu/bev_water'), {
      id: 'bev_water', restaurantId: 'rest_a', name: 'Mineral Water', description: '',
      priceMinor: 2000, currency: 'USD', imageUrl: null, isPublished: true, isAvailable: true,
      sortOrder: 1, createdAt: now, updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_a/orders/order_a1'), {
      id: 'order_a1',
      restaurantId: 'rest_a',
      tableNumber: '08',
      status: 'pending',
      items: [
        {
          menuItemId: 'item_public',
          name: 'Seared Scallops',
          unitPriceMinor: 2400,
          quantity: 1,
        },
      ],
      subtotalMinor: 2400,
      taxMinor: 0,
      totalMinor: 2400,
      currency: 'USD',
      pricingVerified: true,
      customerUid: 'customer_a1',
      createdAt: now,
      updatedAt: now,
    });

    // Restaurant B (suspended, owned by owner_b)
    await setDoc(doc(db, 'restaurants/rest_b'), {
      id: 'rest_b',
      slug: 'bistro-north',
      name: 'Bistro North',
      description: 'Suspended tenant',
      ownerUid: 'owner_b',
      status: 'suspended',
      menuPublished: false,
      currency: 'USD',
      timezone: 'America/New_York',
      logoUrl: null,
      coverImageUrl: null,
      address: '200 Main St',
      phone: '+1 555 0200',
      openingHours: '12:00 - 21:00',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_b/orders/order_b1'), {
      id: 'order_b1',
      restaurantId: 'rest_b',
      tableNumber: '02',
      status: 'pending',
      items: [
        {
          menuItemId: 'item_b1',
          name: 'Soup',
          unitPriceMinor: 1200,
          quantity: 1,
        },
      ],
      subtotalMinor: 1200,
      taxMinor: 0,
      totalMinor: 1200,
      currency: 'USD',
      pricingVerified: true,
      customerUid: 'customer_b1',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users/owner_a'), {
      uid: 'owner_a',
      email: 'owner-a@example.com',
      displayName: 'Owner A',
      role: 'restaurant_owner',
      restaurantId: 'rest_a',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'supportTickets/ticket_a1'), {
      id: 'ticket_a1',
      restaurantId: 'rest_a',
      submittedByUid: 'owner_a',
      subject: 'Printer setup question',
      status: 'open',
      priority: 'normal',
      createdAt: now,
      updatedAt: now,
    });
  });
}

describe('AUREVO Firestore Security Rules', () => {
  beforeAll(async () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules },
    });
  });

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedBaselineData();
  });

  it('allows unauthenticated public reads only for active slugs, published restaurants, visible categories, and published items', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();

    await assertSucceeds(getDoc(doc(anonDb, 'restaurantSlugs/harbor-kitchen')));
    await assertFails(getDoc(doc(anonDb, 'restaurantSlugs/inactive-slug')));
    await assertFails(getDocs(collection(anonDb, 'restaurantSlugs')));

    await assertSucceeds(getDoc(doc(anonDb, 'restaurants/rest_a')));
    await assertFails(getDocs(collection(anonDb, 'restaurants')));
    await assertFails(getDoc(doc(anonDb, 'restaurants/rest_b')));

    await assertSucceeds(
      getDocs(
        query(
          collection(anonDb, 'restaurants/rest_a/categories'),
          where('isVisible', '==', true),
          orderBy('sortOrder', 'asc'),
          limit(100)
        )
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(anonDb, 'restaurants/rest_a/menuItems'),
          where('isPublished', '==', true),
          where('categoryVisible', '==', true),
          orderBy('sortOrder', 'asc'),
          limit(500)
        )
      )
    );
  });

  it('keeps FIFO purchase batches private while exposing only safe beverage menu fields', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, 'restaurants/rest_a/beverages/bev_water')));
    await assertFails(getDocs(collection(anonDb, 'restaurants/rest_a/beverages')));
    const publicSnap = await assertSucceeds(getDoc(doc(anonDb, 'restaurants/rest_a/beverageMenu/bev_water')));
    expect(publicSnap.data()).not.toHaveProperty('batches');
    expect(publicSnap.data()).not.toHaveProperty('stockAvailable');
    await assertSucceeds(getDocs(query(
      collection(anonDb, 'restaurants/rest_a/beverageMenu'),
      where('isPublished', '==', true),
      orderBy('sortOrder', 'asc'),
      limit(200)
    )));
    const ownerADb = ownerContext('owner_a', 'rest_a').firestore();
    await assertSucceeds(getDoc(doc(ownerADb, 'restaurants/rest_a/beverages/bev_water')));
    const ownerBDb = ownerContext('owner_b', 'rest_b').firestore();
    await assertFails(getDoc(doc(ownerBDb, 'restaurants/rest_a/beverages/bev_water')));
  });

  it('blocks direct reads and unfiltered list queries to hidden categories and unpublished menu items', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();

    await assertFails(getDoc(doc(anonDb, 'restaurants/rest_a/categories/cat_hidden')));
    await assertFails(getDoc(doc(anonDb, 'restaurants/rest_a/menuItems/item_unpublished')));
    await assertFails(getDoc(doc(anonDb, 'restaurants/rest_a/menuItems/item_in_hidden_cat')));

    // Unfiltered list queries must fail (rules are not filters)
    await assertFails(getDocs(collection(anonDb, 'restaurants/rest_a/categories')));
    await assertFails(getDocs(collection(anonDb, 'restaurants/rest_a/menuItems')));
  });

  it('prevents cross-tenant reads and writes between independent restaurant owners', async () => {
    const ownerADb = ownerContext('owner_a', 'rest_a').firestore();

    await assertSucceeds(getDoc(doc(ownerADb, 'restaurants/rest_a/orders/order_a1')));
    await assertFails(getDoc(doc(ownerADb, 'restaurants/rest_b')));
    await assertFails(getDoc(doc(ownerADb, 'restaurants/rest_b/orders/order_b1')));
    await assertFails(
      setDoc(doc(ownerADb, 'restaurants/rest_b/categories/cat_rogue'), {
        id: 'cat_rogue',
        restaurantId: 'rest_b',
        name: 'Rogue',
        description: '',
        sortOrder: 1,
        isVisible: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('revokes restaurant owner permissions when parent restaurant is suspended or ownership changes', async () => {
    const suspendedOwnerDb = ownerContext('owner_b', 'rest_b').firestore();
    await assertFails(getDoc(doc(suspendedOwnerDb, 'restaurants/rest_b')));
    await assertFails(getDoc(doc(suspendedOwnerDb, 'restaurants/rest_b/orders/order_b1')));
    await assertFails(
      updateDoc(doc(suspendedOwnerDb, 'restaurants/rest_b'), {
        name: 'Hijacked',
        updatedAt: serverTimestamp(),
      })
    );

    // Ownership transfer revokes previous owner even before JWT custom claims expire
    const adminDb = superAdminContext().firestore();
    await assertSucceeds(
      updateDoc(doc(adminDb, 'restaurants/rest_a'), {
        ownerUid: 'owner_a_replacement',
        updatedAt: serverTimestamp(),
      })
    );
    const oldOwnerDb = ownerContext('owner_a', 'rest_a').firestore();
    await assertFails(getDoc(doc(oldOwnerDb, 'restaurants/rest_a/orders/order_a1')));
  });

  it('prevents clients from escalating privileges to owner or super_admin', async () => {
    const ownerADb = ownerContext('owner_a', 'rest_a').firestore();
    const attackerDb = testEnv.authenticatedContext('random_user').firestore();

    await assertFails(
      updateDoc(doc(ownerADb, 'users/owner_a'), {
        role: 'super_admin',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerADb, 'users/owner_a'), {
        restaurantId: 'rest_b',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(attackerDb, 'users/random_user'), {
        uid: 'random_user',
        email: 'attacker@example.com',
        displayName: 'Attacker',
        role: 'super_admin',
        restaurantId: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(attackerDb, 'platformSettings/global'), {
        id: 'global',
        allowSelfServiceOnboarding: true,
        requireManualRestaurantApproval: false,
        defaultCurrency: 'USD',
        supportEmail: 'pwned@example.com',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('denies direct client order creation, locks verified prices/totals, enforces customer isolation, and restricts status transitions', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    const customerADb = testEnv.authenticatedContext('customer_a1').firestore();
    const otherCustomerDb = testEnv.authenticatedContext('customer_other').firestore();
    const ownerADb = ownerContext('owner_a', 'rest_a').firestore();
    const adminDb = superAdminContext().firestore();

    const directOrderPayload = {
      id: 'order_direct',
      restaurantId: 'rest_a',
      tableNumber: '08',
      status: 'pending',
      items: [
        {
          menuItemId: 'item_public',
          name: 'Seared Scallops',
          unitPriceMinor: 2400,
          quantity: 1,
        },
      ],
      subtotalMinor: 2400,
      taxMinor: 0,
      totalMinor: 2400,
      currency: 'USD',
      pricingVerified: true,
      customerUid: 'customer_a1',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    // Direct client order creation is denied for unauthenticated, authenticated customers, and owners
    await assertFails(
      setDoc(doc(anonDb, 'restaurants/rest_a/orders/order_direct'), directOrderPayload)
    );
    await assertFails(
      setDoc(doc(customerADb, 'restaurants/rest_a/orders/order_direct'), directOrderPayload)
    );
    await assertFails(
      setDoc(doc(ownerADb, 'restaurants/rest_a/orders/order_direct'), directOrderPayload)
    );

    // Server-only orderIdempotency and orderRateLimits collections are completely inaccessible from clients
    await assertFails(
      getDoc(doc(customerADb, 'restaurants/rest_a/orderIdempotency/some_lock'))
    );
    await assertFails(
      setDoc(doc(ownerADb, 'restaurants/rest_a/orderIdempotency/some_lock'), {
        orderId: 'order_a1',
      })
    );
    await assertFails(getDoc(doc(anonDb, 'orderRateLimits/hash_123')));
    await assertFails(getDoc(doc(customerADb, 'orderRateLimits/hash_123')));
    await assertFails(getDoc(doc(ownerADb, 'orderRateLimits/hash_123')));
    await assertFails(getDoc(doc(adminDb, 'orderRateLimits/hash_123')));
    await assertFails(getDocs(collection(customerADb, 'orderRateLimits')));
    await assertFails(
      setDoc(doc(customerADb, 'orderRateLimits/hash_123'), {
        uidHash: 'hash_123',
        recentOrderTimestampsMs: [],
      })
    );
    await assertFails(
      setDoc(doc(ownerADb, 'orderRateLimits/hash_123'), {
        uidHash: 'hash_123',
        recentOrderTimestampsMs: [],
      })
    );

    // Customer can read their own order, but another customer cannot
    await assertSucceeds(getDoc(doc(customerADb, 'restaurants/rest_a/orders/order_a1')));
    await assertFails(getDoc(doc(otherCustomerDb, 'restaurants/rest_a/orders/order_a1')));

    // Customers cannot modify their own order (prices, totals, items, or status)
    await assertFails(
      updateDoc(doc(customerADb, 'restaurants/rest_a/orders/order_a1'), {
        totalMinor: 100,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(customerADb, 'restaurants/rest_a/orders/order_a1'), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      })
    );

    // Restaurant owners cannot change verified prices, line items, totals, or pricingVerified
    await assertFails(
      updateDoc(doc(ownerADb, 'restaurants/rest_a/orders/order_a1'), {
        subtotalMinor: 100,
        totalMinor: 100,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerADb, 'restaurants/rest_a/orders/order_a1'), {
        items: [
          {
            menuItemId: 'item_public',
            name: 'Seared Scallops',
            unitPriceMinor: 1,
            quantity: 1,
          },
        ],
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerADb, 'restaurants/rest_a/orders/order_a1'), {
        pricingVerified: false,
        updatedAt: serverTimestamp(),
      })
    );

    // Super Admin also cannot alter verified monetary totals
    await assertFails(
      updateDoc(doc(adminDb, 'restaurants/rest_a/orders/order_a1'), {
        totalMinor: 1,
        updatedAt: serverTimestamp(),
      })
    );

    // Order deletion forbidden
    await assertFails(deleteDoc(doc(ownerADb, 'restaurants/rest_a/orders/order_a1')));

    // Illegal status shortcut pending -> served rejected
    await assertFails(
      updateDoc(doc(ownerADb, 'restaurants/rest_a/orders/order_a1'), {
        status: 'served',
        updatedAt: serverTimestamp(),
      })
    );

    // Valid transition pending -> confirmed succeeds
    await assertSucceeds(
      updateDoc(doc(ownerADb, 'restaurants/rest_a/orders/order_a1'), {
        status: 'confirmed',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('enforces strict support ticket tenant isolation and prevents sender/status spoofing', async () => {
    const ownerADb = ownerContext('owner_a', 'rest_a').firestore();
    const ownerBDb = ownerContext('owner_b', 'rest_b').firestore();

    await assertSucceeds(getDoc(doc(ownerADb, 'supportTickets/ticket_a1')));
    await assertFails(getDoc(doc(ownerBDb, 'supportTickets/ticket_a1')));

    // Owner A cannot create a ticket spoofing rest_b or resolved status
    await assertFails(
      setDoc(doc(ownerADb, 'supportTickets/ticket_spoof'), {
        id: 'ticket_spoof',
        restaurantId: 'rest_b',
        submittedByUid: 'owner_a',
        subject: 'Cross-tenant spoof',
        status: 'open',
        priority: 'normal',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(ownerADb, 'supportTickets/ticket_resolved'), {
        id: 'ticket_resolved',
        restaurantId: 'rest_a',
        submittedByUid: 'owner_a',
        subject: 'Pre-resolved spoof',
        status: 'resolved',
        priority: 'normal',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });
});
