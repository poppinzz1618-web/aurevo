#!/usr/bin/env node
import { applicationDefault, initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const PROJECT = 'aurevo-50fac';
const REPOSITORY = 'poppinzz1618-web/aurevo';
const SERVICE_ACCOUNT = 'aurevo-hosting-deployer@aurevo-50fac.iam.gserviceaccount.com';
const ROLE = 'restaurant_owner';
const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const match = arg.match(/^--([^=]+)=(.*)$/);
  if (!match) throw new Error(`Invalid argument: ${arg}`);
  return [match[1], match[2]];
}));
const required = ['email','display-name','restaurant-id','restaurant-name','slug','address','phone','description','mode','confirm'];
for (const key of required) if (!(key in args)) throw new Error(`Missing --${key}`);
if (!['dry-run','apply'].includes(args.mode)) throw new Error('Mode must be dry-run or apply.');
const clean = (key) => String(args[key] ?? '').trim();
const email = clean('email').toLowerCase();
const displayName = clean('display-name');
const restaurantId = clean('restaurant-id');
const restaurantName = clean('restaurant-name');
const slug = clean('slug').toLowerCase();
const address = clean('address');
const phone = clean('phone');
const description = clean('description');
if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) throw new Error('Invalid owner email.');
if (!/^[a-zA-Z0-9_-]{1,128}$/.test(restaurantId)) throw new Error('Invalid restaurant ID.');
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length < 2 || slug.length > 80) throw new Error('Slug must be 2-80 lowercase letters/numbers separated by hyphens.');
if (!displayName || displayName.length > 120 || !restaurantName || restaurantName.length > 120) throw new Error('Owner display name and restaurant name are required (max 120 chars).');
if (address.length > 300 || phone.length > 32 || description.length > 1000) throw new Error('Address, phone, or description exceeds allowed length.');
const confirmation = `${PROJECT}:${email}:${restaurantId}:${slug}`;
if (args.mode === 'apply') {
  if (clean('confirm') !== confirmation) throw new Error('Confirmation phrase mismatch. No changes made.');
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REPOSITORY !== REPOSITORY || process.env.GITHUB_REF !== 'refs/heads/feature/owner-provisioning-workflow') throw new Error('Apply is permitted only from the approved repository feature branch workflow.');
  if (process.env.GCP_SERVICE_ACCOUNT !== SERVICE_ACCOUNT) throw new Error('Service account does not match allowlist.');
}
if (process.env.GOOGLE_CLOUD_PROJECT && process.env.GOOGLE_CLOUD_PROJECT !== PROJECT) throw new Error('Unexpected Google Cloud project.');
const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId: PROJECT });
if (app.options.projectId !== PROJECT) throw new Error('Firebase project mismatch.');
const auth = getAuth(app);
const db = getFirestore(app);
const owner = await auth.getUserByEmail(email);
if (owner.disabled) throw new Error('Owner Auth account is disabled.');
if (!owner.emailVerified) throw new Error('Owner email must be verified before provisioning. Ask the owner to verify the Firebase Auth email first.');
const claims = owner.customClaims ?? {};
if (claims.role && claims.role !== ROLE) throw new Error(`Conflicting existing role claim: ${String(claims.role)}. No changes made.`);
if (claims.restaurantId && claims.restaurantId !== restaurantId) throw new Error('Existing restaurantId claim conflicts. No changes made.');
const nextClaims = { ...claims, role: ROLE, restaurantId };
if (Buffer.byteLength(JSON.stringify(nextClaims), 'utf8') > 1000) throw new Error('Firebase custom claims exceed 1000-byte limit.');
const restaurantRef = db.doc(`restaurants/${restaurantId}`);
const slugRef = db.doc(`restaurantSlugs/${slug}`);
const userRef = db.doc(`users/${owner.uid}`);
const [restaurantSnap, slugSnap, userSnap] = await Promise.all([restaurantRef.get(), slugRef.get(), userRef.get()]);
if (restaurantSnap.exists || slugSnap.exists) throw new Error('Restaurant ID or public slug already exists. No changes made.');
if (userSnap.exists) {
  const old = userSnap.data();
  if (old?.role && old.role !== ROLE) throw new Error('Existing user profile has a conflicting role. No changes made.');
  if (old?.restaurantId && old.restaurantId !== restaurantId) throw new Error('Existing user profile is bound to another restaurant. No changes made.');
}
console.log('AUREVO OWNER PROVISIONING — DRY-RUN PREFLIGHT');
console.log(JSON.stringify({ project: PROJECT, ownerUid: owner.uid, email, emailVerified: owner.emailVerified, restaurantId, restaurantName, slug, currentRole: claims.role ?? null, nextRole: ROLE, tenantStatus: 'pending_approval', menuPublished: false, confirmationRequiredForApply: confirmation }, null, 2));
if (args.mode === 'dry-run') {
  console.log('DRY-RUN COMPLETE — no Firebase records or claims were changed.');
  process.exit(0);
}
const latestOwner = await auth.getUser(owner.uid);
const [latestRestaurant, latestSlug] = await Promise.all([restaurantRef.get(), slugRef.get()]);
if (latestOwner.disabled || !latestOwner.emailVerified || latestRestaurant.exists || latestSlug.exists) throw new Error('Pre-write state changed. Refusing to write.');
const latestClaims = latestOwner.customClaims ?? {};
if ((latestClaims.role && latestClaims.role !== ROLE) || (latestClaims.restaurantId && latestClaims.restaurantId !== restaurantId)) throw new Error('Owner claims changed during preflight. Refusing to write.');
const now = FieldValue.serverTimestamp();
await db.runTransaction(async (tx) => {
  const [r, s] = await Promise.all([tx.get(restaurantRef), tx.get(slugRef)]);
  if (r.exists || s.exists) throw new Error('Tenant ID or slug was created concurrently. Refusing to write.');
  tx.create(restaurantRef, {
    id: restaurantId, slug, name: restaurantName, description, ownerUid: owner.uid,
    status: 'pending_approval', menuPublished: false, currency: 'INR', timezone: 'Asia/Kolkata',
    logoUrl: null, coverImageUrl: null, address, phone, openingHours: '',
    createdAt: now, updatedAt: now,
  });
  tx.create(slugRef, { slug, restaurantId, active: false });
  tx.set(userRef, {
    uid: owner.uid, email, displayName, role: ROLE, restaurantId,
    createdAt: userSnap.exists ? (userSnap.data()?.createdAt ?? now) : now, updatedAt: now,
  });
});
try {
  await auth.setCustomUserClaims(owner.uid, { ...latestClaims, role: ROLE, restaurantId });
} catch (error) {
  await db.recursiveDelete(restaurantRef);
  await slugRef.delete();
  await userRef.delete();
  throw error;
}
console.log('SUCCESS: owner custom claim and pending tenant records provisioned. Menu remains unpublished pending Super Admin approval.');
