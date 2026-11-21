import { FirebaseError } from 'firebase/app';

export type AurevoFirebaseErrorCode =
  | 'FIREBASE_NOT_CONFIGURED'
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'INVALID_ARGUMENT'
  | 'NOT_FOUND'
  | 'FAILED_PRECONDITION'
  | 'ALREADY_EXISTS'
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
          message: 'Too many authentication or verification requests. Wait a few minutes before trying again.',
        };
      case 'auth/user-token-expired':
      case 'auth/requires-recent-login':
        return {
          code: 'UNAUTHENTICATED',
          message: 'Your sign-in session expired. Sign in again to continue email verification.',
        };
      case 'auth/user-disabled':
        return {
          code: 'PERMISSION_DENIED',
          message: 'This account has been disabled in Firebase Authentication.',
        };
      case 'functions/resource-exhausted':
        return {
          code: 'TOO_MANY_REQUESTS',
          message:
            error.message ||
            'Order rate limit exceeded. Please wait before placing another order.',
        };
      case 'auth/network-request-failed':
      case 'unavailable':
      case 'functions/unavailable':
        return {
          code: 'NETWORK_UNAVAILABLE',
          message: 'Unable to reach Firebase services. Verify your network connection and Firebase configuration.',
        };
      case 'functions/unauthenticated':
        return {
          code: 'UNAUTHENTICATED',
          message: error.message || 'Customer authentication and App Check attestation are required to submit an order.',
        };
      case 'appCheck/fetch-status-error':
      case 'appCheck/fetch-network-error':
      case 'appCheck/recaptcha-error':
      case 'appCheck/throttled':
        return {
          code: 'UNAUTHENTICATED',
          message: 'Unable to verify App Check attestation. Reload the page and try again.',
        };
      case 'functions/invalid-argument':
        return {
          code: 'INVALID_ARGUMENT',
          message: error.message || 'The submitted order request contains invalid fields.',
        };
      case 'functions/not-found':
        return {
          code: 'NOT_FOUND',
          message: error.message || 'The requested restaurant or menu item could not be found.',
        };
      case 'functions/failed-precondition':
        return {
          code: 'FAILED_PRECONDITION',
          message: error.message || 'This order cannot be placed due to restaurant or menu availability.',
        };
      case 'functions/already-exists':
        return {
          code: 'ALREADY_EXISTS',
          message: error.message || 'Duplicate submission conflict for the provided idempotency key.',
        };
      case 'permission-denied':
      case 'functions/permission-denied':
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
