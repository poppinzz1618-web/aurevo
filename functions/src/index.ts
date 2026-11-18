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
    enforceAppCheck: true,
  },
  async (request) => {
    try {
      const db = getFirestore();
      return await executeCreateVerifiedOrder(
        db,
        {
          uid: request.auth?.uid,
          appCheck: request.app
            ? {
                appId: request.app.appId,
                exp:
                  typeof request.app.token?.exp === 'number'
                    ? request.app.token.exp
                    : null,
              }
            : null,
        },
        request.data,
        () => FieldValue.serverTimestamp()
      );
    } catch (error) {
      if (error instanceof VerifiedOrderServiceError) {
        throw new HttpsError(error.code, error.message, error.details);
      }
      throw new HttpsError(
        'internal',
        'Unable to verify and place order at this time.'
      );
    }
  }
);
