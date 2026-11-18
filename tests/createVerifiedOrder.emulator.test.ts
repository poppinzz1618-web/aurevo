import fs from 'node:fs';
import path from 'node:path';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { CustomProvider, initializeAppCheck } from 'firebase/app-check';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
  type Functions,
} from 'firebase/functions';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CreateVerifiedOrderResponse } from '../src/lib/firebase/types';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-aurevo-rules-test';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const EMULATOR_HOST = process.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1';
const AUTH_PORT = Number(process.env.VITE_FIREBASE_AUTH_EMULATOR_PORT || 9099);
const FUNCTIONS_PORT = Number(process.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT || 5001);
const TEST_APP_ID = `1:1234567890:web:${PROJECT_ID}`;

function createTestAppCheckJwt(appId: string, expOffsetSeconds = 3600): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT' })
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: appId,
      aud: [`projects/1234567890`],
      iss: 'https://firebaseappcheck.googleapis.com/1234567890',
      iat: nowSec,
      exp: nowSec + expOffsetSeconds,
    })
  ).toString('base64url');
  return `${header}.${payload}.emulator-signature`;
}

let testEnv: RulesTestEnvironment;
let clientApp: FirebaseApp;
let clientAuth: Auth;
let clientFunctions: Functions;
let customerEmailSeq = 0;

async function signInFreshCustomer(authInstance: Auth): Promise<void> {
  customerEmailSeq += 1;
  await createUserWithEmailAndPassword(
    authInstance,
    `diner-${Date.now()}-${customerEmailSeq}@example.com`,
    'StrongPass123!'
  );
}

async function seedCatalog() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();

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

    await setDoc(doc(db, 'restaurants/rest_suspended'), {
      id: 'rest_suspended',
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
      name: 'Draft Dish',
      description: 'Internal',
      priceMinor: 1500,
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

    await setDoc(doc(db, 'restaurants/rest_a/menuItems/item_unavailable'), {
      id: 'item_unavailable',
      restaurantId: 'rest_a',
      categoryId: 'cat_visible',
      name: 'Sold Out Dish',
      description: 'Out of stock',
      priceMinor: 1900,
      currency: 'USD',
      imageUrl: null,
      isAvailable: false,
      isPublished: true,
      categoryVisible: true,
      dietaryTags: [],
      sortOrder: 3,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'restaurants/rest_other/menuItems/item_foreign'), {
      id: 'item_foreign',
      restaurantId: 'rest_other',
      categoryId: 'cat_other',
      name: 'Foreign Dish',
      description: 'Other tenant',
      priceMinor: 900,
      currency: 'USD',
      imageUrl: null,
      isAvailable: true,
      isPublished: true,
      categoryVisible: true,
      dietaryTags: [],
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    });
  });
}

describe('createVerifiedOrder Cloud Function v2 Emulator Integration', () => {
  beforeAll(async () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules },
    });

    clientApp = initializeApp(
      {
        apiKey: 'demo-api-key',
        authDomain: `${PROJECT_ID}.firebaseapp.com`,
        projectId: PROJECT_ID,
        appId: TEST_APP_ID,
      },
      'aurevo-functions-emulator-test'
    );
    // Node emulator test environment uses CustomProvider (ReCaptchaEnterpriseProvider requires browser DOM)
    initializeAppCheck(clientApp, {
      provider: new CustomProvider({
        getToken: async () => ({
          token: createTestAppCheckJwt(TEST_APP_ID),
          expireTimeMillis: Date.now() + 3600_000,
        }),
      }),
      isTokenAutoRefreshEnabled: true,
    });
    clientAuth = getAuth(clientApp);
    connectAuthEmulator(clientAuth, `http://${EMULATOR_HOST}:${AUTH_PORT}`, {
      disableWarnings: true,
    });
    clientFunctions = getFunctions(clientApp, 'asia-south1');
    connectFunctionsEmulator(clientFunctions, EMULATOR_HOST, FUNCTIONS_PORT);
  });

  afterAll(async () => {
    if (clientApp) {
      await deleteApp(clientApp);
    }
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedCatalog();
    await signInFreshCustomer(clientAuth);
  });

  it('creates an authoritative server-verified order with App Check and ignores client-supplied prices and totals', async () => {
    const callOrder = httpsCallable<Record<string, unknown>, CreateVerifiedOrderResponse>(
      clientFunctions,
      'createVerifiedOrder'
    );

    const res = await callOrder({
      restaurantId: 'rest_a',
      tableNumber: '08',
      items: [
        {
          menuItemId: 'item_public',
          quantity: 2,
          unitPriceMinor: 1,
          priceMinor: 1,
        },
      ],
      subtotalMinor: 1,
      taxMinor: 0,
      discountMinor: 4799,
      totalMinor: 1,
      pricingVerified: false,
      idempotencyKey: 'emu_idem_0001',
    });

    expect(res.data.pricingVerified).toBe(true);
    expect(res.data.totalMinor).toBe(4800);
    expect(res.data.subtotalMinor).toBe(4800);
    expect(res.data.deduplicated).toBe(false);

    // Retry with same idempotency key deduplicates cleanly
    const retry = await callOrder({
      restaurantId: 'rest_a',
      tableNumber: '08',
      items: [{ menuItemId: 'item_public', quantity: 2 }],
      idempotencyKey: 'emu_idem_0001',
    });
    expect(retry.data.deduplicated).toBe(true);
    expect(retry.data.orderId).toBe(res.data.orderId);
    expect(retry.data.totalMinor).toBe(4800);

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const snap = await getDoc(
        doc(ctx.firestore(), `restaurants/rest_a/orders/${res.data.orderId}`)
      );
      expect(snap.exists()).toBe(true);
      expect(snap.data()?.pricingVerified).toBe(true);
      expect(snap.data()?.totalMinor).toBe(4800);
    });
  });

  it('rejects requests with missing, invalid, or expired Firebase App Check tokens', async () => {
    // 1. Missing App Check header
    const noAppCheckApp = initializeApp(
      {
        apiKey: 'demo-api-key',
        authDomain: `${PROJECT_ID}.firebaseapp.com`,
        projectId: PROJECT_ID,
        appId: TEST_APP_ID,
      },
      `no-appcheck-${Date.now()}`
    );
    const noAppCheckAuth = getAuth(noAppCheckApp);
    connectAuthEmulator(noAppCheckAuth, `http://${EMULATOR_HOST}:${AUTH_PORT}`, {
      disableWarnings: true,
    });
    const noAppCheckFunctions = getFunctions(noAppCheckApp, 'asia-south1');
    connectFunctionsEmulator(noAppCheckFunctions, EMULATOR_HOST, FUNCTIONS_PORT);

    // 2. Malformed/invalid App Check token
    const invalidTokenApp = initializeApp(
      {
        apiKey: 'demo-api-key',
        authDomain: `${PROJECT_ID}.firebaseapp.com`,
        projectId: PROJECT_ID,
        appId: TEST_APP_ID,
      },
      `invalid-appcheck-${Date.now()}`
    );
    initializeAppCheck(invalidTokenApp, {
      provider: new CustomProvider({
        getToken: async () => ({
          token: 'not-a-valid-appcheck-jwt',
          expireTimeMillis: Date.now() + 3600_000,
        }),
      }),
      isTokenAutoRefreshEnabled: false,
    });
    const invalidTokenAuth = getAuth(invalidTokenApp);
    connectAuthEmulator(invalidTokenAuth, `http://${EMULATOR_HOST}:${AUTH_PORT}`, {
      disableWarnings: true,
    });
    const invalidTokenFunctions = getFunctions(invalidTokenApp, 'asia-south1');
    connectFunctionsEmulator(invalidTokenFunctions, EMULATOR_HOST, FUNCTIONS_PORT);

    // 3. Expired App Check token
    const expiredTokenApp = initializeApp(
      {
        apiKey: 'demo-api-key',
        authDomain: `${PROJECT_ID}.firebaseapp.com`,
        projectId: PROJECT_ID,
        appId: TEST_APP_ID,
      },
      `expired-appcheck-${Date.now()}`
    );
    initializeAppCheck(expiredTokenApp, {
      provider: new CustomProvider({
        getToken: async () => ({
          token: createTestAppCheckJwt(TEST_APP_ID, -120),
          expireTimeMillis: Date.now() + 3600_000,
        }),
      }),
      isTokenAutoRefreshEnabled: false,
    });
    const expiredTokenAuth = getAuth(expiredTokenApp);
    connectAuthEmulator(expiredTokenAuth, `http://${EMULATOR_HOST}:${AUTH_PORT}`, {
      disableWarnings: true,
    });
    const expiredTokenFunctions = getFunctions(expiredTokenApp, 'asia-south1');
    connectFunctionsEmulator(expiredTokenFunctions, EMULATOR_HOST, FUNCTIONS_PORT);

    try {
      await Promise.all([
        signInFreshCustomer(noAppCheckAuth),
        signInFreshCustomer(invalidTokenAuth),
        signInFreshCustomer(expiredTokenAuth),
      ]);

      const payload = {
        restaurantId: 'rest_a',
        tableNumber: '01',
        items: [{ menuItemId: 'item_public', quantity: 1 }],
      };

      await expect(
        httpsCallable(noAppCheckFunctions, 'createVerifiedOrder')(payload)
      ).rejects.toMatchObject({ code: 'functions/unauthenticated' });

      await expect(
        httpsCallable(invalidTokenFunctions, 'createVerifiedOrder')(payload)
      ).rejects.toMatchObject({ code: 'functions/unauthenticated' });

      await expect(
        httpsCallable(expiredTokenFunctions, 'createVerifiedOrder')(payload)
      ).rejects.toMatchObject({ code: 'functions/unauthenticated' });
    } finally {
      await Promise.all([
        deleteApp(noAppCheckApp),
        deleteApp(invalidTokenApp),
        deleteApp(expiredTokenApp),
      ]);
    }
  });

  it('rejects unpublished, unavailable, cross-tenant, invalid-quantity, suspended-restaurant, and unauthenticated requests', async () => {
    const callOrder = httpsCallable<Record<string, unknown>, CreateVerifiedOrderResponse>(
      clientFunctions,
      'createVerifiedOrder'
    );

    await expect(
      callOrder({
        restaurantId: 'rest_a',
        tableNumber: '01',
        items: [{ menuItemId: 'item_unpublished', quantity: 1 }],
      })
    ).rejects.toMatchObject({ code: 'functions/failed-precondition' });

    await expect(
      callOrder({
        restaurantId: 'rest_a',
        tableNumber: '01',
        items: [{ menuItemId: 'item_unavailable', quantity: 1 }],
      })
    ).rejects.toMatchObject({ code: 'functions/failed-precondition' });

    await expect(
      callOrder({
        restaurantId: 'rest_a',
        tableNumber: '01',
        items: [{ menuItemId: 'item_foreign', quantity: 1 }],
      })
    ).rejects.toMatchObject({ code: 'functions/not-found' });

    await expect(
      callOrder({
        restaurantId: 'rest_a',
        tableNumber: '01',
        items: [{ menuItemId: 'item_public', quantity: 0 }],
      })
    ).rejects.toMatchObject({ code: 'functions/invalid-argument' });

    await expect(
      callOrder({
        restaurantId: 'rest_suspended',
        tableNumber: '01',
        items: [{ menuItemId: 'item_public', quantity: 1 }],
      })
    ).rejects.toMatchObject({ code: 'functions/failed-precondition' });

    await signOut(clientAuth);
    await expect(
      callOrder({
        restaurantId: 'rest_a',
        tableNumber: '01',
        items: [{ menuItemId: 'item_public', quantity: 1 }],
      })
    ).rejects.toMatchObject({ code: 'functions/unauthenticated' });
  });

  it('enforces max 5 orders per UID, excludes idempotent retries from limit, and isolates users', async () => {
    const callOrder = httpsCallable<Record<string, unknown>, CreateVerifiedOrderResponse>(
      clientFunctions,
      'createVerifiedOrder'
    );

    // 4 standard orders + 1 idempotent order (#5) succeed
    for (let i = 0; i < 4; i += 1) {
      const res = await callOrder({
        restaurantId: 'rest_a',
        tableNumber: '08',
        items: [{ menuItemId: 'item_public', quantity: 1 }],
      });
      expect(res.data.pricingVerified).toBe(true);
    }

    const fifth = await callOrder({
      restaurantId: 'rest_a',
      tableNumber: '08',
      items: [{ menuItemId: 'item_public', quantity: 2 }],
      idempotencyKey: 'emu_rate_idem_5',
    });
    expect(fifth.data.deduplicated).toBe(false);

    // Duplicate retry of #5 must NOT consume an extra allowance
    const retryFifth = await callOrder({
      restaurantId: 'rest_a',
      tableNumber: '08',
      items: [{ menuItemId: 'item_public', quantity: 2 }],
      idempotencyKey: 'emu_rate_idem_5',
    });
    expect(retryFifth.data.deduplicated).toBe(true);
    expect(retryFifth.data.orderId).toBe(fifth.data.orderId);

    // 6th new order for the same UID fails with resource-exhausted
    await expect(
      callOrder({
        restaurantId: 'rest_a',
        tableNumber: '08',
        items: [{ menuItemId: 'item_public', quantity: 1 }],
      })
    ).rejects.toMatchObject({ code: 'functions/resource-exhausted' });

    // Signing in as a second independent user allows placing orders
    await signInFreshCustomer(clientAuth);
    const secondUserOrder = await callOrder({
      restaurantId: 'rest_a',
      tableNumber: '09',
      items: [{ menuItemId: 'item_public', quantity: 1 }],
    });
    expect(secondUserOrder.data.pricingVerified).toBe(true);
  });

  it('prevents concurrent order bursts from bypassing the 5-order rate limit in Firestore Emulator', async () => {
    const callOrder = httpsCallable<Record<string, unknown>, CreateVerifiedOrderResponse>(
      clientFunctions,
      'createVerifiedOrder'
    );

    const outcomes = await Promise.allSettled(
      Array.from({ length: 8 }, (_, idx) =>
        callOrder({
          restaurantId: 'rest_a',
          tableNumber: `0${(idx % 9) + 1}`,
          items: [{ menuItemId: 'item_public', quantity: 1 }],
        })
      )
    );

    const succeeded = outcomes.filter((o) => o.status === 'fulfilled');
    const failed = outcomes.filter((o) => o.status === 'rejected');

    expect(succeeded).toHaveLength(5);
    expect(failed).toHaveLength(3);
    for (const rejection of failed) {
      expect(rejection.reason).toMatchObject({ code: 'functions/resource-exhausted' });
    }

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const ordersSnap = await getDocs(
        collection(ctx.firestore(), 'restaurants/rest_a/orders')
      );
      expect(ordersSnap.size).toBe(5);
      const idemSnap = await getDocs(
        collection(ctx.firestore(), 'restaurants/rest_a/orderIdempotency')
      );
      expect(idemSnap.size).toBe(0);
    });
  });

  it('deduplicates concurrent identical requests with the same idempotencyKey and leaves no partial locks on rejection in Firestore Emulator', async () => {
    const callOrder = httpsCallable<Record<string, unknown>, CreateVerifiedOrderResponse>(
      clientFunctions,
      'createVerifiedOrder'
    );

    const concurrentIdemOutcomes = await Promise.all(
      Array.from({ length: 4 }, () =>
        callOrder({
          restaurantId: 'rest_a',
          tableNumber: '06',
          items: [{ menuItemId: 'item_public', quantity: 2 }],
          idempotencyKey: 'emu_concurrent_idem_0001',
        })
      )
    );

    const uniqueOrderIds = new Set(
      concurrentIdemOutcomes.map((res) => res.data.orderId)
    );
    expect(uniqueOrderIds.size).toBe(1);
    expect(
      concurrentIdemOutcomes.filter((res) => !res.data.deduplicated)
    ).toHaveLength(1);
    expect(
      concurrentIdemOutcomes.filter((res) => res.data.deduplicated)
    ).toHaveLength(3);

    // 4 remaining slots should still be available for the same UID, and the 6th unique order rejected
    const burstOutcomes = await Promise.allSettled(
      Array.from({ length: 6 }, (_, idx) =>
        callOrder({
          restaurantId: 'rest_a',
          tableNumber: `1${idx}`,
          items: [{ menuItemId: 'item_public', quantity: 1 }],
          idempotencyKey: `emu_remaining_idem_${idx}`,
        })
      )
    );

    const fulfilled = burstOutcomes.filter((o) => o.status === 'fulfilled');
    const rejected = burstOutcomes.filter((o) => o.status === 'rejected');
    expect(fulfilled).toHaveLength(4);
    expect(rejected).toHaveLength(2);
    for (const rejection of rejected) {
      expect(rejection.reason).toMatchObject({ code: 'functions/resource-exhausted' });
    }

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const ordersSnap = await getDocs(
        collection(ctx.firestore(), 'restaurants/rest_a/orders')
      );
      expect(ordersSnap.size).toBe(5);
      const idemSnap = await getDocs(
        collection(ctx.firestore(), 'restaurants/rest_a/orderIdempotency')
      );
      // 1 from the concurrent idempotent group + 4 accepted new orders; 0 partial locks for the 2 rejected orders
      expect(idemSnap.size).toBe(5);
    });
  });
});
