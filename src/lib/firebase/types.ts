import type { FieldValue, Timestamp } from 'firebase/firestore';

/**
 * AUREVO Multi-Tenant SaaS Domain & Firestore Data Model
 *
 * Every restaurant tenant owns an isolated document subtree under
 * `restaurants/{restaurantId}/...` enforced by Firebase Auth custom claims
 * and Cloud Firestore Security Rules.
 */

export type FirestoreTimestamp = Timestamp;
export type FirestoreWriteTimestamp = Timestamp | FieldValue;

export type UserRole = 'restaurant_owner' | 'super_admin';

export type RestaurantStatus = 'pending_approval' | 'active' | 'suspended';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'cancelled';

export type SubscriptionPlanId = 'starter' | 'growth' | 'enterprise';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'cancelled';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  /** Required for restaurant_owner accounts; null for super_admin accounts */
  restaurantId: string | null;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface RestaurantProfile {
  id: string;
  /** Unique URL-safe identifier used for /menu/:slug */
  slug: string;
  name: string;
  description: string;
  ownerUid: string;
  status: RestaurantStatus;
  menuPublished: boolean;
  currency: string;
  timezone: string;
  logoUrl: string | null;
  coverImageUrl: string | null;
  address: string;
  phone: string;
  openingHours: string;
  /** Optional legal billing identity fields; absent on older tenants until configured. */
  legalName?: string;
  gstin?: string;
  fssaiLicenseNumber?: string;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface RestaurantSlugIndex {
  slug: string;
  restaurantId: string;
  active: boolean;
}

export interface MenuCategory {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  sortOrder: number;
  isVisible: boolean;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  itemType?: 'menu' | 'beverage';
  name: string;
  description: string;
  /** Stored in minor currency units (e.g. cents) to avoid floating-point drift */
  priceMinor: number;
  /** Optional purchase cost per item in minor currency units; null means not configured. */
  purchaseCostMinor?: number | null;
  /** Optional packaged SKU deducted when this menu item is ordered. */
  packagedProductId?: string | null;
  packagedStockPerMenuUnit?: number | null;
  currency: string;
  imageUrl: string | null;
  isAvailable: boolean;
  /** Controls whether the item itself is published on the public menu */
  isPublished: boolean;
  /** Mirrors parent category's `isVisible` flag so public list queries cannot bypass hidden categories */
  categoryVisible: boolean;
  dietaryTags: string[];
  sortOrder: number;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface BeverageStockBatch {
  batchId: string;
  receivedAt: string;
  receivedQuantity: number;
  remainingQuantity: number;
  unitCostMinor: number;
}
export interface BeverageMenuItem {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  priceMinor: number;
  currency: string;
  imageUrl: string | null;
  isPublished: boolean;
  isAvailable: boolean;
  sortOrder: number;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}
export interface BeverageItem {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  priceMinor: number;
  currency: string;
  imageUrl: string | null;
  isPublished: boolean;
  isAvailable: boolean;
  stockAvailable: number;
  batches: BeverageStockBatch[];
  stockAdjustments?: Array<{ adjustmentId: string; adjustedAt: string; direction: 'increase' | 'decrease'; quantity: number; reason: string; purchaseRateMinor: number | null; costAllocations: Array<{ batchId: string; quantity: number; unitCostMinor: number }> }>;
  sortOrder: number;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}
export interface DiningTable {
  id: string;
  restaurantId: string;
  tableNumber: string;
  label: string;
  seatCapacity: number;
  active: boolean;
  qrPath: string;
}

export interface OrderLineItem {
  menuItemId: string;
  itemType?: 'menu' | 'beverage';
  categoryId?: string;
  name: string;
  unitPriceMinor: number;
  /** Purchase cost snapshot captured when the order is accepted. */
  unitCostMinor?: number | null;
  costTotalMinor?: number;
  costAllocations?: Array<{ batchId: string; quantity: number; unitCostMinor: number }>;
  /** FIFO cost snapshot for underlying packaged-product units consumed by this menu line. */
  packagedCostAllocations?: Array<{ batchId: string; quantity: number; unitCostMinor: number }>;
  quantity: number;
  notes?: string;
}

export interface Order {
  id: string;
  restaurantId: string;
  tableNumber: string;
  tableId?: string;
  tableSessionId?: string;
  roundNumber?: number;
  billId?: string | null;
  status: OrderStatus;
  items: OrderLineItem[];
  /** Immutable first-accepted item snapshot retained for cancellation reporting. */
  originalItems?: OrderLineItem[];
  itemCancellations?: Array<{
    menuItemId: string;
    name: string;
    cancelledQuantity: number;
    unitPriceMinor: number;
    amountMinor: number;
    reason: string;
    cancelledByUid: string;
    cancelledAt: FirestoreTimestamp;
  }>;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  /** Set exclusively server-side (`true`) by the `createVerifiedOrder` Cloud Function */
  pricingVerified: boolean;
  customerNotes?: string;
  /** Firebase Auth UID of the authenticated customer who placed the order */
  customerUid: string;
  idempotencyKey?: string;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface OrderRequestLineItem {
  menuItemId: string;
  itemType?: 'menu' | 'beverage';
  quantity: number;
  notes?: string;
}

export interface CreateVerifiedOrderRequest {
  restaurantId: string;
  tableNumber: string;
  items: OrderRequestLineItem[];
  customerNotes?: string;
  idempotencyKey?: string;
}

export interface CreateVerifiedOrderResponse {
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

export interface RestaurantSubscription {
  restaurantId: string;
  planId: SubscriptionPlanId;
  status: SubscriptionStatus;
  monthlyPriceMinor: number;
  currency: string;
  currentPeriodStart: FirestoreTimestamp;
  currentPeriodEnd: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface SupportTicket {
  id: string;
  restaurantId: string;
  submittedByUid: string;
  subject: string;
  status: 'open' | 'in_progress' | 'resolved';
  priority: 'normal' | 'high' | 'urgent';
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface PlatformSettings {
  id: string;
  allowSelfServiceOnboarding: boolean;
  requireManualRestaurantApproval: boolean;
  defaultCurrency: string;
  supportEmail: string;
  updatedAt: FirestoreTimestamp;
}

export interface AuthSession {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  providerIds: string[];
  role: UserRole | null;
  restaurantId: string | null;
}
