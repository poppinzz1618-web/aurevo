import {
  collection, doc, getDoc, getDocs, query, orderBy, runTransaction,
  serverTimestamp, setDoc, updateDoc, Timestamp,
} from 'firebase/firestore';
import { getFirebaseServices } from './app';
import { normalizeRestaurantSlug, tenantPaths } from './paths';
import type { PlatformSettings, RestaurantProfile, RestaurantSubscription, SupportTicket } from './types';

export interface AdminRestaurant extends RestaurantProfile {}
export interface AdminWorkspaceData {
  restaurants: AdminRestaurant[];
  subscriptions: RestaurantSubscription[];
  tickets: SupportTicket[];
  featureModules: Record<string, string[]>;
  settings: PlatformSettings | null;
}

function services() {
  const value = getFirebaseServices();
  if (!value) throw new Error('Firebase is not configured for this deployment.');
  return value;
}

export async function loadSuperAdminWorkspace(): Promise<AdminWorkspaceData> {
  const { db } = services();
  const [restaurantSnap, ticketSnap, settingsSnap] = await Promise.all([
    getDocs(query(collection(db, 'restaurants'), orderBy('createdAt', 'desc'))),
    getDocs(query(collection(db, 'supportTickets'), orderBy('updatedAt', 'desc'))),
    getDoc(doc(db, tenantPaths.platformSettingsDoc('global'))),
  ]);
  const restaurants = restaurantSnap.docs.map((entry) => ({
    id: entry.id, ...(entry.data() as Omit<RestaurantProfile, 'id'>),
  }));
  const [subscriptionResults, featureSettingsResults] = await Promise.all([
    Promise.all(restaurants.map((restaurant) => getDoc(doc(db, tenantPaths.subscriptionDoc(restaurant.id))))),
    Promise.all(restaurants.map((restaurant) => getDoc(doc(db, tenantPaths.featureSettingsDoc(restaurant.id))))),
  ]);
  const subscriptions = subscriptionResults.flatMap((entry) => entry.exists()
    ? [entry.data() as RestaurantSubscription] : []);
  const tickets = ticketSnap.docs.map((entry) => ({
    id: entry.id, ...(entry.data() as Omit<SupportTicket, 'id'>),
  }));
  const featureModules = Object.fromEntries(restaurants.map((restaurant, index) => {
    const snapshot = featureSettingsResults[index];
    const enabled = snapshot?.exists() ? snapshot.data().enabledModules : [];
    return [restaurant.id, Array.isArray(enabled) ? enabled.filter((value: unknown) => typeof value === 'string') : []];
  }));
  return {
    restaurants, subscriptions, tickets, featureModules,
    settings: settingsSnap.exists()
      ? ({ id: settingsSnap.id, ...settingsSnap.data() } as PlatformSettings)
      : null,
  };
}

export async function createRestaurantTenant(input: {
  id: string; slug: string; name: string; ownerUid: string; emailNote?: string;
  address?: string; phone?: string; description?: string;
}): Promise<void> {
  const { db } = services();
  const id = input.id.trim();
  const slug = normalizeRestaurantSlug(input.slug);
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error('Restaurant ID must use letters, numbers, _ or - (max 128).');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input.ownerUid.trim())) throw new Error('Enter the existing Firebase Auth UID of the restaurant owner.');
  if (slug.length < 2 || slug.length > 80) throw new Error('Slug must be 2–80 characters.');
  const restaurantRef = doc(db, tenantPaths.restaurantDoc(id));
  const slugRef = doc(db, tenantPaths.slugDoc(slug));
  await runTransaction(db, async (tx) => {
    const [restaurantSnap, slugSnap] = await Promise.all([tx.get(restaurantRef), tx.get(slugRef)]);
    if (restaurantSnap.exists()) throw new Error('This Restaurant ID already exists.');
    if (slugSnap.exists()) throw new Error('This public URL slug is already taken.');
    const now = serverTimestamp();
    tx.set(restaurantRef, {
      id, slug, name: input.name.trim(), description: input.description?.trim() ?? '',
      ownerUid: input.ownerUid.trim(), status: 'pending_approval',
      menuPublished: false, currency: 'INR', timezone: 'Asia/Kolkata',
      logoUrl: null, coverImageUrl: null, address: input.address?.trim() ?? '',
      phone: input.phone?.trim() ?? '', openingHours: '',
      createdAt: now, updatedAt: now,
    });
    tx.set(slugRef, { slug, restaurantId: id, active: false });
  });
}

export async function setRestaurantStatus(
  restaurant: AdminRestaurant,
  status: RestaurantProfile['status']
): Promise<void> {
  const { db } = services();
  const restaurantRef = doc(db, tenantPaths.restaurantDoc(restaurant.id));
  const slugRef = doc(db, tenantPaths.slugDoc(restaurant.slug));
  await runTransaction(db, async (tx) => {
    const current = await tx.get(restaurantRef);
    if (!current.exists()) throw new Error('Restaurant record no longer exists.');
    const data = current.data() as Omit<RestaurantProfile, 'id'>;
    const now = serverTimestamp();
    tx.update(restaurantRef, { status, updatedAt: now });
    tx.set(slugRef, {
      slug: data.slug, restaurantId: restaurant.id,
      active: status === 'active' && data.menuPublished === true,
    });
  });
}

export async function setRestaurantMenuPublished(
  restaurant: AdminRestaurant, menuPublished: boolean
): Promise<void> {
  const { db } = services();
  const restaurantRef = doc(db, tenantPaths.restaurantDoc(restaurant.id));
  const slugRef = doc(db, tenantPaths.slugDoc(restaurant.slug));
  await runTransaction(db, async (tx) => {
    const current = await tx.get(restaurantRef);
    if (!current.exists()) throw new Error('Restaurant record no longer exists.');
    const data = current.data() as Omit<RestaurantProfile, 'id'>;
    tx.update(restaurantRef, { menuPublished, updatedAt: serverTimestamp() });
    tx.set(slugRef, {
      slug: data.slug, restaurantId: restaurant.id,
      active: data.status === 'active' && menuPublished,
    });
  });
}

export async function savePlatformSettings(input: Omit<PlatformSettings, 'id' | 'updatedAt'>): Promise<void> {
  const { db } = services();
  await setDoc(doc(db, tenantPaths.platformSettingsDoc('global')), {
    id: 'global', ...input, updatedAt: serverTimestamp(),
  });
}

export async function updateSupportTicket(
  ticketId: string, status: SupportTicket['status'], priority: SupportTicket['priority']
): Promise<void> {
  const { db } = services();
  await updateDoc(doc(db, tenantPaths.supportTicketDoc(ticketId)), {
    status, priority, updatedAt: serverTimestamp(),
  });
}

export async function saveRestaurantSubscription(input: {
  restaurantId: string; planId: RestaurantSubscription['planId'];
  status: RestaurantSubscription['status']; monthlyPriceMinor: number;
}): Promise<void> {
  const { db } = services();
  if (!Number.isInteger(input.monthlyPriceMinor) || input.monthlyPriceMinor < 0 || input.monthlyPriceMinor > 10000000) {
    throw new Error('Monthly price must be a valid INR amount.');
  }
  const ref = doc(db, tenantPaths.subscriptionDoc(input.restaurantId));
  const existing = await getDoc(ref);
  const now = Timestamp.now();
  const periodEnd = Timestamp.fromDate(new Date(now.toDate().getTime() + 30 * 24 * 60 * 60 * 1000));
  const payload = {
    restaurantId: input.restaurantId, planId: input.planId, status: input.status,
    monthlyPriceMinor: input.monthlyPriceMinor, currency: 'INR',
    currentPeriodStart: now, currentPeriodEnd: periodEnd, updatedAt: serverTimestamp(),
  };
  if (existing.exists()) await updateDoc(ref, payload);
  else await setDoc(ref, payload);
}


export async function saveTenantFeatureModules(restaurantId: string, enabledModules: string[]): Promise<void> {
  const allowed = new Set(['daily_snacks', 'packaged_inventory', 'expiry_batches']);
  const unique = [...new Set(enabledModules)];
  if (unique.some(module => !allowed.has(module))) throw new Error('Unknown restaurant module selected.');
  const { db } = services();
  await setDoc(doc(db, tenantPaths.featureSettingsDoc(restaurantId)), {
    restaurantId, enabledModules: unique, updatedAt: serverTimestamp(),
  }, { merge: true });
}
