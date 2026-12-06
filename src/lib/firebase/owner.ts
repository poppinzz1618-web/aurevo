import { getToken } from 'firebase/app-check';
import { ensureAppCheckInitialized } from './app';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query,
  serverTimestamp, setDoc, updateDoc, where, runTransaction, writeBatch,
} from 'firebase/firestore';
import { getFirebaseServices } from './app';
import { tenantPaths } from './paths';
import type { BeverageItem, DiningTable, MenuCategory, MenuItem, Order, RestaurantProfile, SupportTicket } from './types';

function dbForOwner() {
  const services = getFirebaseServices();
  if (!services?.auth.currentUser) throw new Error('Sign in as a restaurant owner first.');
  return services.db;
}

export interface OwnerWorkspace {
  restaurant: RestaurantProfile;
  enabledModules: string[];
  categories: MenuCategory[];
  items: MenuItem[];
  beverages: BeverageItem[];
  tables: DiningTable[];
  orders: Order[];
  tickets: SupportTicket[];
}

export async function loadOwnerWorkspace(restaurantId: string): Promise<OwnerWorkspace> {
  const db = dbForOwner();
  const root = tenantPaths.restaurantDoc(restaurantId);
  const restaurantSnap = await getDoc(doc(db, root));
  if (!restaurantSnap.exists()) throw new Error('Your restaurant workspace is not available.');
  const [categories, items, beverages, tables, orders, tickets, featureSettings] = await Promise.all([
    getDocs(query(collection(db, tenantPaths.categoriesCollection(restaurantId)), orderBy('sortOrder', 'asc'))),
    getDocs(query(collection(db, tenantPaths.menuItemsCollection(restaurantId)), orderBy('sortOrder', 'asc'))),
    getDocs(query(collection(db, tenantPaths.beveragesCollection(restaurantId)), orderBy('sortOrder', 'asc'))),
    getDocs(query(collection(db, tenantPaths.tablesCollection(restaurantId)), orderBy('tableNumber', 'asc'))),
    getDocs(query(collection(db, tenantPaths.ordersCollection(restaurantId)), orderBy('createdAt', 'desc'))),
    getDocs(query(collection(db, 'supportTickets'), where('restaurantId', '==', restaurantId), orderBy('createdAt', 'desc'))),
    getDoc(doc(db, tenantPaths.featureSettingsDoc(restaurantId))),
  ]);
  return {
    restaurant: { id: restaurantSnap.id, ...restaurantSnap.data() } as RestaurantProfile,
    enabledModules: featureSettings.exists() && Array.isArray(featureSettings.data().enabledModules) ? featureSettings.data().enabledModules as string[] : [],
    categories: categories.docs.map(d => ({ id: d.id, ...d.data() } as MenuCategory)),
    items: items.docs.map(d => ({ id: d.id, ...d.data() } as MenuItem)),
    beverages: beverages.docs.map(d => ({ id: d.id, ...d.data() } as BeverageItem)),
    tables: tables.docs.map(d => ({ id: d.id, ...d.data() } as DiningTable)),
    orders: orders.docs.map(d => ({ id: d.id, ...d.data() } as Order)),
    tickets: tickets.docs.map(d => ({ id: d.id, ...d.data() } as SupportTicket)),
  };
}

export async function saveOwnerProfile(restaurantId: string, patch: Partial<Pick<RestaurantProfile, 'name'|'description'|'address'|'phone'|'openingHours'|'currency'|'timezone'|'logoUrl'|'coverImageUrl'|'legalName'|'gstin'|'fssaiLicenseNumber'>>): Promise<void> {
  await updateDoc(doc(dbForOwner(), tenantPaths.restaurantDoc(restaurantId)), { ...patch, updatedAt: serverTimestamp() });
}

export async function saveOwnerCategory(restaurantId: string, input: { id?: string; name: string; description: string; sortOrder: number; isVisible: boolean }): Promise<void> {
  const db = dbForOwner();
  const payload = { restaurantId, name: input.name.trim(), description: input.description.trim(), sortOrder: input.sortOrder, isVisible: input.isVisible, updatedAt: serverTimestamp() };
  if (input.id) await updateDoc(doc(db, tenantPaths.categoryDoc(restaurantId, input.id)), payload);
  else { const ref = doc(collection(db, tenantPaths.categoriesCollection(restaurantId))); await setDoc(ref, { id: ref.id, ...payload, createdAt: serverTimestamp() }); }
}

export async function deleteOwnerCategory(restaurantId: string, categoryId: string): Promise<void> {
  const db = dbForOwner();
  const linkedItems = await getDocs(query(
    collection(db, tenantPaths.menuItemsCollection(restaurantId)),
    where('categoryId', '==', categoryId),
  ));
  if (!linkedItems.empty) {
    throw new Error('This category still contains menu items. Move or delete those items before deleting the category.');
  }
  await deleteDoc(doc(db, tenantPaths.categoryDoc(restaurantId, categoryId)));
}

export async function saveOwnerMenuItem(restaurantId: string, input: { id?: string; categoryId: string; name: string; description: string; price: number; purchaseCost?: number | null; currency: string; imageUrl: string; isAvailable: boolean; isPublished: boolean; categoryVisible: boolean; dietaryTags: string[]; sortOrder: number; packagedProductId?: string | null; packagedStockPerMenuUnit?: number }): Promise<void> {
  const db = dbForOwner();
  const payload = { restaurantId, categoryId: input.categoryId, name: input.name.trim(), description: input.description.trim(), priceMinor: Math.round(input.price * 100), purchaseCostMinor: input.purchaseCost == null ? null : Math.round(input.purchaseCost * 100), currency: input.currency, imageUrl: input.imageUrl.trim() || null, isAvailable: input.isAvailable, isPublished: input.isPublished, categoryVisible: input.categoryVisible, dietaryTags: input.dietaryTags, sortOrder: input.sortOrder, packagedProductId: input.packagedProductId || null, packagedStockPerMenuUnit: input.packagedProductId ? (input.packagedStockPerMenuUnit ?? 1) : null, updatedAt: serverTimestamp() };
  if (input.id) await updateDoc(doc(db, tenantPaths.menuItemDoc(restaurantId, input.id)), payload);
  else { const ref = doc(collection(db, tenantPaths.menuItemsCollection(restaurantId))); await setDoc(ref, { id: ref.id, ...payload, createdAt: serverTimestamp() }); }
}

export async function deleteOwnerMenuItem(restaurantId: string, itemId: string): Promise<void> {
  await deleteDoc(doc(dbForOwner(), tenantPaths.menuItemDoc(restaurantId, itemId)));
}

export async function saveOwnerBeverage(restaurantId: string, input: { id?: string; name: string; description: string; price: number; imageUrl: string; isPublished: boolean; sortOrder: number; currency: string }): Promise<void> {
  const db = dbForOwner();
  const ref = input.id ? doc(db, tenantPaths.beverageDoc(restaurantId, input.id)) : doc(collection(db, tenantPaths.beveragesCollection(restaurantId)));
  const publicRef = doc(db, tenantPaths.beverageMenuDoc(restaurantId, ref.id));
  const buildPayload = (stockAvailable:number, batches:unknown[], stockAdjustments:unknown[] = []) => {
    const timestamp = serverTimestamp();
    const payload = {
      id: ref.id, restaurantId, name: input.name.trim(), description: input.description.trim(),
      priceMinor: Math.round(input.price * 100), currency: input.currency,
      imageUrl: input.imageUrl.trim() || null, isPublished: input.isPublished,
      isAvailable: stockAvailable > 0, stockAvailable, batches, stockAdjustments,
      sortOrder: input.sortOrder, updatedAt: timestamp,
    };
    const publicPayload = {
      id: ref.id, restaurantId, name: payload.name, description: payload.description,
      priceMinor: payload.priceMinor, currency: payload.currency, imageUrl: payload.imageUrl,
      isPublished: payload.isPublished, isAvailable: payload.isAvailable,
      sortOrder: payload.sortOrder, updatedAt: timestamp,
    };
    return { payload, publicPayload, timestamp };
  };
  if (input.id) {
    await runTransaction(db, async transaction => {
      const [snapshot, publicSnapshot] = await Promise.all([transaction.get(ref), transaction.get(publicRef)]);
      if (!snapshot.exists()) throw new Error('Beverage not found.');
      const previous = snapshot.data() as BeverageItem;
      const stockAvailable = Number(previous.stockAvailable || 0);
      const { payload, publicPayload, timestamp } = buildPayload(stockAvailable, Array.isArray(previous.batches) ? previous.batches : [], Array.isArray(previous.stockAdjustments) ? previous.stockAdjustments : []);
      transaction.update(ref, payload);
      if (publicSnapshot.exists()) transaction.update(publicRef, { ...publicPayload, createdAt: publicSnapshot.data().createdAt ?? timestamp });
      else transaction.set(publicRef, { ...publicPayload, createdAt: timestamp });
    });
  } else {
    const { payload, publicPayload, timestamp } = buildPayload(0, []);
    const batch = writeBatch(db);
    batch.set(ref, { ...payload, createdAt: timestamp });
    batch.set(publicRef, { ...publicPayload, createdAt: timestamp });
    await batch.commit();
  }
}
export async function adjustBeverageStock(restaurantId: string, beverageId: string, input: { direction: 'increase' | 'decrease'; quantity: number; reason: string; purchaseRate?: number }): Promise<void> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 1000000) throw new Error('Enter a valid adjustment quantity.');
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 240) throw new Error('Enter an adjustment reason (3–240 characters).');
  if (input.direction === 'increase' && (!Number.isFinite(input.purchaseRate) || Number(input.purchaseRate) < 0 || Number(input.purchaseRate) > 1000000)) throw new Error('Enter a valid purchase rate for the added stock.');
  const db = dbForOwner();
  const ref = doc(db, tenantPaths.beverageDoc(restaurantId, beverageId));
  const publicRef = doc(db, tenantPaths.beverageMenuDoc(restaurantId, beverageId));
  await runTransaction(db, async transaction => {
    const [snapshot, publicSnapshot] = await Promise.all([transaction.get(ref), transaction.get(publicRef)]);
    if (!snapshot.exists() || !publicSnapshot.exists()) throw new Error('Beverage record not found. Please refresh and try again.');
    const current = snapshot.data() as BeverageItem;
    const batches = [...(Array.isArray(current.batches) ? current.batches : [])].sort((a,b) => a.receivedAt.localeCompare(b.receivedAt));
    const stockAvailable = Number(current.stockAvailable || 0);
    const adjustmentId = doc(collection(db, tenantPaths.beveragesCollection(restaurantId))).id;
    const adjustedAt = new Date().toISOString();
    let nextBatches = batches;
    let nextStock = stockAvailable;
    const costAllocations: Array<{batchId:string;quantity:number;unitCostMinor:number}> = [];
    let purchaseRateMinor: number | null = null;
    if (input.direction === 'increase') {
      purchaseRateMinor = Math.round(Number(input.purchaseRate) * 100);
      if (batches.length >= 500) throw new Error('FIFO batch limit reached. Please contact support before adding more stock.');
      nextBatches = [...batches, { batchId: adjustmentId, receivedAt: adjustedAt, receivedQuantity: input.quantity, remainingQuantity: input.quantity, unitCostMinor: purchaseRateMinor }];
      nextStock += input.quantity;
    } else {
      if (input.quantity > stockAvailable) throw new Error('Only ' + stockAvailable + ' units are available to adjust.');
      let remaining = input.quantity;
      nextBatches = batches.map(batch => {
        if (remaining <= 0 || batch.remainingQuantity <= 0) return batch;
        const consumed = Math.min(remaining, batch.remainingQuantity);
        remaining -= consumed;
        costAllocations.push({ batchId: batch.batchId, quantity: consumed, unitCostMinor: batch.unitCostMinor });
        return { ...batch, remainingQuantity: batch.remainingQuantity - consumed };
      });
      if (remaining !== 0) throw new Error('FIFO batches do not match the current stock balance. Refresh and try again.');
      nextStock -= input.quantity;
    }
    const adjustment = { adjustmentId, adjustedAt, direction: input.direction, quantity: input.quantity, reason, purchaseRateMinor, costAllocations };
    const previousHistory = (current as BeverageItem & {stockAdjustments?: typeof adjustment[]}).stockAdjustments || [];
    transaction.update(ref, { batches: nextBatches, stockAvailable: nextStock, stockAdjustments: [...previousHistory.slice(-199), adjustment], isAvailable: nextStock > 0, updatedAt: serverTimestamp() });
    transaction.update(publicRef, { isAvailable: nextStock > 0, updatedAt: serverTimestamp() });
  });
}
export async function receiveBeverageStock(restaurantId: string, beverageId: string, input: { quantity: number; purchaseRate: number }): Promise<void> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 1000000) throw new Error('Enter a valid received quantity.');
  if (!Number.isFinite(input.purchaseRate) || input.purchaseRate < 0 || input.purchaseRate > 1000000) throw new Error('Enter a valid purchase rate.');
  const db = dbForOwner();
  const ref = doc(db, tenantPaths.beverageDoc(restaurantId, beverageId));
  const publicRef = doc(db, tenantPaths.beverageMenuDoc(restaurantId, beverageId));
  await runTransaction(db, async transaction => {
    const [snapshot, publicSnapshot] = await Promise.all([transaction.get(ref), transaction.get(publicRef)]);
    if (!snapshot.exists() || !publicSnapshot.exists()) throw new Error('Beverage record not found. Please refresh and try again.');
    const current = snapshot.data() as BeverageItem;
    const batches = Array.isArray(current.batches) ? current.batches : [];
    const nextBatch = {
      batchId: doc(collection(db, tenantPaths.beveragesCollection(restaurantId))).id,
      receivedAt: new Date().toISOString(),
      receivedQuantity: input.quantity,
      remainingQuantity: input.quantity,
      unitCostMinor: Math.round(input.purchaseRate * 100),
    };
    const stockAvailable = Number(current.stockAvailable || 0) + input.quantity;
    transaction.update(ref, { batches: [...batches, nextBatch], stockAvailable, stockAdjustments: Array.isArray(current.stockAdjustments) ? current.stockAdjustments : [], isAvailable: true, updatedAt: serverTimestamp() });
    transaction.update(publicRef, { isAvailable: true, updatedAt: serverTimestamp() });
  });
}
export async function saveOwnerTable(restaurantId: string, restaurantSlug: string, input: { id?: string; tableNumber: string; label: string; seatCapacity: number; active: boolean }): Promise<void> {
  const db = dbForOwner();
  const slug = restaurantSlug.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('A valid public restaurant URL slug is required to create a QR route.');
  const ref = input.id ? doc(db, tenantPaths.tableDoc(restaurantId, input.id)) : doc(collection(db, tenantPaths.tablesCollection(restaurantId)));
  const id = ref.id;
  const tableNumber = input.tableNumber.trim();
  const payload = { id, restaurantId, tableNumber, label: input.label.trim(), seatCapacity: input.seatCapacity, active: input.active, qrPath: `/menu/${slug}?table=${encodeURIComponent(tableNumber)}` };
  if (input.id) await updateDoc(ref, payload); else await setDoc(ref, payload);
}

export async function updateOwnerOrderStatus(restaurantId: string, orderId: string, status: Order['status']): Promise<void> {
  await updateDoc(doc(dbForOwner(), tenantPaths.orderDoc(restaurantId, orderId)), { status, updatedAt: serverTimestamp() });
}

export async function modifyOwnerOrderItems(
  restaurantId: string,
  orderId: string,
  items: Array<{ menuItemId: string; quantity: number }>,
  reason: string,
): Promise<void> {
  const services = getFirebaseServices();
  const user = services?.auth.currentUser;
  if (!services || !user) throw new Error('Sign in as a restaurant owner first.');
  const apiUrl = (import.meta.env as ImportMetaEnv & { VITE_AUREVO_ORDER_API_URL?: string }).VITE_AUREVO_ORDER_API_URL?.trim();
  if (!apiUrl) throw new Error('Secure AUREVO Order API is not configured.');
  const appCheck = services.appCheck ?? ensureAppCheckInitialized(services.app);
  if (!appCheck) throw new Error('Firebase App Check is not initialized.');
  const [idToken, appCheckToken] = await Promise.all([user.getIdToken(), getToken(appCheck)]);
  const response = await fetch(`${apiUrl.replace(/\/+$/, '')}/pos/orders/modify`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'X-Firebase-AppCheck': appCheckToken.token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ restaurantId, orderId, items, reason }),
  });
  const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
  if (!response.ok) throw new Error(payload.error?.message || 'Unable to update order items.');
}

export async function createOwnerSupportTicket(restaurantId: string, uid: string, subject: string): Promise<void> {
  const ref = doc(collection(dbForOwner(), 'supportTickets')); await setDoc(ref, { id: ref.id, restaurantId, submittedByUid: uid, subject: subject.trim(), status: 'open', priority: 'normal', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
}


export interface OwnerPosWorkspace {
  tables: Array<Record<string, unknown> & { id: string; tableNumber: string; label?: string; seatCapacity?: number; active?: boolean; occupancyStatus?: string; activeSessionId?: string | null }>;
  sessions: Array<Record<string, unknown> & { id: string; tableId: string; tableNumber: string; status: string; orderIds?: string[]; activeBillId?: string | null }>;
  bills: Array<Record<string, unknown> & { id: string; billNumber: string; tableSessionId: string; totalMinor: number; currency: string; lineItems?: Array<{ name: string; quantity: number; unitPriceMinor: number; amountMinor?: number }> }>;
  orders: Order[];
}

export async function callOwnerPosApi<T = Record<string, unknown>>(
  restaurantId: string,
  path: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const services = getFirebaseServices();
  const user = services?.auth.currentUser;
  if (!services || !user) throw new Error('Sign in as a restaurant owner first.');
  const apiUrl = (import.meta.env as ImportMetaEnv & { VITE_AUREVO_ORDER_API_URL?: string }).VITE_AUREVO_ORDER_API_URL?.trim();
  if (!apiUrl) throw new Error('Secure AUREVO Order API is not configured.');
  const appCheck = services.appCheck ?? ensureAppCheckInitialized(services.app);
  if (!appCheck) throw new Error('Firebase App Check is not initialized.');
  const [idToken, appCheckToken] = await Promise.all([user.getIdToken(), getToken(appCheck)]);
  const response = await fetch(`${apiUrl.replace(/\/+$/, '')}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'X-Firebase-AppCheck': appCheckToken.token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ restaurantId, ...payload }),
  });
  const result = await response.json().catch(() => ({})) as { error?: { message?: string } } & T;
  if (!response.ok) throw new Error(result.error?.message || `AUREVO POS request failed (${response.status}).`);
  return result;
}

export async function loadOwnerPosWorkspace(restaurantId: string): Promise<OwnerPosWorkspace> {
  return callOwnerPosApi<OwnerPosWorkspace>(restaurantId, '/pos/workspace');
}


const OPTIONAL_RESTAURANT_MODULES = ['daily_snacks', 'packaged_inventory', 'expiry_batches'] as const;
export async function saveRestaurantFeatureModules(restaurantId: string, enabledModules: string[]): Promise<void> {
  const allowed = new Set<string>(OPTIONAL_RESTAURANT_MODULES);
  const unique = [...new Set(enabledModules)];
  if (unique.some(module => !allowed.has(module))) throw new Error('Unknown restaurant module selected.');
  await setDoc(doc(dbForOwner(), tenantPaths.featureSettingsDoc(restaurantId)), {
    restaurantId, enabledModules: unique, updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function saveDailySnackRecord(restaurantId: string, dayId: string, payload: Record<string, unknown>): Promise<void> {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(dayId)) throw new Error('Invalid business date.');
  await setDoc(doc(dbForOwner(), 'restaurants/' + restaurantId + '/dailySnackDays/' + dayId), { restaurantId, date: dayId, ...payload, updatedAt: serverTimestamp() }, { merge: true });
}
export async function loadDailySnackRecord(restaurantId: string, dayId: string): Promise<Record<string, unknown> | null> {
  const snap = await getDoc(doc(dbForOwner(), 'restaurants/' + restaurantId + '/dailySnackDays/' + dayId));
  return snap.exists() ? snap.data() : null;
}


export interface PackagedProductRecord { id: string; restaurantId: string; barcode: string; name: string; brand: string; purchaseRateMinor: number; sellingPriceMinor: number; stockQty: number; minStock: number; createdAt?: unknown; updatedAt?: unknown; }
export async function loadPackagedProducts(restaurantId: string): Promise<PackagedProductRecord[]> {
  const snap = await getDocs(query(collection(dbForOwner(), 'restaurants/' + restaurantId + '/packagedProducts'), orderBy('name', 'asc')));
  return snap.docs.map(item => item.data() as PackagedProductRecord);
}
export async function savePackagedProduct(restaurantId: string, product: Omit<PackagedProductRecord, 'restaurantId' | 'createdAt' | 'updatedAt'>): Promise<void> {
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(product.barcode.trim())) throw new Error('Barcode must be 3–64 letters or numbers.');
  if (!product.name.trim() || !Number.isInteger(product.purchaseRateMinor) || !Number.isInteger(product.sellingPriceMinor) || !Number.isInteger(product.stockQty) || !Number.isInteger(product.minStock) || product.purchaseRateMinor < 0 || product.sellingPriceMinor < 0 || product.stockQty < 0 || product.minStock < 0) throw new Error('Enter valid product details and quantities.');
  const db = dbForOwner(); const ref = doc(db, 'restaurants/' + restaurantId + '/packagedProducts/' + product.id); const old = await getDoc(ref);
  if (!old.exists() && product.stockQty !== 0) throw new Error('New packaged products must start with zero stock. Receive opening stock in Expiry & Batches with its expiry date so FIFO remains accurate.');
  await setDoc(ref, { ...product, barcode: product.barcode.trim(), name: product.name.trim(), brand: product.brand.trim(), restaurantId, ...(old.exists() ? {} : { createdAt: serverTimestamp() }), updatedAt: serverTimestamp() }, { merge: true });
}


export interface ExpiryBatchRecord { id: string; restaurantId: string; productId: string; expiryDate: string; receivedQty: number; remainingQty: number; purchaseRateMinor: number; receivedAt?: unknown; createdAt?: unknown; updatedAt?: unknown; }
export async function loadExpiryBatches(restaurantId: string): Promise<ExpiryBatchRecord[]> {
  const products = await loadPackagedProducts(restaurantId);
  const rows = await Promise.all(products.map(async product => {
    const snap = await getDocs(query(collection(dbForOwner(), 'restaurants/' + restaurantId + '/packagedProducts/' + product.id + '/batches'), orderBy('expiryDate', 'asc')));
    return snap.docs.map(item => item.data() as ExpiryBatchRecord);
  }));
  return rows.flat();
}
export async function receivePackagedExpiryBatch(restaurantId: string, productId: string, input: { quantity: number; purchaseRateMinor: number; expiryDate: string }): Promise<void> {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0 || !Number.isInteger(input.purchaseRateMinor) || input.purchaseRateMinor < 0 || !/^\\d{4}-\\d{2}-\\d{2}$/.test(input.expiryDate)) throw new Error('Enter a valid quantity, purchase rate and expiry date.');
  const db = dbForOwner();
  const productRef = doc(db, 'restaurants/' + restaurantId + '/packagedProducts/' + productId);
  const batchRef = doc(collection(db, 'restaurants/' + restaurantId + '/packagedProducts/' + productId + '/batches'));
  await runTransaction(db, async transaction => {
    const productSnap = await transaction.get(productRef);
    if (!productSnap.exists()) throw new Error('Packaged product not found.');
    const product = productSnap.data();
    transaction.set(batchRef, { id: batchRef.id, restaurantId, productId, expiryDate: input.expiryDate, receivedQty: input.quantity, remainingQty: input.quantity, purchaseRateMinor: input.purchaseRateMinor, receivedAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    transaction.update(productRef, { stockQty: Number(product.stockQty || 0) + input.quantity, purchaseRateMinor: input.purchaseRateMinor, updatedAt: serverTimestamp() });
  });
}
export async function consumePackagedStockFifo(restaurantId: string, productId: string, quantity = 1): Promise<void> {
  if (!Number.isInteger(quantity) || quantity <= 0) throw new Error('Quantity must be greater than zero.');
  const db = dbForOwner();
  const productRef = doc(db, 'restaurants/' + restaurantId + '/packagedProducts/' + productId);
  const batchesQuery = query(collection(db, 'restaurants/' + restaurantId + '/packagedProducts/' + productId + '/batches'), orderBy('expiryDate', 'asc'));
  const batchRefs = (await getDocs(batchesQuery)).docs.map(item => item.ref);
  await runTransaction(db, async transaction => {
    const productSnap = await transaction.get(productRef);
    if (!productSnap.exists()) throw new Error('Packaged product not found.');
    const product = productSnap.data();
    const batchSnapshots = await Promise.all(batchRefs.map(ref => transaction.get(ref)));
    if (Number(product.stockQty || 0) < quantity) throw new Error('Insufficient packaged stock.');
    const available = batchSnapshots.filter(item => item.exists() && Number(item.data()?.remainingQty || 0) > 0);
    const total = available.reduce((sum, item) => sum + Number(item.data()?.remainingQty || 0), 0);
    if (total < quantity) throw new Error('Some stock has no expiry batch. Register its opening batch before FIFO deduction.');
    let remaining = quantity;
    for (const batch of available) {
      if (!remaining) break;
      const data = batch.data();
      if (!data) continue;
      const current = Number(data.remainingQty || 0);
      const used = Math.min(current, remaining);
      transaction.update(batch.ref, { remainingQty: current - used, updatedAt: serverTimestamp() });
      remaining -= used;
    }
    transaction.update(productRef, { stockQty: Number(product.stockQty) - quantity, updatedAt: serverTimestamp() });
  });
}


export interface PosAuditLogRecord {
  id: string; action: string; entityType: string; entityId: string; actorUid: string; summary: string;
  metadata?: Record<string, unknown>;
  createdAt?: { toDate?: () => Date } | Date | string;
}
export async function loadPosAuditLogs(restaurantId: string): Promise<PosAuditLogRecord[]> {
  const snap = await getDocs(query(
    collection(dbForOwner(), 'restaurants/' + restaurantId + '/posAuditLogs'),
    orderBy('createdAt', 'desc'),
    limit(100)
  ));
  return snap.docs.map(item => item.data() as PosAuditLogRecord);
}


/** Uploads a restaurant-owned logo to its tenant-isolated public branding path. */
export async function uploadOwnerLogo(restaurantId: string, file: File): Promise<string> {
  if (!/^[-a-zA-Z0-9_]{1,128}$/.test(restaurantId)) throw new Error('Invalid restaurant workspace.');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Logo must be PNG, JPG or WebP.');
  if (file.size < 1 || file.size > 3 * 1024 * 1024) throw new Error('Choose an image smaller than 3 MB.');
  if (!getFirebaseServices()?.auth.currentUser) throw new Error('Sign in as a restaurant owner first.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    let width = Math.max(1, Math.round(bitmap.width * scale));
    let height = Math.max(1, Math.round(bitmap.height * scale));
    for (let attempt = 0; attempt < 12; attempt += 1) {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Your browser cannot process this logo image.');
      context.clearRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      for (const quality of [0.86, 0.76, 0.66, 0.56, 0.46]) {
        const dataUrl = canvas.toDataURL('image/webp', quality);
        if (dataUrl.startsWith('data:image/webp;base64,') && dataUrl.length <= 110000) return dataUrl;
      }
      width = Math.max(96, Math.round(width * 0.8));
      height = Math.max(96, Math.round(height * 0.8));
    }
    throw new Error('Logo could not be compressed below 80 KB. Please choose a simpler image.');
  } finally {
    bitmap.close();
  }
}
