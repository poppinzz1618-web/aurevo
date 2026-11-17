import fs from 'node:fs';
import path from 'node:path';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  type Auth,
} from 'firebase/auth';
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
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

let testEnv: RulesTestEnvironment;
let clientApp: FirebaseApp;
let clientAuth: Auth;
let clientFunctions: Functions;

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
      },
      'aurevo-functions-emulator-test'
    );
    clientAuth = getAuth(clientApp);
    connectAuthEmulator(clientAuth, `http://${EMULATOR_HOST}:${AUTH_PORT}`, {
      disableWarnings: true,
    });
    clientFunctions = getFunctions(clientApp, 'asia-south1');
    connectFunctionsEmulator(clientFunctions, EMULATOR_HOST, FUNCTIONS_PORT);

    await createUserWithEmailAndPassword(
      clientAuth,
      `diner-${Date.now()}@example.com`,
      'StrongPass123!'
    );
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
  });

  it('creates an authoritative server-verified order and ignores client-supplied prices and totals', async () => {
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
});
