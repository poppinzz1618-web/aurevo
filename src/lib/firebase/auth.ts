import { FirebaseError } from 'firebase/app';
import {
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { getFirebaseServices } from './app';
import { mapFirebaseError, type AurevoServiceError } from './errors';
import type { AuthSession, UserRole } from './types';

export const ALLOWLISTED_ADMIN_VERIFICATION_EMAIL = 'aurevo.admin.team@gmail.com';

export type AuthResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AurevoServiceError };

export type AdminSignInOutcome =
  | { status: 'verified_super_admin'; session: AuthSession }
  | { status: 'verification_required'; session: AuthSession };

export type AdminReloadOutcome =
  | { status: 'verified_super_admin'; session: AuthSession }
  | { status: 'verified_pending_claim'; session: AuthSession }
  | { status: 'still_unverified'; session: AuthSession };

async function extractSessionFromUser(
  user: User,
  forceRefresh = false
): Promise<AuthSession> {
  const tokenResult = await user.getIdTokenResult(forceRefresh);
  const rawRole = tokenResult.claims.role;
  const rawRestaurantId = tokenResult.claims.restaurantId;

  const role: UserRole | null =
    rawRole === 'restaurant_owner' || rawRole === 'super_admin' ? rawRole : null;

  const restaurantId =
    typeof rawRestaurantId === 'string' && rawRestaurantId.trim().length > 0
      ? rawRestaurantId.trim()
      : null;

  const providerIds = user.providerData
    .map((provider) => provider.providerId)
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);

  return {
    uid: user.uid,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    providerIds,
    role,
    restaurantId,
  };
}

/**
 * Authenticates a user via Firebase Authentication and validates the expected
 * server-assigned RBAC custom claim (`restaurant_owner` + `restaurantId`, or `super_admin`).
 *
 * Never trusts client-editable Firestore documents for role verification and
 * never fakes authentication when Firebase credentials are not configured.
 */
export async function signInWithRole(
  email: string,
  password: string,
  expectedRole: UserRole
): Promise<AuthResult<AuthSession>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Firebase Authentication is not configured in this environment. Populate VITE_FIREBASE_* variables in .env.local to activate live sign-in.',
      },
    };
  }

  try {
    const credential = await signInWithEmailAndPassword(
      services.auth,
      email.trim(),
      password
    );
    const session = await extractSessionFromUser(credential.user, true);

    const hasValidOwnerBinding =
      expectedRole !== 'restaurant_owner' || Boolean(session.restaurantId);

    if (session.role !== expectedRole || !hasValidOwnerBinding) {
      await signOut(services.auth);
      return {
        ok: false,
        error: {
          code: 'ROLE_MISMATCH',
          message:
            expectedRole === 'super_admin'
              ? 'This account does not carry AUREVO Super Admin privileges.'
              : 'This account is not assigned to an active Restaurant Owner tenant.',
        },
      };
    }

    return { ok: true, data: session };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

/**
 * Authenticates an administrator for the AUREVO Admin Login flow and checks `emailVerified`.
 *
 * - If `super_admin` custom claim is present and `emailVerified` is true, returns verified access.
 * - If `emailVerified` is false for a `super_admin` account or the designated
 *   `aurevo.admin.team@gmail.com` admin account, retains the signed-in session strictly
 *   so `sendEmailVerification` and `reload` can complete without granting admin access.
 * - Rejects and signs out all other accounts or verified accounts lacking the `super_admin` claim.
 */
export async function signInAdminWithVerificationCheck(
  email: string,
  password: string
): Promise<AuthResult<AdminSignInOutcome>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Firebase Authentication is not configured in this environment. Populate VITE_FIREBASE_* variables in .env.local to activate live sign-in.',
      },
    };
  }

  try {
    const credential = await signInWithEmailAndPassword(
      services.auth,
      email.trim(),
      password
    );
    const session = await extractSessionFromUser(credential.user, true);
    const normalizedEmail = session.email?.trim().toLowerCase() ?? '';
    const isAllowlistedVerificationTarget =
      normalizedEmail === ALLOWLISTED_ADMIN_VERIFICATION_EMAIL;

    if (session.role === 'super_admin' && session.emailVerified) {
      return {
        ok: true,
        data: { status: 'verified_super_admin', session },
      };
    }

    if (
      !session.emailVerified &&
      (session.role === 'super_admin' || isAllowlistedVerificationTarget)
    ) {
      return {
        ok: true,
        data: { status: 'verification_required', session },
      };
    }

    await signOut(services.auth);
    return {
      ok: false,
      error: {
        code: 'ROLE_MISMATCH',
        message:
          isAllowlistedVerificationTarget && session.emailVerified
            ? 'Email is verified, but this account does not yet carry the server-assigned super_admin custom claim.'
            : 'This account does not carry AUREVO Super Admin privileges.',
      },
    };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

/**
 * Dispatches a Firebase email verification message to the currently signed-in
 * user via `sendEmailVerification`. Never modifies user email or custom claims.
 */
export async function sendCurrentAdminVerificationEmail(): Promise<
  AuthResult<{ sentTo: string; alreadyVerified: boolean; providerIds: string[] }>
> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Firebase Authentication is not configured in this environment. Populate VITE_FIREBASE_* variables in .env.local.',
      },
    };
  }

  const user = services.auth.currentUser;
  if (!user) {
    return {
      ok: false,
      error: {
        code: 'UNAUTHENTICATED',
        message: 'No active administrator sign-in session was found. Sign in again to send a verification email.',
      },
    };
  }

  if (!user.email) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'The signed-in account does not have an email address for verification.',
      },
    };
  }

  try {
    await reload(user);
    const providerIds = user.providerData
      .map((provider) => provider.providerId)
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);

    if (user.emailVerified) {
      return {
        ok: true,
        data: {
          sentTo: user.email,
          alreadyVerified: true,
          providerIds,
        },
      };
    }

    await sendEmailVerification(user);
    return {
      ok: true,
      data: {
        sentTo: user.email,
        alreadyVerified: false,
        providerIds,
      },
    };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

/**
 * Reloads the currently signed-in Firebase user and refreshes ID token claims
 * to re-evaluate `emailVerified` and `super_admin` role status.
 */
export async function reloadAdminVerificationSession(): Promise<
  AuthResult<AdminReloadOutcome>
> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Firebase Authentication is not configured in this environment. Populate VITE_FIREBASE_* variables in .env.local.',
      },
    };
  }

  const user = services.auth.currentUser;
  if (!user) {
    return {
      ok: false,
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Your administrator session is no longer active. Sign in again to check verification status.',
      },
    };
  }

  try {
    await reload(user);
    const session = await extractSessionFromUser(user, true);

    if (!session.emailVerified) {
      return {
        ok: true,
        data: { status: 'still_unverified', session },
      };
    }

    if (session.role === 'super_admin') {
      return {
        ok: true,
        data: { status: 'verified_super_admin', session },
      };
    }

    await signOut(services.auth);
    return {
      ok: true,
      data: { status: 'verified_pending_claim', session },
    };
  } catch (error) {
    return { ok: false, error: mapFirebaseError(error) };
  }
}

export async function requestPasswordReset(
  email: string
): Promise<AuthResult<{ sentTo: string }>> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      ok: false,
      error: {
        code: 'FIREBASE_NOT_CONFIGURED',
        message:
          'Password setup and reset emails require an active Firebase Authentication configuration (.env.local).',
      },
    };
  }

  const cleanEmail = email.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'Enter a valid email address before requesting a password setup or reset email.',
      },
    };
  }

  try {
    await sendPasswordResetEmail(services.auth, cleanEmail);
    return { ok: true, data: { sentTo: cleanEmail } };
  } catch (error) {
    if (error instanceof FirebaseError) {
      if (error.code === 'auth/user-not-found') {
        // Prevent account enumeration: return the identical success outcome
        // without disclosing whether the email exists in Firebase Auth.
        return { ok: true, data: { sentTo: cleanEmail } };
      }
      if (error.code === 'auth/invalid-email') {
        return {
          ok: false,
          error: {
            code: 'INVALID_ARGUMENT',
            message:
              'Enter a valid email address before requesting a password setup or reset email.',
          },
        };
      }
      if (error.code === 'auth/operation-not-allowed') {
        return {
          ok: false,
          error: {
            code: 'FAILED_PRECONDITION',
            message:
              'Email/Password sign-in is not enabled in Firebase Authentication for this project.',
          },
        };
      }
    }
    return { ok: false, error: mapFirebaseError(error) };
  }
}

export async function signOutSession(): Promise<void> {
  const services = getFirebaseServices();
  if (!services) return;
  await signOut(services.auth);
}

export function subscribeToAuthSession(
  callback: (session: AuthSession | null) => void
): Unsubscribe {
  const services = getFirebaseServices();
  if (!services) {
    callback(null);
    return () => {};
  }

  return onAuthStateChanged(services.auth, async (user) => {
    if (!user) {
      callback(null);
      return;
    }
    try {
      const session = await extractSessionFromUser(user);
      callback(session);
    } catch {
      callback(null);
    }
  });
}
