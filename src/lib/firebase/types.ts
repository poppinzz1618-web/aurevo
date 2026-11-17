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
  name: string;
  description: string;
  /** Stored in minor currency units (e.g. cents) to avoid floating-point drift */
  priceMinor: number;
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
  name: string;
  unitPriceMinor: number;
  quantity: number;
  notes?: string;
}

export interface Order {
  id: string;
  restaurantId: string;
  tableNumber: string;
  status: OrderStatus;
  items: OrderLineItem[];
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  /** Always `false` on client-submitted orders until verified server-side */
  pricingVerified: boolean;
  customerNotes?: string;
  /** Optional Firebase Auth UID (e.g. anonymous diner session) bound to request.auth.uid */
  customerUid?: string;
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface CreateOrderPayload {
  id: string;
  restaurantId: string;
  tableNumber: string;
  status: 'pending';
  items: OrderLineItem[];
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  pricingVerified: false;
  customerNotes?: string;
  customerUid?: string;
  createdAt: FirestoreWriteTimestamp;
  updatedAt: FirestoreWriteTimestamp;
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
  role: UserRole | null;
  restaurantId: string | null;
}
