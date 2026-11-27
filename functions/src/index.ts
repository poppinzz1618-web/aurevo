import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { randomUUID } from 'node:crypto';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  executeCreateVerifiedOrder,
  VerifiedOrderServiceError,
} from './createVerifiedOrder';

if (getApps().length === 0) {
  initializeApp();
}

const db = getFirestore();
const auth = getAuth();

function requireVerifiedUser(request: { auth?: { uid: string; token: Record<string, unknown> } | null }) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  if (request.auth.token.email_verified !== true) {
    throw new HttpsError('failed-precondition', 'Verify your email address before submitting a restaurant request.');
  }
  const email = request.auth.token.email;
  if (typeof email !== 'string' || !email.includes('@')) {
    throw new HttpsError('invalid-argument', 'A valid verified email address is required.');
  }
  return { uid: request.auth.uid, email: email.trim().toLowerCase() };
}

function requireSuperAdmin(request: { auth?: { uid: string; token: Record<string, unknown> } | null }) {
  if (!request.auth || request.auth.token.role !== 'super_admin') {
    throw new HttpsError('permission-denied', 'Verified Super Admin access is required.');
  }
  if (request.auth.token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Verify the administrator email before continuing.');
  }
  return request.auth.uid;
}

function clean(value: unknown, label: string, max: number, required = false): string {
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', label + ' must be text.');
  const result = value.trim();
  if ((required && !result) || result.length > max) {
    throw new HttpsError('invalid-argument', label + (required ? ' is required.' : ' is too long.'));
  }
  return result;
}

function makeSlug(value: string): string {
  const slug = value.normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 65);
  if (slug.length < 2) throw new HttpsError('invalid-argument', 'Restaurant name must produce a valid public URL.');
  return slug;
}

export const submitRestaurantRegistration = onCall({ region: 'asia-south1', enforceAppCheck: true }, async (request) => {
  const user = requireVerifiedUser(request);
  if (request.auth!.token.role === 'super_admin' || request.auth!.token.role === 'restaurant_owner') {
    throw new HttpsError('already-exists', 'This account is already assigned to a platform role.');
  }
  const data = request.data ?? {};
  const payload = {
    applicantUid: user.uid, email: user.email,
    restaurantName: clean(data.restaurantName, 'Restaurant name', 120, true),
    ownerName: clean(data.ownerName, 'Owner name', 100, true),
    phone: clean(data.phone, 'Phone', 32, true),
    address: clean(data.address, 'Restaurant address', 500, true),
    description: clean(data.description ?? '', 'Description', 1000),
    gstin: clean(data.gstin ?? '', 'GSTIN', 15),
    legalBusinessName: clean(data.legalBusinessName ?? '', 'Legal business name', 150),
    gstAddress: clean(data.gstAddress ?? '', 'GST registered address', 500),
    logoUrl: clean(data.logoUrl ?? '', 'Logo URL', 1024),
    status: 'pending_review',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (payload.gstin && !/^[0-9A-Z]{15}$/.test(payload.gstin)) {
    throw new HttpsError('invalid-argument', 'Enter a valid 15-character GSTIN.');
  }
  const existing = await db.collection('restaurantRegistrationRequests')
    .where('applicantUid', '==', user.uid).where('status', '==', 'pending_review').limit(1).get();
  if (!existing.empty) throw new HttpsError('already-exists', 'You already have a registration request awaiting review.');
  const ref = db.collection('restaurantRegistrationRequests').doc();
  await ref.create(payload);
  return { requestId: ref.id, status: 'pending_review' };
});

export const listRestaurantRegistrationRequests = onCall({ region: 'asia-south1', enforceAppCheck: true }, async (request) => {
  requireSuperAdmin(request);
  const snapshot = await db.collection('restaurantRegistrationRequests')
    .orderBy('createdAt', 'desc').limit(100).get();
  return { requests: snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })) };
});

export const decideRestaurantRegistration = onCall({ region: 'asia-south1', enforceAppCheck: true }, async (request) => {
  const adminUid = requireSuperAdmin(request);
  const requestId = clean(request.data?.requestId, 'Request ID', 128, true);
  const decision = request.data?.decision;
  if (decision !== 'approve' && decision !== 'reject') {
    throw new HttpsError('invalid-argument', 'Decision must be approve or reject.');
  }
  const requestRef = db.collection('restaurantRegistrationRequests').doc(requestId);
  const requestSnap = await requestRef.get();
  if (!requestSnap.exists) throw new HttpsError('not-found', 'Registration request was not found.');
  const application = requestSnap.data()!;
  if (application.status !== 'pending_review') throw new HttpsError('failed-precondition', 'This request has already been reviewed.');
  if (decision === 'reject') {
    await requestRef.update({
      status: 'rejected', reviewedBy: adminUid, reviewedAt: FieldValue.serverTimestamp(),
      rejectionReason: clean(request.data?.reason ?? '', 'Rejection reason', 500),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { status: 'rejected' };
  }

  const owner = await auth.getUser(application.applicantUid);
  if (owner.email?.trim().toLowerCase() !== application.email || !owner.emailVerified) {
    throw new HttpsError('failed-precondition', 'Applicant email verification is no longer valid.');
  }
  if (owner.customClaims?.role) throw new HttpsError('already-exists', 'Applicant already has a platform role.');
  const baseSlug = makeSlug(application.restaurantName);
  const restaurantId = 'rest_' + randomUUID().replace(/-/g, '').slice(0, 20);
  const restaurantRef = db.collection('restaurants').doc(restaurantId);
  const userRef = db.collection('users').doc(owner.uid);
  let slug = baseSlug;
  let slugRef = db.collection('restaurantSlugs').doc(slug);
  for (let attempt = 1; attempt <= 20; attempt += 1) {
    const candidate = attempt === 1 ? baseSlug : baseSlug + '-' + attempt;
    const candidateRef = db.collection('restaurantSlugs').doc(candidate);
    const candidateSnap = await candidateRef.get();
    if (!candidateSnap.exists) { slug = candidate; slugRef = candidateRef; break; }
    if (attempt === 20) throw new HttpsError('resource-exhausted', 'Unable to allocate a unique restaurant URL slug.');
  }
  const previousClaims = owner.customClaims ?? {};
  const previousUserSnapshot = await userRef.get();
  const previousUserData = previousUserSnapshot.exists ? previousUserSnapshot.data() : null;
  const now = FieldValue.serverTimestamp();
  await db.runTransaction(async (tx) => {
    const [freshRequest, freshSlug, freshRestaurant] = await Promise.all([
      tx.get(requestRef), tx.get(slugRef), tx.get(restaurantRef),
    ]);
    if (!freshRequest.exists || freshRequest.data()?.status !== 'pending_review') {
      throw new HttpsError('aborted', 'This request has already been processed.');
    }
    if (freshSlug.exists || freshRestaurant.exists) {
      throw new HttpsError('aborted', 'A generated tenant identifier conflicted. Please retry approval.');
    }
    tx.create(restaurantRef, {
      id: restaurantId, slug, name: application.restaurantName,
      description: application.description ?? '', ownerUid: owner.uid,
      status: 'pending_approval', menuPublished: false, currency: 'INR',
      timezone: 'Asia/Kolkata', logoUrl: application.logoUrl || null,
      coverImageUrl: null, address: application.address, phone: application.phone,
      openingHours: '', gstin: application.gstin || '',
      legalBusinessName: application.legalBusinessName || '',
      gstAddress: application.gstAddress || '',
      createdAt: now, updatedAt: now,
    });
    tx.create(slugRef, { slug, restaurantId, active: false });
    tx.set(userRef, {
      uid: owner.uid, email: application.email, displayName: application.ownerName,
      role: 'restaurant_owner', restaurantId, createdAt: now, updatedAt: now,
    }, { merge: true });
    tx.update(requestRef, {
      status: 'approved', reviewedBy: adminUid, reviewedAt: now,
      restaurantId, restaurantSlug: slug, updatedAt: now,
    });
  });
  try {
    await auth.setCustomUserClaims(owner.uid, { ...previousClaims, role: 'restaurant_owner', restaurantId });
  } catch (error) {
    await db.recursiveDelete(restaurantRef);
    await slugRef.delete();
    if (previousUserSnapshot.exists && previousUserData) {
      await userRef.set(previousUserData);
    } else {
      await userRef.delete();
    }
    await requestRef.update({
      status: 'pending_review', reviewedBy: FieldValue.delete(),
      reviewedAt: FieldValue.delete(), restaurantId: FieldValue.delete(),
      restaurantSlug: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp(),
    });
    throw new HttpsError('internal', 'Tenant was rolled back because owner access could not be provisioned.');
  }
  return { status: 'approved', restaurantId, slug };
});

export const createVerifiedOrder = onCall(
  { region: 'asia-south1', enforceAppCheck: true },
  async (request) => {
    try {
      return await executeCreateVerifiedOrder(
        db,
        {
          uid: request.auth?.uid,
          appCheck: request.app
            ? { appId: request.app.appId, exp: typeof request.app.token?.exp === 'number' ? request.app.token.exp : null }
            : null,
        },
        request.data,
        () => FieldValue.serverTimestamp()
      );
    } catch (error) {
      if (error instanceof VerifiedOrderServiceError) {
        throw new HttpsError(error.code, error.message, error.details);
      }
      throw new HttpsError('internal', 'Unable to verify and place order at this time.');
    }
  }
);
