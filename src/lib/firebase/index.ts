export {
  ensureAppCheckInitialized,
  getFirebaseServices,
  initializeFirebase,
  verifyFirebaseInitialization,
  type AppCheckInitAdapter,
  type FirebaseInitializationStatus,
  type FirebaseServices,
} from './app';
export {
  getAppCheckConfig,
  getFirebaseConfigStatus,
  getFirebaseOptions,
  type FirebaseAppCheckConfig,
  type FirebaseConfigStatus,
  type FirebaseEnvKeyStatus,
  type FirebaseEnvSource,
} from './config';
export {
  requestPasswordReset,
  signInWithRole,
  signOutSession,
  subscribeToAuthSession,
  type AuthResult,
} from './auth';
export {
  fetchPublishedMenuBySlug,
  submitCustomerOrder,
  type FirestoreResult,
  type PublishedMenuPayload,
  type SubmitCustomerOrderInput,
} from './firestore';
export {
  mapFirebaseError,
  type AurevoFirebaseErrorCode,
  type AurevoServiceError,
} from './errors';
export {
  assertValidFirestoreId,
  FIRESTORE_COLLECTIONS,
  normalizeRestaurantSlug,
  tenantPaths,
} from './paths';
export type {
  AuthSession,
  CreateVerifiedOrderRequest,
  CreateVerifiedOrderResponse,
  DiningTable,
  FirestoreTimestamp,
  FirestoreWriteTimestamp,
  MenuCategory,
  MenuItem,
  Order,
  OrderLineItem,
  OrderRequestLineItem,
  OrderStatus,
  PlatformSettings,
  RestaurantProfile,
  RestaurantSlugIndex,
  RestaurantStatus,
  RestaurantSubscription,
  SubscriptionPlanId,
  SubscriptionStatus,
  SupportTicket,
  UserProfile,
  UserRole,
} from './types';
