import { describe, expect, it, vi } from 'vitest';
import type { FirebaseApp } from 'firebase/app';
import {
  ReCaptchaEnterpriseProvider,
  type AppCheck,
  type AppCheckOptions,
} from 'firebase/app-check';
import {
  ensureAppCheckInitialized,
  getAppCheckConfig,
  getFirebaseConfigStatus,
  type FirebaseEnvSource,
} from '../src/lib/firebase';

const BASE_ENV: FirebaseEnvSource = {
  VITE_FIREBASE_API_KEY: 'AIzaSyTestPublicWebKey',
  VITE_FIREBASE_AUTH_DOMAIN: 'aurevo-test.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'aurevo-test',
  VITE_FIREBASE_STORAGE_BUCKET: 'aurevo-test.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '1234567890',
  VITE_FIREBASE_APP_ID: '1:1234567890:web:abcdef',
};

describe('Firebase App Check configuration and ReCaptchaEnterpriseProvider initialization', () => {
  it('reports App Check as configured when VITE_FIREBASE_APPCHECK_SITE_KEY is set without hardcoding secrets', () => {
    const statusWithKey = getFirebaseConfigStatus({
      ...BASE_ENV,
      VITE_FIREBASE_APPCHECK_SITE_KEY: '6LeTestEnterpriseSiteKey',
    });
    expect(statusWithKey.isConfigured).toBe(true);
    expect(statusWithKey.appCheckConfigured).toBe(true);

    const statusWithoutKey = getFirebaseConfigStatus(BASE_ENV);
    expect(statusWithoutKey.isConfigured).toBe(true);
    expect(statusWithoutKey.appCheckConfigured).toBe(false);

    const missingConfig = getAppCheckConfig(BASE_ENV);
    expect(missingConfig.siteKey).toBeNull();
  });

  it('never enables App Check debug tokens in production builds', () => {
    const prodConfig = getAppCheckConfig({
      ...BASE_ENV,
      PROD: true,
      VITE_FIREBASE_USE_EMULATORS: 'true',
      VITE_FIREBASE_APPCHECK_SITE_KEY: '6LeTestEnterpriseSiteKey',
      VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: 'dev-debug-token',
    });

    expect(prodConfig.siteKey).toBe('6LeTestEnterpriseSiteKey');
    expect(prodConfig.debugToken).toBeNull();
  });

  it('enables App Check debug token only in non-production emulator mode', () => {
    const devAutoConfig = getAppCheckConfig({
      ...BASE_ENV,
      PROD: false,
      VITE_FIREBASE_USE_EMULATORS: 'true',
      VITE_FIREBASE_APPCHECK_SITE_KEY: '6LeTestEnterpriseSiteKey',
    });
    expect(devAutoConfig.debugToken).toBe(true);

    const devExplicitConfig = getAppCheckConfig({
      ...BASE_ENV,
      PROD: false,
      VITE_FIREBASE_USE_EMULATORS: 'true',
      VITE_FIREBASE_APPCHECK_SITE_KEY: '6LeTestEnterpriseSiteKey',
      VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: '11111111-2222-3333-4444-555555555555',
    });
    expect(devExplicitConfig.debugToken).toBe('11111111-2222-3333-4444-555555555555');
  });

  it('initializes App Check with ReCaptchaEnterpriseProvider and automatic token refresh enabled', () => {
    const fakeApp = { name: '[DEFAULT]' } as unknown as FirebaseApp;
    const initAppCheck = vi.fn(
      (app: FirebaseApp, _options: AppCheckOptions): AppCheck => ({ app })
    );
    const debugTarget: Record<string, unknown> = {};

    const instance = ensureAppCheckInitialized(
      fakeApp,
      {
        ...BASE_ENV,
        PROD: true,
        VITE_FIREBASE_APPCHECK_SITE_KEY: '6LeEnterprisePublicSiteKey123',
      },
      {
        isBrowser: true,
        debugTarget,
        initAppCheck,
      }
    );

    expect(instance).toEqual({ app: fakeApp });
    expect(initAppCheck).toHaveBeenCalledTimes(1);
    const [calledApp, calledOptions] = initAppCheck.mock.calls[0];
    expect(calledApp).toBe(fakeApp);
    expect(calledOptions.isTokenAutoRefreshEnabled).toBe(true);
    expect(calledOptions.provider).toBeInstanceOf(ReCaptchaEnterpriseProvider);
    expect(debugTarget.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });

  it('initializes App Check only once as a singleton before Functions are invoked', async () => {
    vi.resetModules();

    const mockApp = { name: '[DEFAULT]' } as unknown as FirebaseApp;
    const mockAuth = { app: mockApp };
    const mockDb = { app: mockApp, type: 'firestore' };
    const mockFunctions = { app: mockApp };
    const mockAppCheck: AppCheck = { app: mockApp };

    const callOrder: string[] = [];
    const initAppCheckMock = vi.fn(() => {
      callOrder.push('initializeAppCheck');
      return mockAppCheck;
    });
    const getFunctionsMock = vi.fn(() => {
      callOrder.push('getFunctions');
      return mockFunctions;
    });

    vi.doMock('firebase/app', () => ({
      FirebaseError: class extends Error {},
      getApps: () => [],
      initializeApp: () => mockApp,
    }));
    vi.doMock('firebase/app-check', () => ({
      ReCaptchaEnterpriseProvider,
      initializeAppCheck: initAppCheckMock,
    }));
    vi.doMock('firebase/auth', () => ({
      connectAuthEmulator: vi.fn(),
      getAuth: () => mockAuth,
    }));
    vi.doMock('firebase/firestore', () => ({
      connectFirestoreEmulator: vi.fn(),
      getFirestore: () => mockDb,
    }));
    vi.doMock('firebase/functions', () => ({
      connectFunctionsEmulator: vi.fn(),
      getFunctions: getFunctionsMock,
    }));
    vi.doMock('firebase/storage', () => ({
      connectStorageEmulator: vi.fn(),
      getStorage: vi.fn(),
    }));

    const originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {};

    try {
      const { ensureAppCheckInitialized: ensureSingleton, getFirebaseServices } =
        await import('../src/lib/firebase/app');

      const env: FirebaseEnvSource = {
        ...BASE_ENV,
        PROD: true,
        VITE_FIREBASE_APPCHECK_SITE_KEY: '6LeEnterprisePublicSiteKey123',
      };

      const services1 = getFirebaseServices(env);
      const services2 = getFirebaseServices(env);
      const repeatedAppCheck = ensureSingleton(mockApp, env);

      expect(services1?.appCheck).toBe(mockAppCheck);
      expect(services2?.appCheck).toBe(mockAppCheck);
      expect(repeatedAppCheck).toBe(mockAppCheck);
      expect(initAppCheckMock).toHaveBeenCalledTimes(1);
      expect(callOrder[0]).toBe('initializeAppCheck');
      expect(callOrder[1]).toBe('getFunctions');
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
      vi.doUnmock('firebase/app');
      vi.doUnmock('firebase/app-check');
      vi.doUnmock('firebase/auth');
      vi.doUnmock('firebase/firestore');
      vi.doUnmock('firebase/functions');
      vi.doUnmock('firebase/storage');
      vi.resetModules();
    }
  });

  it('does not initialize App Check when VITE_FIREBASE_APPCHECK_SITE_KEY is missing (no fake fallback key)', () => {
    const fakeApp = { name: '[DEFAULT]' } as unknown as FirebaseApp;
    const createProvider = vi.fn();
    const initAppCheck = vi.fn();

    const instance = ensureAppCheckInitialized(
      fakeApp,
      {
        ...BASE_ENV,
        PROD: true,
      },
      {
        isBrowser: true,
        createProvider: createProvider as unknown as (siteKey: string) => AppCheckOptions['provider'],
        initAppCheck: initAppCheck as unknown as (app: FirebaseApp, options: AppCheckOptions) => AppCheck,
      }
    );

    expect(instance).toBeNull();
    expect(createProvider).not.toHaveBeenCalled();
    expect(initAppCheck).not.toHaveBeenCalled();
  });
});
