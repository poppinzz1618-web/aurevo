import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, {
  resetWorkerCachesForTest,
  type WorkerEnv,
} from '../cloudflare-worker/pos-worker';
import orderApiWorker, {
  resetWorkerCachesForTest as resetOrderApiCachesForTest,
} from '../workers/order-api/src/index';

const ORIGIN_PROD = 'https://aurevo-50fac.web.app';
const PROJECT_ID = 'aurevo-50fac';
const PROJECT_NUMBER = '752609462120';
const WEB_APP_ID = '1:752609462120:web:5f64a525fb1c3cb85ff8dd';
const SA_EMAIL = 'test-worker@aurevo-50fac.iam.gserviceaccount.com';

interface MockDocRecord {
  fields: Record<string, unknown>;
  updateTime: string;
}

function encodeFsVal(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => encodeFsVal(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeFsVal(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeFsVal(val: Record<string, unknown> | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    const arr = (val.arrayValue as { values?: Array<Record<string, unknown>> }).values ?? [];
    return arr.map((x) => decodeFsVal(x));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFsVal(v);
    }
    return out;
  }
  return undefined;
}

function encodeFsFields(obj: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = encodeFsVal(v);
  }
  return fields;
}

function decodeFsFields(fields: Record<string, Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFsVal(v);
  }
  return out;
}

function b64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function arrayBufferToPem(pkcs8: ArrayBuffer): string {
  const b64 = btoa(String.fromCharCode(...new Uint8Array(pkcs8)));
  const lines = b64.match(/.{1,64}/g)?.join('\n') ?? b64;
  return `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----`;
}

let authKeyPair: CryptoKeyPair;
let appCheckKeyPair: CryptoKeyPair;
let authPublicJwk: JsonWebKey & { kid: string };
let appCheckPublicJwk: JsonWebKey & { kid: string };
let serviceAccountJson: string;

async function signJwt(
  privateKey: CryptoKey,
  kid: string,
  payload: Record<string, unknown>
): Promise<string> {
  const enc = new TextEncoder();
  const headerB64 = b64Url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })));
  const payloadB64 = b64Url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    enc.encode(`${headerB64}.${payloadB64}`)
  );
  return `${headerB64}.${payloadB64}.${b64Url(new Uint8Array(sig))}`;
}

async function createIdToken(
  uid: string,
  claims: { role?: string; restaurantId?: string } = {}
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return signJwt(authKeyPair.privateKey, 'auth-key-1', {
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: uid,
    iat: now,
    exp: now + 3600,
    ...claims,
  });
}

async function createAppCheckToken(
  projectNumber = PROJECT_NUMBER,
  appId = WEB_APP_ID
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return signJwt(appCheckKeyPair.privateKey, 'appcheck-key-1', {
    iss: `https://firebaseappcheck.googleapis.com/${projectNumber}`,
    aud: [`projects/${projectNumber}`],
    sub: appId,
    iat: now,
    exp: now + 3600,
  });
}

class InMemoryFirestoreRest {
  readonly docs = new Map<string, MockDocRecord>();
  private seq = 0;

  seed(relPath: string, data: Record<string, unknown>): void {
    this.seq += 1;
    this.docs.set(relPath, {
      fields: structuredClone(data),
      updateTime: `2026-11-23T00:00:${String(this.seq).padStart(2, '0')}Z`,
    });
  }

  getDoc(relPath: string): Record<string, unknown> | undefined {
    return this.docs.get(relPath)?.fields;
  }

  listSubcollection(prefix: string): Array<{ id: string; data: Record<string, unknown> }> {
    const out: Array<{ id: string; data: Record<string, unknown> }> = [];
    for (const [k, v] of this.docs.entries()) {
      if (k.startsWith(`${prefix}/`)) {
        const rest = k.slice(prefix.length + 1);
        if (!rest.includes('/')) {
          out.push({ id: rest, data: v.fields });
        }
      }
    }
    return out;
  }

  installFetchMock(): void {
    const docPrefix = `projects/${PROJECT_ID}/databases/(default)/documents/`;
    const apiPrefix = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(
          JSON.stringify({ access_token: 'mock-firestore-access-token', expires_in: 3600 }),
          { status: 200 }
        );
      }
      if (url.includes('securetoken@system.gserviceaccount.com')) {
        return new Response(JSON.stringify({ keys: [authPublicJwk] }), { status: 200 });
      }
      if (url === 'https://firebaseappcheck.googleapis.com/v1/jwks') {
        return new Response(JSON.stringify({ keys: [appCheckPublicJwk] }), { status: 200 });
      }
      if (url === `${apiPrefix}:beginTransaction`) {
        this.seq += 1;
        return new Response(JSON.stringify({ transaction: `tx-${this.seq}` }), { status: 200 });
      }
      if (url === `${apiPrefix}:rollback`) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url === `${apiPrefix}:commit`) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          writes?: Array<{
            update?: { name: string; fields: Record<string, Record<string, unknown>> };
            updateMask?: { fieldPaths?: string[] };
            delete?: string;
            currentDocument?: { exists?: boolean; updateTime?: string };
          }>;
        };
        const writes = body.writes ?? [];

        // Precondition pass
        for (const w of writes) {
          const fullName = w.update?.name ?? w.delete ?? '';
          const relPath = fullName.startsWith(docPrefix) ? fullName.slice(docPrefix.length) : fullName;
          const existing = this.docs.get(relPath);
          if (w.currentDocument?.exists === false && existing) {
            return new Response(JSON.stringify({ error: { status: 'ALREADY_EXISTS' } }), { status: 409 });
          }
          if (w.currentDocument?.exists === true && !existing) {
            return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 409 });
          }
          if (w.currentDocument?.updateTime && existing?.updateTime !== w.currentDocument.updateTime) {
            return new Response(JSON.stringify({ error: { status: 'ABORTED' } }), { status: 409 });
          }
        }

        // Apply pass
        for (const w of writes) {
          if (w.delete) {
            const relPath = w.delete.startsWith(docPrefix) ? w.delete.slice(docPrefix.length) : w.delete;
            this.docs.delete(relPath);
          } else if (w.update) {
            const relPath = w.update.name.startsWith(docPrefix)
              ? w.update.name.slice(docPrefix.length)
              : w.update.name;
            this.seq += 1;
            const incomingFields = decodeFsFields(w.update.fields);
            const existingFields = this.docs.get(relPath)?.fields ?? {};
            const fieldPaths = w.updateMask?.fieldPaths;
            const mergedFields = fieldPaths?.length
              ? { ...existingFields, ...incomingFields }
              : incomingFields;
            this.docs.set(relPath, {
              fields: mergedFields,
              updateTime: `2026-11-23T00:01:${String(this.seq).padStart(2, '0')}Z`,
            });
          }
        }
        return new Response(JSON.stringify({ writeResults: [] }), { status: 200 });
      }

      if (url.startsWith(`${apiPrefix}/`) && url.endsWith(':runQuery')) {
        const parentRel = url.slice(`${apiPrefix}/`.length, -':runQuery'.length);
        const queryBody = JSON.parse(String(init?.body || '{}')) as {
          structuredQuery?: {
            from?: Array<{ collectionId: string }>;
            where?: { fieldFilter?: { field: { fieldPath: string }; value: Record<string, unknown> } };
          };
        };
        const colId = queryBody.structuredQuery?.from?.[0]?.collectionId ?? '';
        const fieldPath = queryBody.structuredQuery?.where?.fieldFilter?.field.fieldPath;
        const targetVal = decodeFsVal(queryBody.structuredQuery?.where?.fieldFilter?.value);

        const prefix = `${parentRel}/${colId}/`;
        const matches: Array<{ document: { name: string; fields: Record<string, unknown> } }> = [];
        for (const [k, rec] of this.docs.entries()) {
          if (k.startsWith(prefix) && !k.slice(prefix.length).includes('/')) {
            if (!fieldPath || rec.fields[fieldPath] === targetVal) {
              matches.push({
                document: {
                  name: `${docPrefix}${k}`,
                  fields: encodeFsFields(rec.fields),
                },
              });
            }
          }
        }
        return new Response(
          JSON.stringify(matches.length > 0 ? matches : [{ readTime: new Date().toISOString() }]),
          { status: 200 }
        );
      }

      if (url.startsWith(`${apiPrefix}/`)) {
        const relWithQuery = url.slice(`${apiPrefix}/`.length);
        const relPath = relWithQuery.split('?')[0];
        const found = this.docs.get(relPath);
        if (!found) {
          return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
        }
        return new Response(
          JSON.stringify({
            name: `${docPrefix}${relPath}`,
            fields: encodeFsFields(found.fields),
            updateTime: found.updateTime,
          }),
          { status: 200 }
        );
      }

      throw new Error(`Unexpected fetch URL in posWorker test: ${url}`);
    });
  }
}

describe('Cloudflare Worker (cloudflare-worker/pos-worker.ts) security & billing regressions', () => {
  let fsMock: InMemoryFirestoreRest;
  let baseEnv: WorkerEnv;

  beforeAll(async () => {
    authKeyPair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    appCheckKeyPair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    const saKeyPair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    const exportedSaPkcs8 = await crypto.subtle.exportKey('pkcs8', saKeyPair.privateKey);
    serviceAccountJson = JSON.stringify({
      client_email: SA_EMAIL,
      private_key: arrayBufferToPem(exportedSaPkcs8),
      project_id: PROJECT_ID,
      token_uri: 'https://oauth2.googleapis.com/token',
    });

    authPublicJwk = { ...(await crypto.subtle.exportKey('jwk', authKeyPair.publicKey)), kid: 'auth-key-1' };
    appCheckPublicJwk = {
      ...(await crypto.subtle.exportKey('jwk', appCheckKeyPair.publicKey)),
      kid: 'appcheck-key-1',
    };
  });

  beforeEach(() => {
    resetWorkerCachesForTest();
    resetOrderApiCachesForTest();
    fsMock = new InMemoryFirestoreRest();
    fsMock.installFetchMock();

    baseEnv = {
      FIREBASE_PROJECT_ID: PROJECT_ID,
      FIREBASE_PROJECT_NUMBER: PROJECT_NUMBER,
      ALLOWED_APP_IDS: WEB_APP_ID,
      ALLOWED_ORIGINS: 'https://partner.aurevo.example',
      FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson,
    };

    fsMock.seed('restaurants/rest_a', {
      id: 'rest_a',
      slug: 'harbor-kitchen',
      ownerUid: 'owner_a',
      status: 'active',
      menuPublished: true,
      currency: 'INR',
    });
    fsMock.seed('restaurants/rest_a/categories/cat_vis', {
      id: 'cat_vis',
      restaurantId: 'rest_a',
      isVisible: true,
    });
    fsMock.seed('restaurants/rest_a/categories/cat_hidden', {
      id: 'cat_hidden',
      restaurantId: 'rest_a',
      isVisible: false,
    });
    fsMock.seed('restaurants/rest_a/menuItems/item_chai', {
      id: 'item_chai',
      restaurantId: 'rest_a',
      categoryId: 'cat_vis',
      name: 'Masala Chai',
      priceMinor: 15000,
      currency: 'INR',
      isPublished: true,
      isAvailable: true,
      categoryVisible: true,
    });
    fsMock.seed('restaurants/rest_a/menuItems/item_usd', {
      id: 'item_usd',
      restaurantId: 'rest_a',
      categoryId: 'cat_vis',
      name: 'Foreign Currency Coffee',
      priceMinor: 500,
      currency: 'USD',
      isPublished: true,
      isAvailable: true,
      categoryVisible: true,
    });
    fsMock.seed('restaurants/rest_a/menuItems/item_hidden_parent', {
      id: 'item_hidden_parent',
      restaurantId: 'rest_a',
      categoryId: 'cat_hidden',
      name: 'Hidden Category Special',
      priceMinor: 25000,
      currency: 'INR',
      isPublished: true,
      isAvailable: true,
      categoryVisible: true, // stale denormalized flag while live category is hidden
    });
    fsMock.seed('restaurants/rest_a/menuItems/item_wrong_tenant', {
      id: 'item_wrong_tenant',
      restaurantId: 'rest_other',
      categoryId: 'cat_vis',
      name: 'Tenant Leak Dish',
      priceMinor: 10000,
      currency: 'INR',
      isPublished: true,
      isAvailable: true,
      categoryVisible: true,
    });
    fsMock.seed('restaurants/rest_a/tables/tbl_01', {
      id: 'tbl_01',
      restaurantId: 'rest_a',
      tableNumber: '01',
      label: 'Table 01',
      seatCapacity: 4,
      active: true,
      activeSessionId: null,
      occupancyStatus: 'available',
    });
    fsMock.seed('restaurants/rest_a/settings/pos', {
      restaurantId: 'rest_a',
      taxMode: 'exclusive',
      taxLabel: 'GST',
      taxRateBps: 500,
      serviceChargeBps: 0,
      roundingMode: 'none',
    });
  });

  async function postWorker(
    path: string,
    body: Record<string, unknown>,
    opts: { origin?: string | null; uid?: string; claims?: { role?: string; restaurantId?: string }; appCheckToken?: string } = {}
  ): Promise<{ status: number; json: Record<string, unknown>; headers: Headers }> {
    const idToken = await createIdToken(opts.uid ?? 'guest_1', opts.claims);
    const appCheckToken = opts.appCheckToken ?? (await createAppCheckToken());
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      'X-Firebase-AppCheck': appCheckToken,
    };
    if (opts.origin !== null) {
      headers.Origin = opts.origin ?? ORIGIN_PROD;
    }
    const res = await worker.fetch(
      new Request(`https://aurevo-order-api.poppinzz1618.workers.dev${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      }),
      baseEnv
    );
    return {
      status: res.status,
      json: (await res.json()) as Record<string, unknown>,
      headers: res.headers,
    };
  }

  it('enforces strict exact-CSV Origin checks, rejects omitted/substring Origins on POST, and preserves production CORS', async () => {
    // 1. OPTIONS preflight for production domain
    const preflight = await worker.fetch(
      new Request('https://aurevo-order-api.poppinzz1618.workers.dev/orders', {
        method: 'OPTIONS',
        headers: { Origin: ORIGIN_PROD },
      }),
      baseEnv
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN_PROD);

    // 2. Omitted Origin on POST is rejected (fail closed)
    const noOrigin = await postWorker(
      '/orders',
      { restaurantId: 'rest_a', tableNumber: '01', items: [{ menuItemId: 'item_chai', quantity: 1 }] },
      { origin: null }
    );
    expect(noOrigin.status).toBe(403);
    expect((noOrigin.json.error as { code: string }).code).toBe('ORIGIN_DENIED');

    // 3. Substring match against ALLOWED_ORIGINS ("https://partner.aurevo.example") must be rejected
    const substringMatch = await postWorker(
      '/orders',
      { restaurantId: 'rest_a', tableNumber: '01', items: [{ menuItemId: 'item_chai', quantity: 1 }] },
      { origin: 'https://partner.aurevo' }
    );
    expect(substringMatch.status).toBe(403);

    const prefixSpoof = await postWorker(
      '/orders',
      { restaurantId: 'rest_a', tableNumber: '01', items: [{ menuItemId: 'item_chai', quantity: 1 }] },
      { origin: 'https://aurevo-50fac.web.app.attacker.com' }
    );
    expect(prefixSpoof.status).toBe(403);
    // Unauthorized origin is never reflected in CORS response header
    expect(prefixSpoof.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN_PROD);

    // 4. Exact match from ALLOWED_ORIGINS CSV succeeds
    const csvExact = await postWorker(
      '/orders',
      { restaurantId: 'rest_a', tableNumber: '01', items: [{ menuItemId: 'item_chai', quantity: 1 }] },
      { origin: 'https://partner.aurevo.example' }
    );
    expect(csvExact.status).toBe(200);
    expect(csvExact.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://partner.aurevo.example'
    );
  });

  it('verifies App Check against project number 752609462120 and rejects 100991243222 tokens', async () => {
    const wrongProjectToken = await createAppCheckToken('100991243222', WEB_APP_ID);
    const rejected = await postWorker(
      '/orders',
      { restaurantId: 'rest_a', tableNumber: '01', items: [{ menuItemId: 'item_chai', quantity: 1 }] },
      { appCheckToken: wrongProjectToken }
    );
    expect(rejected.status).toBe(401);

    const validToken = await createAppCheckToken('752609462120', WEB_APP_ID);
    const accepted = await postWorker(
      '/orders',
      { restaurantId: 'rest_a', tableNumber: '01', items: [{ menuItemId: 'item_chai', quantity: 1 }] },
      { appCheckToken: validToken }
    );
    expect(accepted.status).toBe(200);
  });

  it('enforces strict POST /orders validation parity and returns 409 on idempotency payload conflict', async () => {
    // Reject fractional, negative, string, zero, and >99 quantities (never silently coerce to 1)
    for (const badQty of [0, -2, 1.5, '2', 100, null]) {
      const res = await postWorker('/orders', {
        restaurantId: 'rest_a',
        tableNumber: '01',
        items: [{ menuItemId: 'item_chai', quantity: badQty }],
      });
      expect(res.status).toBe(400);
    }

    // Reject MAX_TOTAL_CART_UNITS > 200
    const overCartLimit = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [
        { menuItemId: 'item_chai', quantity: 99 },
        { menuItemId: 'item_chai', quantity: 99 },
        { menuItemId: 'item_chai', quantity: 3 },
      ],
    });
    expect(overCartLimit.status).toBe(400);

    // Reject currency mismatch
    const currencyMismatch = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [{ menuItemId: 'item_usd', quantity: 1 }],
    });
    expect(currencyMismatch.status).toBe(412);

    // Reject cross-tenant menu item
    const crossTenantItem = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [{ menuItemId: 'item_wrong_tenant', quantity: 1 }],
    });
    expect(crossTenantItem.status).toBe(403);

    // Reject hidden live parent category even if item.categoryVisible was stale true
    const hiddenCat = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [{ menuItemId: 'item_hidden_parent', quantity: 1 }],
    });
    expect(hiddenCat.status).toBe(412);

    // Reject mismatched table.restaurantId
    fsMock.seed('restaurants/rest_a/tables/tbl_bad', {
      id: 'tbl_bad',
      restaurantId: 'rest_other',
      tableNumber: '99',
      active: true,
    });
    const badTableTenant = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '99',
      items: [{ menuItemId: 'item_chai', quantity: 1 }],
    });
    expect(badTableTenant.status).toBe(412);

    // Idempotency: exact replay succeeds deduplicated, mutated payload returns HTTP 409
    const first = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [{ menuItemId: 'item_chai', quantity: 2, unitPriceMinor: 1 }],
      idempotencyKey: 'order_idem_key_001',
    });
    expect(first.status).toBe(200);
    expect(first.json.totalMinor).toBe(30000);
    expect(first.json.deduplicated).toBe(false);

    const replay = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [{ menuItemId: 'item_chai', quantity: 2 }],
      idempotencyKey: 'order_idem_key_001',
    });
    expect(replay.status).toBe(200);
    expect(replay.json.deduplicated).toBe(true);
    expect(replay.json.orderId).toBe(first.json.orderId);

    const conflict = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [{ menuItemId: 'item_chai', quantity: 3 }],
      idempotencyKey: 'order_idem_key_001',
    });
    expect(conflict.status).toBe(409);
  });

  it('prevents duplicate/paid-bill overwrites, voids draft bills cleanly, rejects voided-bill payments, and writes posAuditLogs', async () => {
    const ownerOpts = {
      uid: 'owner_a',
      claims: { role: 'restaurant_owner', restaurantId: 'rest_a' },
    };

    // 1. Place verified order -> opens session & logs session_opened
    const ord = await postWorker('/orders', {
      restaurantId: 'rest_a',
      tableNumber: '01',
      items: [{ menuItemId: 'item_chai', quantity: 2 }], // 30000 minor
      idempotencyKey: 'order_pos_flow_01',
    });
    expect(ord.status).toBe(200);
    const sessionId = String(ord.json.tableSessionId);

    // 2. Seed an unpaid DRAFT bill on activeBillId -> generating finalized bill voids the draft
    fsMock.seed('restaurants/rest_a/bills/bill_draft_1', {
      id: 'bill_draft_1',
      restaurantId: 'rest_a',
      billNumber: 'INV-2026-000000',
      tableSessionId: sessionId,
      tableId: 'tbl_01',
      tableNumber: '01',
      status: 'draft',
      paymentStatus: 'unpaid',
      paidMinor: 0,
      totalMinor: 31500,
      balanceDueMinor: 31500,
    });
    const sessionDoc = fsMock.getDoc(`restaurants/rest_a/tableSessions/${sessionId}`)!;
    fsMock.seed(`restaurants/rest_a/tableSessions/${sessionId}`, {
      ...sessionDoc,
      activeBillId: 'bill_draft_1',
    });

    const billRes = await postWorker(
      '/pos/bills/generate',
      {
        restaurantId: 'rest_a',
        tableSessionId: sessionId,
        idempotencyKey: 'bill_gen_idem_001',
      },
      ownerOpts
    );
    expect(billRes.status).toBe(200);
    expect(billRes.json.deduplicated).toBe(false);
    const generatedBill = billRes.json.bill as { id: string; totalMinor: number };
    expect(generatedBill.totalMinor).toBe(31500);
    // Draft bill was voided atomically
    expect(fsMock.getDoc('restaurants/rest_a/bills/bill_draft_1')?.status).toBe('voided');

    // 3. Payment against the voided draft bill MUST be rejected (412)
    const payVoided = await postWorker(
      '/pos/payments/record',
      {
        restaurantId: 'rest_a',
        billId: 'bill_draft_1',
        method: 'cash',
        amountMinor: 31500,
        idempotencyKey: 'pay_voided_attempt_1',
      },
      ownerOpts
    );
    expect(payVoided.status).toBe(412);

    // 4. Duplicate bill generation: same key deduplicates, different key against active finalized bill fails (412)
    const billReplay = await postWorker(
      '/pos/bills/generate',
      {
        restaurantId: 'rest_a',
        tableSessionId: sessionId,
        idempotencyKey: 'bill_gen_idem_001',
      },
      ownerOpts
    );
    expect(billReplay.status).toBe(200);
    expect(billReplay.json.deduplicated).toBe(true);

    const duplicateBillDiffKey = await postWorker(
      '/pos/bills/generate',
      {
        restaurantId: 'rest_a',
        tableSessionId: sessionId,
        idempotencyKey: 'bill_gen_idem_002',
      },
      ownerOpts
    );
    expect(duplicateBillDiffKey.status).toBe(412);

    // 5. Partial payment validation (reject invalid/over-cap amountMinor) and paid-bill overwrite protection
    const badAmount = await postWorker(
      '/pos/payments/record',
      {
        restaurantId: 'rest_a',
        billId: generatedBill.id,
        method: 'cash',
        amountMinor: 100_000_001,
        idempotencyKey: 'pay_too_large_01',
      },
      ownerOpts
    );
    expect(badAmount.status).toBe(400);

    const partialPay = await postWorker(
      '/pos/payments/record',
      {
        restaurantId: 'rest_a',
        billId: generatedBill.id,
        method: 'cash',
        amountMinor: 10000,
        tenderedMinor: 10000,
        idempotencyKey: 'pay_partial_0001',
      },
      ownerOpts
    );
    expect(partialPay.status).toBe(200);
    expect((partialPay.json.bill as { paymentStatus: string }).paymentStatus).toBe(
      'partially_paid'
    );

    // Generating a new bill after partial payment must fail (412)
    const overwritePartial = await postWorker(
      '/pos/bills/generate',
      {
        restaurantId: 'rest_a',
        tableSessionId: sessionId,
        idempotencyKey: 'bill_gen_idem_003',
      },
      ownerOpts
    );
    expect(overwritePartial.status).toBe(412);

    // Final UPI settlement + print + closure
    const finalPay = await postWorker(
      '/pos/payments/record',
      {
        restaurantId: 'rest_a',
        billId: generatedBill.id,
        method: 'upi',
        amountMinor: 21500,
        referenceId: 'UTR123456',
        idempotencyKey: 'pay_final_0001',
      },
      ownerOpts
    );
    expect(finalPay.status).toBe(200);
    expect((finalPay.json.bill as { paymentStatus: string }).paymentStatus).toBe('paid');

    const printed = await postWorker(
      '/pos/bills/printed',
      { restaurantId: 'rest_a', billId: generatedBill.id },
      ownerOpts
    );
    expect(printed.status).toBe(200);
    expect(printed.json.printCount).toBe(1);
    expect(printed.json.tableReleased).toBe(true);
    expect(fsMock.getDoc('restaurants/rest_a/tableSessions/' + sessionId)?.status).toBe('closed');
    expect(fsMock.getDoc('restaurants/rest_a/tables/tbl_01')?.occupancyStatus).toBe('available');
    expect(fsMock.getDoc('restaurants/rest_a/tables/tbl_01')?.activeSessionId).toBeNull();
    expect(fsMock.getDoc('restaurants/rest_a/tableActiveLocks/tbl_01')).toBeUndefined();

    const closed = await postWorker(
      '/pos/sessions/close',
      { restaurantId: 'rest_a', tableSessionId: sessionId },
      ownerOpts
    );
    expect(closed.status).toBe(200);
    expect(closed.json.status).toBe('closed');

    // A fresh table session can be billed and released without any payment API call.
    const nextOrder = await postWorker(
      '/orders',
      {
        restaurantId: 'rest_a',
        tableNumber: '01',
        items: [{ menuItemId: 'item_chai', quantity: 1 }],
        idempotencyKey: 'next_customer_order_001',
      }
    );
    expect(nextOrder.status).toBe(200);
    const nextSessionId = String(nextOrder.json.tableSessionId);
    const unpaidBill = await postWorker(
      '/pos/bills/generate',
      {
        restaurantId: 'rest_a',
        tableSessionId: nextSessionId,
        idempotencyKey: 'bill_no_payment_001',
      },
      ownerOpts
    );
    expect(unpaidBill.status).toBe(200);
    const unpaidBillId = String((unpaidBill.json.bill as { id: string }).id);
    const printedWithoutPayment = await postWorker(
      '/pos/bills/printed',
      { restaurantId: 'rest_a', billId: unpaidBillId },
      ownerOpts
    );
    expect(printedWithoutPayment.status).toBe(200);
    expect(printedWithoutPayment.json.tableReleased).toBe(true);
    expect(fsMock.getDoc('restaurants/rest_a/tableSessions/' + nextSessionId)?.status).toBe('closed');
    expect(fsMock.getDoc('restaurants/rest_a/tables/tbl_01')?.occupancyStatus).toBe('available');
    expect(fsMock.getDoc('restaurants/rest_a/tableActiveLocks/tbl_01')).toBeUndefined();

    // Audit trail contains tenant-scoped server logs for session, void, bill, payment, print, close
    const auditActions = fsMock
      .listSubcollection('restaurants/rest_a/posAuditLogs')
      .map((a) => a.data.action);
    expect(auditActions).toEqual(
      expect.arrayContaining([
        'session_opened',
        'bill_voided',
        'bill_generated',
        'payment_recorded',
        'bill_printed',
        'session_closed_after_bill_print',
      ])
    );
  });

  it('ignores stale tableActiveLocks pointing to closed/voided sessions in GET /table-context and validates order restaurantId on bill gen', async () => {
    // 1. Seed a stale lock pointing to a closed session
    fsMock.seed('restaurants/rest_a/tableSessions/sess_closed', {
      id: 'sess_closed',
      restaurantId: 'rest_a',
      tableId: 'tbl_01',
      tableNumber: '01',
      status: 'closed',
    });
    fsMock.seed('restaurants/rest_a/tableActiveLocks/tbl_01', {
      tableId: 'tbl_01',
      tableNumber: '01',
      sessionId: 'sess_closed',
      status: 'open',
    });

    const ctxRes = await worker.fetch(
      new Request(
        'https://aurevo-order-api.poppinzz1618.workers.dev/table-context?restaurantId=rest_a&tableNumber=01',
        { method: 'GET', headers: { Origin: ORIGIN_PROD } }
      ),
      baseEnv
    );
    expect(ctxRes.status).toBe(200);
    const ctxJson = (await ctxRes.json()) as Record<string, unknown>;
    expect(ctxJson.occupancyStatus).toBe('available');
    expect(ctxJson.activeSessionId).toBeNull();
    expect(ctxJson.acceptingOrders).toBe(true);

    // 2. Order with mismatched restaurantId inside session triggers 403 during bill generation
    fsMock.seed('restaurants/rest_a/orders/ord_foreign', {
      id: 'ord_foreign',
      restaurantId: 'rest_other',
      pricingVerified: true,
      status: 'pending',
      items: [{ menuItemId: 'item_chai', name: 'Chai', unitPriceMinor: 15000, quantity: 1 }],
    });
    fsMock.seed('restaurants/rest_a/tableSessions/sess_bad_order', {
      id: 'sess_bad_order',
      restaurantId: 'rest_a',
      tableId: 'tbl_01',
      tableNumber: '01',
      status: 'open',
      orderIds: ['ord_foreign'],
      activeOrderCount: 1,
      activeBillId: null,
    });

    const badBill = await postWorker(
      '/pos/bills/generate',
      {
        restaurantId: 'rest_a',
        tableSessionId: 'sess_bad_order',
        idempotencyKey: 'bill_bad_order_01',
      },
      { uid: 'owner_a', claims: { role: 'restaurant_owner', restaurantId: 'rest_a' } }
    );
    expect(badBill.status).toBe(403);
  });

  it('synchronizes workers/order-api/src/index.ts and covers /pos/sessions/open, /pos/sessions/request-bill, and /pos/sessions/reopen', async () => {
    const ownerIdToken = await createIdToken('owner_a', {
      role: 'restaurant_owner',
      restaurantId: 'rest_a',
    });
    const appCheckToken = await createAppCheckToken();
    const callOrderApi = async (path: string, body: Record<string, unknown>) => {
      const res = await orderApiWorker.fetch(
        new Request(`https://aurevo-order-api.poppinzz1618.workers.dev${path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: ORIGIN_PROD,
            Authorization: `Bearer ${ownerIdToken}`,
            'X-Firebase-AppCheck': appCheckToken,
          },
          body: JSON.stringify(body),
        }),
        baseEnv
      );
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    };

    // 1. Open walk-in session
    const opened = await callOrderApi('/pos/sessions/open', {
      restaurantId: 'rest_a',
      tableId: 'tbl_01',
    });
    expect(opened.status).toBe(200);
    const sessionId = String(opened.json.id);
    expect(opened.json.status).toBe('open');
    expect(fsMock.getDoc('restaurants/rest_a/tables/tbl_01')?.occupancyStatus).toBe('occupied');

    // 2. Request bill
    const reqBill = await callOrderApi('/pos/sessions/request-bill', {
      restaurantId: 'rest_a',
      tableSessionId: sessionId,
    });
    expect(reqBill.status).toBe(200);
    expect(reqBill.json.status).toBe('bill_requested');
    expect(fsMock.getDoc('restaurants/rest_a/tables/tbl_01')?.occupancyStatus).toBe('bill_requested');

    // 3. Seed an unpaid finalized bill and reopen session -> voids unpaid bill cleanly
    fsMock.seed('restaurants/rest_a/bills/bill_unpaid_1', {
      id: 'bill_unpaid_1',
      restaurantId: 'rest_a',
      billNumber: 'INV-2026-000010',
      tableSessionId: sessionId,
      tableId: 'tbl_01',
      tableNumber: '01',
      status: 'finalized',
      paymentStatus: 'unpaid',
      paidMinor: 0,
      totalMinor: 15000,
      balanceDueMinor: 15000,
    });
    const curSess = fsMock.getDoc(`restaurants/rest_a/tableSessions/${sessionId}`)!;
    fsMock.seed(`restaurants/rest_a/tableSessions/${sessionId}`, {
      ...curSess,
      activeBillId: 'bill_unpaid_1',
      status: 'payment_pending',
    });

    const reopened = await callOrderApi('/pos/sessions/reopen', {
      restaurantId: 'rest_a',
      tableSessionId: sessionId,
    });
    expect(reopened.status).toBe(200);
    expect(reopened.json.status).toBe('open');
    expect(reopened.json.activeBillId).toBeNull();
    expect(fsMock.getDoc('restaurants/rest_a/bills/bill_unpaid_1')?.status).toBe('voided');
    expect(fsMock.getDoc('restaurants/rest_a/tables/tbl_01')?.occupancyStatus).toBe('occupied');

    // 4. Audit trail recorded open -> bill_requested -> bill_voided -> session_reopened
    const actions = fsMock
      .listSubcollection('restaurants/rest_a/posAuditLogs')
      .map((a) => a.data.action);
    expect(actions).toEqual(
      expect.arrayContaining(['session_opened', 'bill_requested', 'bill_voided', 'session_reopened'])
    );
  });

  it('reduces pending order quantities atomically, preserves original items, recalculates totals, and writes cancellation audit', async () => {
    const ownerIdToken = await createIdToken('owner_a', {
      role: 'restaurant_owner',
      restaurantId: 'rest_a',
    });
    const appCheckToken = await createAppCheckToken();
    fsMock.seed('restaurants/rest_a/tableSessions/session_edit_1', {
      id: 'session_edit_1',
      restaurantId: 'rest_a',
      tableId: 'tbl_01',
      tableNumber: '01',
      status: 'open',
      activeBillId: null,
      activeOrderCount: 1,
      runningSubtotalMinor: 20000,
      orderIds: ['order_edit_1'],
    });
    fsMock.seed('restaurants/rest_a/orders/order_edit_1', {
      id: 'order_edit_1',
      restaurantId: 'rest_a',
      tableNumber: '01',
      tableId: 'tbl_01',
      tableSessionId: 'session_edit_1',
      roundNumber: 1,
      status: 'confirmed',
      billId: null,
      items: [{ menuItemId: 'item_chai', name: 'Masala Chai', unitPriceMinor: 10000, quantity: 2 }],
      subtotalMinor: 20000,
      taxMinor: 1000,
      totalMinor: 21000,
      currency: 'INR',
      createdAt: '2026-11-26T10:00:00.000Z',
    });

    const res = await orderApiWorker.fetch(
      new Request('https://aurevo-order-api.poppinzz1618.workers.dev/pos/orders/modify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN_PROD,
          Authorization: `Bearer ${ownerIdToken}`,
          'X-Firebase-AppCheck': appCheckToken,
        },
        body: JSON.stringify({
          restaurantId: 'rest_a',
          orderId: 'order_edit_1',
          items: [{ menuItemId: 'item_chai', quantity: 1 }],
          reason: 'Customer changed their mind',
        }),
      }),
      baseEnv
    );
    expect(res.status).toBe(200);
    const updated = (await res.json()) as Record<string, unknown>;
    expect((updated.items as Array<{ quantity: number }>)[0].quantity).toBe(1);
    expect((updated.originalItems as Array<{ quantity: number }>)[0].quantity).toBe(2);
    expect(updated.subtotalMinor).toBe(10000);
    expect(updated.taxMinor).toBe(500);
    expect(updated.totalMinor).toBe(10500);
    expect(fsMock.getDoc('restaurants/rest_a/orders/order_edit_1')?.createdAt).toBe('2026-11-26T10:00:00.000Z');
    const cancellations = updated.itemCancellations as Array<{ cancelledQuantity: number; amountMinor: number; reason: string }>;
    expect(cancellations).toHaveLength(1);
    expect(cancellations[0]).toMatchObject({
      cancelledQuantity: 1,
      amountMinor: 10000,
      reason: 'Customer changed their mind',
    });
    expect(fsMock.getDoc('restaurants/rest_a/tableSessions/session_edit_1')?.runningSubtotalMinor).toBe(10000);
    expect(fsMock.getDoc('restaurants/rest_a/tableSessions/session_edit_1')?.activeOrderCount).toBe(1);
    expect(fsMock.listSubcollection('restaurants/rest_a/posAuditLogs').map((entry) => entry.data.action))
      .toContain('order_items_modified');
  });

  it('rejects order item modification after preparation has started', async () => {
    const ownerIdToken = await createIdToken('owner_a', {
      role: 'restaurant_owner',
      restaurantId: 'rest_a',
    });
    const appCheckToken = await createAppCheckToken();
    fsMock.seed('restaurants/rest_a/tableSessions/session_locked_1', {
      id: 'session_locked_1',
      restaurantId: 'rest_a',
      status: 'open',
      activeBillId: null,
      activeOrderCount: 1,
      runningSubtotalMinor: 20000,
    });
    fsMock.seed('restaurants/rest_a/orders/order_locked_1', {
      id: 'order_locked_1',
      restaurantId: 'rest_a',
      tableSessionId: 'session_locked_1',
      status: 'preparing',
      billId: null,
      items: [{ menuItemId: 'item_chai', name: 'Masala Chai', unitPriceMinor: 10000, quantity: 2 }],
      subtotalMinor: 20000,
      taxMinor: 1000,
      totalMinor: 21000,
    });
    const res = await orderApiWorker.fetch(
      new Request('https://aurevo-order-api.poppinzz1618.workers.dev/pos/orders/modify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN_PROD,
          Authorization: `Bearer ${ownerIdToken}`,
          'X-Firebase-AppCheck': appCheckToken,
        },
        body: JSON.stringify({
          restaurantId: 'rest_a',
          orderId: 'order_locked_1',
          items: [{ menuItemId: 'item_chai', quantity: 1 }],
          reason: 'Customer changed their mind',
        }),
      }),
      baseEnv
    );
    expect(res.status).toBe(412);
    expect(fsMock.getDoc('restaurants/rest_a/orders/order_locked_1')?.subtotalMinor).toBe(20000);
  });

});