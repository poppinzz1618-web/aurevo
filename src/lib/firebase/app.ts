import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
  type AppCheckOptions,
} from 'firebase/app-check';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  type Functions,
} from 'firebase/functions';
import {
  connectStorageEmulator,
  getStorage,
  type FirebaseStorage,
} from 'firebase/storage';
import {
  getAppCheckConfig,
  getFirebaseConfigStatus,
  getFirebaseOptions,
  type FirebaseEnvSource,
} from './config';

export interface FirebaseServices {
  app: FirebaseApp;
  appCheck: AppCheck | null;
  auth: Auth;
  db: Firestore;
  functions: Functions;
  storage: FirebaseStorage | null;
}

export interface FirebaseInitializationStatus {
  configured: boolean;
  appInitialized: boolean;
  appCheckConfigured: boolean;
  appCheckInitialized: boolean;
  authInitialized: boolean;
  firestoreInitialized: boolean;
  emulatorsConnected: boolean;
  missingRequiredKeys: string[];
  error: string | null;
}

export interface AppCheckInitAdapter {
  isBrowser?: boolean;
  debugTarget?: Record<string, unknown>;
  createProvider?: (siteKey: string) => AppCheckOptions['provider'];
  initAppCheck?: (app: FirebaseApp, options: AppCheckOptions) => AppCheck;
}

let cachedServices: FirebaseServices | null = null;
let cachedAppCheck: AppCheck | null = null;
let appCheckInitAttempted = false;
let emulatorsConnected = false;
let lastInitError: string | null = null;

/**
 * Initializes Firebase App Check exactly once using ReCaptchaEnterpriseProvider
 * and automatic token refresh before protected Cloud Functions are called.
 *
 * - Never falls back to hardcoded fake reCAPTCHA keys.
 * - Sets FIREBASE_APPCHECK_DEBUG_TOKEN only in non-production emulator mode.
 */
export function ensureAppCheckInitialized(
  app: FirebaseApp,
  envSource?: FirebaseEnvSource,
  adapter?: AppCheckInitAdapter
): AppCheck | null {
  if (appCheckInitAttempted && !adapter) {
    return cachedAppCheck;
  }

  const appCheckConfig = getAppCheckConfig(envSource);
  if (!appCheckConfig.siteKey) {
    if (!adapter) {
      appCheckInitAttempted = true;
    }
    return null;
  }

  const isBrowser = adapter?.isBrowser ?? typeof window !== 'undefined';
  if (!isBrowser) {
    return null;
  }

  if (appCheckConfig.debugToken !== null) {
    const debugTarget =
      adapter?.debugTarget ?? (globalThis as Record<string, unknown>);
    debugTarget.FIREBASE_APPCHECK_DEBUG_TOKEN = appCheckConfig.debugToken;
  }

  const createProvider =
    adapter?.createProvider ??
    ((siteKey: string) => new ReCaptchaEnterpriseProvider(siteKey));
  const initAppCheck = adapter?.initAppCheck ?? initializeAppCheck;

  const instance = initAppCheck(app, {
    provider: createProvider(appCheckConfig.siteKey),
    isTokenAutoRefreshEnabled: true,
  });

  if (!adapter) {
    cachedAppCheck = instance;
    appCheckInitAttempted = true;
  }
  return instance;
}

/**
 * Initializes (or returns the cached) FirebaseApp, Firebase App Check,
 * Firebase Authentication, Cloud Firestore, Cloud Functions, and Cloud Storage
 * services using Vite environment variables.
 *
 * Returns `null` cleanly when required Firebase environment variables are unset.
 */
export function getFirebaseServices(
  envSource?: FirebaseEnvSource
): FirebaseServices | null {
  if (cachedServices && !envSource) {
    return cachedServices;
  }

  const options = getFirebaseOptions(envSource);
  if (!options) {
    return null;
  }

  try {
    const existingApps = getApps();
    const app = existingApps.length > 0 ? existingApps[0] : initializeApp(options);
    const status = getFirebaseConfigStatus(envSource);

    // Initialize App Check prior to creating Cloud Functions / Auth / Firestore consumers.
    const appCheck = ensureAppCheckInitialized(app, envSource);
    const auth = getAuth(app);
    const db = getFirestore(app);
    const functions = getFunctions(app, status.functionsRegion);
    const storage = options.storageBucket ? getStorage(app) : null;

    if (status.useEmulators && !emulatorsConnected) {
      if (status.emulatorHost && status.authEmulatorPort) {
        connectAuthEmulator(
          auth,
          `http://${status.emulatorHost}:${status.authEmulatorPort}`,
          { disableWarnings: true }
        );
      }
      if (status.emulatorHost && status.firestoreEmulatorPort) {
        connectFirestoreEmulator(db, status.emulatorHost, status.firestoreEmulatorPort);
      }
      if (status.emulatorHost && status.functionsEmulatorPort) {
        connectFunctionsEmulator(
          functions,
          status.emulatorHost,
          status.functionsEmulatorPort
        );
      }
      if (storage && status.emulatorHost && status.storageEmulatorPort) {
        connectStorageEmulator(storage, status.emulatorHost, status.storageEmulatorPort);
      }
      emulatorsConnected = true;
    }

    lastInitError = null;
    const services: FirebaseServices = { app, appCheck, auth, db, functions, storage };
    if (!envSource) {
      cachedServices = services;
    }
    return services;
  } catch (error) {
    lastInitError =
      error instanceof Error ? error.message : 'Failed to initialize Firebase services.';
    return null;
  }
}

/**
 * Eagerly initializes Firebase on application startup and verifies
 * FirebaseApp, App Check, Firebase Authentication, and Cloud Firestore instances.
 */
export function initializeFirebase(
  envSource?: FirebaseEnvSource
): FirebaseInitializationStatus {
  const configStatus = getFirebaseConfigStatus(envSource);
  if (!configStatus.isConfigured) {
    return {
      configured: false,
      appInitialized: false,
      appCheckConfigured: configStatus.appCheckConfigured,
      appCheckInitialized: false,
      authInitialized: false,
      firestoreInitialized: false,
      emulatorsConnected: false,
      missingRequiredKeys: configStatus.missingRequiredKeys,
      error: null,
    };
  }

  const services = getFirebaseServices(envSource);
  if (!services) {
    return {
      configured: true,
      appInitialized: false,
      appCheckConfigured: configStatus.appCheckConfigured,
      appCheckInitialized: false,
      authInitialized: false,
      firestoreInitialized: false,
      emulatorsConnected,
      missingRequiredKeys: [],
      error: lastInitError ?? 'Firebase initialization failed.',
    };
  }

  const appInitialized = Boolean(services.app);
  const appCheckInitialized = Boolean(services.appCheck && services.appCheck.app === services.app);
  const authInitialized = Boolean(services.auth && services.auth.app === services.app);
  const firestoreInitialized = Boolean(
    services.db && services.db.app === services.app && services.db.type === 'firestore'
  );

  return {
    configured: true,
    appInitialized,
    appCheckConfigured: configStatus.appCheckConfigured,
    appCheckInitialized,
    authInitialized,
    firestoreInitialized,
    emulatorsConnected,
    missingRequiredKeys: [],
    error: null,
  };
}

export function verifyFirebaseInitialization(
  envSource?: FirebaseEnvSource
): FirebaseInitializationStatus {
  return initializeFirebase(envSource);
}
