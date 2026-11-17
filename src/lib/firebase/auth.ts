import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { getFirebaseServices } from './app';
import { mapFirebaseError, type AurevoServiceError } from './errors';
import type { AuthSession, UserRole } from './types';

export type AuthResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AurevoServiceError };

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

  return {
    uid: user.uid,
    email: user.email,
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
          'Password reset requires an active Firebase Authentication configuration (.env.local).',
      },
    };
  }

  try {
    const cleanEmail = email.trim();
    await sendPasswordResetEmail(services.auth, cleanEmail);
    return { ok: true, data: { sentTo: cleanEmail } };
  } catch (error) {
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
