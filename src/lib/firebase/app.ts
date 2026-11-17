import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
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
  getFirebaseConfigStatus,
  getFirebaseOptions,
  type FirebaseEnvSource,
} from './config';

export interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  functions: Functions;
  storage: FirebaseStorage | null;
}

export interface FirebaseInitializationStatus {
  configured: boolean;
  appInitialized: boolean;
  authInitialized: boolean;
  firestoreInitialized: boolean;
  emulatorsConnected: boolean;
  missingRequiredKeys: string[];
  error: string | null;
}

let cachedServices: FirebaseServices | null = null;
let emulatorsConnected = false;
let lastInitError: string | null = null;

/**
 * Initializes (or returns the cached) FirebaseApp, Firebase Authentication,
 * Cloud Firestore, and Cloud Storage services using Vite environment variables.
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
    const auth = getAuth(app);
    const db = getFirestore(app);
    const status = getFirebaseConfigStatus(envSource);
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
    const services: FirebaseServices = { app, auth, db, functions, storage };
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
 * FirebaseApp, Firebase Authentication, and Cloud Firestore instances.
 */
export function initializeFirebase(
  envSource?: FirebaseEnvSource
): FirebaseInitializationStatus {
  const configStatus = getFirebaseConfigStatus(envSource);
  if (!configStatus.isConfigured) {
    return {
      configured: false,
      appInitialized: false,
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
      authInitialized: false,
      firestoreInitialized: false,
      emulatorsConnected,
      missingRequiredKeys: [],
      error: lastInitError ?? 'Firebase initialization failed.',
    };
  }

  const appInitialized = Boolean(services.app);
  const authInitialized = Boolean(services.auth && services.auth.app === services.app);
  const firestoreInitialized = Boolean(
    services.db && services.db.app === services.app && services.db.type === 'firestore'
  );

  return {
    configured: true,
    appInitialized,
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
