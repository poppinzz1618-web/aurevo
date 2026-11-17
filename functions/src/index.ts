import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  executeCreateVerifiedOrder,
  VerifiedOrderServiceError,
} from './createVerifiedOrder';

if (getApps().length === 0) {
  initializeApp();
}

export const createVerifiedOrder = onCall(
  {
    region: 'asia-south1',
  },
  async (request) => {
    try {
      const db = getFirestore();
      return await executeCreateVerifiedOrder(
        db,
        request.auth?.uid,
        request.data,
        () => FieldValue.serverTimestamp()
      );
    } catch (error) {
      if (error instanceof VerifiedOrderServiceError) {
        throw new HttpsError(error.code, error.message);
      }
      throw new HttpsError(
        'internal',
        'Unable to verify and place order at this time.'
      );
    }
  }
);
