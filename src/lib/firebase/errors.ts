import { FirebaseError } from 'firebase/app';

export type AurevoFirebaseErrorCode =
  | 'FIREBASE_NOT_CONFIGURED'
  | 'INVALID_CREDENTIALS'
  | 'ROLE_MISMATCH'
  | 'PERMISSION_DENIED'
  | 'NETWORK_UNAVAILABLE'
  | 'TOO_MANY_REQUESTS'
  | 'UNKNOWN_ERROR';

export interface AurevoServiceError {
  code: AurevoFirebaseErrorCode;
  message: string;
}

export function mapFirebaseError(error: unknown): AurevoServiceError {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
      case 'auth/invalid-email':
        return {
          code: 'INVALID_CREDENTIALS',
          message: 'The email address or password could not be verified. Check your credentials and try again.',
        };
      case 'auth/too-many-requests':
        return {
          code: 'TOO_MANY_REQUESTS',
          message: 'Too many sign-in attempts. Wait a few minutes before trying again.',
        };
      case 'auth/network-request-failed':
      case 'unavailable':
        return {
          code: 'NETWORK_UNAVAILABLE',
          message: 'Unable to reach Firebase services. Verify your network connection and Firebase configuration.',
        };
      case 'permission-denied':
        return {
          code: 'PERMISSION_DENIED',
          message: 'Access denied by Firestore security rules for the requested tenant resource.',
        };
      default:
        return {
          code: 'UNKNOWN_ERROR',
          message: error.message || 'An unexpected Firebase error occurred.',
        };
    }
  }

  return {
    code: 'UNKNOWN_ERROR',
    message:
      error instanceof Error
        ? error.message
        : 'An unexpected error occurred while contacting Firebase.',
  };
}
