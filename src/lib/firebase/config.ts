import type { FirebaseOptions } from 'firebase/app';

export interface FirebaseEnvKeyStatus {
  envKey: string;
  required: boolean;
  present: boolean;
  description: string;
}

export interface FirebaseConfigStatus {
  isConfigured: boolean;
  functionsRegion: string;
  useEmulators: boolean;
  emulatorHost: string | null;
  authEmulatorPort: number | null;
  firestoreEmulatorPort: number | null;
  functionsEmulatorPort: number | null;
  storageEmulatorPort: number | null;
  envChecks: FirebaseEnvKeyStatus[];
  missingRequiredKeys: string[];
}

export type FirebaseEnvSource = Partial<Record<keyof ImportMetaEnv, string | undefined>>;

const ENV_SPEC: Array<{
  envKey: keyof ImportMetaEnv;
  required: boolean;
  description: string;
}> = [
  {
    envKey: 'VITE_FIREBASE_API_KEY',
    required: true,
    description: 'Firebase Web API key (public web app identifier)',
  },
  {
    envKey: 'VITE_FIREBASE_AUTH_DOMAIN',
    required: true,
    description: 'Firebase Authentication handler domain',
  },
  {
    envKey: 'VITE_FIREBASE_PROJECT_ID',
    required: true,
    description: 'Cloud Firestore & Firebase project identifier',
  },
  {
    envKey: 'VITE_FIREBASE_STORAGE_BUCKET',
    required: true,
    description: 'Cloud Storage bucket for restaurant menu photography',
  },
  {
    envKey: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
    required: true,
    description: 'Firebase project sender identifier',
  },
  {
    envKey: 'VITE_FIREBASE_APP_ID',
    required: true,
    description: 'Registered Firebase Web App ID',
  },
  {
    envKey: 'VITE_FIREBASE_MEASUREMENT_ID',
    required: false,
    description: 'Optional Google Analytics measurement ID (disabled by default)',
  },
];

function readEnvValue(
  key: keyof ImportMetaEnv,
  envSource?: FirebaseEnvSource
): string {
  const source = envSource ?? (typeof import.meta !== 'undefined' ? import.meta.env : undefined);
  const raw = source?.[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

function isUsableEnvValue(val: string): boolean {
  return (
    val.length > 0 &&
    !val.startsWith('YOUR_') &&
    !val.startsWith('MY_')
  );
}

function parseEmulatorPort(
  key: keyof ImportMetaEnv,
  fallback: number,
  envSource?: FirebaseEnvSource
): number {
  const raw = readEnvValue(key, envSource);
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : fallback;
}

/**
 * Evaluates Firebase environment readiness without exposing any raw key values.
 *
 * - `VITE_FIREBASE_MEASUREMENT_ID` is strictly optional (Analytics disabled).
 * - Emulator host and port settings are neither required nor evaluated unless
 *   `VITE_FIREBASE_USE_EMULATORS` is explicitly `"true"`.
 */
export function getFirebaseConfigStatus(
  envSource?: FirebaseEnvSource
): FirebaseConfigStatus {
  const envChecks: FirebaseEnvKeyStatus[] = ENV_SPEC.map((item) => {
    const val = readEnvValue(item.envKey, envSource);
    return {
      envKey: String(item.envKey),
      required: item.required,
      present: isUsableEnvValue(val),
      description: item.description,
    };
  });

  const missingRequiredKeys = envChecks
    .filter((entry) => entry.required && !entry.present)
    .map((entry) => entry.envKey);

  const useEmulators =
    readEnvValue('VITE_FIREBASE_USE_EMULATORS', envSource).toLowerCase() === 'true';
  const functionsRegion =
    readEnvValue('VITE_FIREBASE_FUNCTIONS_REGION', envSource) || 'asia-south1';

  return {
    isConfigured: missingRequiredKeys.length === 0,
    functionsRegion,
    useEmulators,
    emulatorHost: useEmulators
      ? readEnvValue('VITE_FIREBASE_EMULATOR_HOST', envSource) || '127.0.0.1'
      : null,
    authEmulatorPort: useEmulators
      ? parseEmulatorPort('VITE_FIREBASE_AUTH_EMULATOR_PORT', 9099, envSource)
      : null,
    firestoreEmulatorPort: useEmulators
      ? parseEmulatorPort('VITE_FIREBASE_FIRESTORE_EMULATOR_PORT', 8080, envSource)
      : null,
    functionsEmulatorPort: useEmulators
      ? parseEmulatorPort('VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT', 5001, envSource)
      : null,
    storageEmulatorPort: useEmulators
      ? parseEmulatorPort('VITE_FIREBASE_STORAGE_EMULATOR_PORT', 9199, envSource)
      : null,
    envChecks,
    missingRequiredKeys,
  };
}

/**
 * Returns FirebaseOptions only when all required Vite environment variables
 * have been provided. Never falls back to hardcoded credentials.
 * `measurementId` is omitted when `VITE_FIREBASE_MEASUREMENT_ID` is unset.
 */
export function getFirebaseOptions(
  envSource?: FirebaseEnvSource
): FirebaseOptions | null {
  const status = getFirebaseConfigStatus(envSource);
  if (!status.isConfigured) {
    return null;
  }

  const measurementId = readEnvValue('VITE_FIREBASE_MEASUREMENT_ID', envSource);

  return {
    apiKey: readEnvValue('VITE_FIREBASE_API_KEY', envSource),
    authDomain: readEnvValue('VITE_FIREBASE_AUTH_DOMAIN', envSource),
    projectId: readEnvValue('VITE_FIREBASE_PROJECT_ID', envSource),
    storageBucket: readEnvValue('VITE_FIREBASE_STORAGE_BUCKET', envSource),
    messagingSenderId: readEnvValue('VITE_FIREBASE_MESSAGING_SENDER_ID', envSource),
    appId: readEnvValue('VITE_FIREBASE_APP_ID', envSource),
    ...(isUsableEnvValue(measurementId) ? { measurementId } : {}),
  };
}
