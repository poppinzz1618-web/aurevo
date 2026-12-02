/**
 * AUREVO Spark-Safe Cloudflare Worker — Smart POS & Verified Order API
 * Production redeploy marker: ensure the merged main-branch registration fixes are deployed.
 *
 * Designed for direct deployment to `aurevo-order-api.poppinzz1618.workers.dev`
 * (zero Node.js built-ins; uses Web Crypto RS256 + Firestore v1 REST transactions).
 *
 * Required Worker Environment Variables & Secrets:
 *   - FIREBASE_PROJECT_ID (var, e.g. "aurevo-50fac")
 *   - FIREBASE_PROJECT_NUMBER (var, verified "752609462120" for aurevo-50fac)
 *   - ALLOWED_APP_IDS (var, comma-separated Firebase Web App IDs allowlist)
 *   - ALLOWED_ORIGINS (var, comma-separated exact CORS origins allowlist)
 *   - FIREBASE_SERVICE_ACCOUNT_JSON (SECRET — never commit or place in wrangler.toml)
 */

export interface WorkerEnv {
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_PROJECT_NUMBER?: string;
  ALLOWED_APP_IDS?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON: string;
  ALLOWED_ORIGINS?: string;
}

const DEFAULT_PROJECT_ID = 'aurevo-50fac';
const DEFAULT_PROJECT_NUMBER = '752609462120';

const DEFAULT_ALLOWED_ORIGINS = new Set([
  'https://aurevo-50fac.web.app',
  'https://aurevo-50fac.firebaseapp.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const TABLE_NUMBER_REGEX = /^[a-zA-Z0-9_-]{1,24}$/;
const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;
const CURRENCY_REGEX = /^[A-Z]{3}$/;

const MAX_CART_LINES = 20;
const MAX_LINE_QUANTITY = 99;
const MAX_TOTAL_CART_UNITS = 200;
const MAX_PRICE_MINOR = 100_000_000;
const MAX_ITEM_NOTES_LENGTH = 200;
const MAX_CUSTOMER_NOTES_LENGTH = 400;

const ORDER_RATE_LIMIT_MAX_ORDERS = 5;
const ORDER_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const FORBIDDEN_CARD_KEYS = new Set([
  'cardnumber',
  'pan',
  'cvv',
  'cvc',
  'securitycode',
  'expiry',
  'expirymonth',
  'expiryyear',
  'pin',
]);

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>
  ) {
    super(message);
  }
}

interface AccessTokenCache {
  token: string;
  expiresAtMs: number;
  clientEmail: string;
  projectId: string;
}
let cachedSaToken: AccessTokenCache | null = null;
const jwksCache = new Map<string, { expiresAtMs: number; keys: JsonWebKey[] }>();

/** Resets module-level token/JWKS caches (intended for isolated unit tests). */
export function resetWorkerCachesForTest(): void {
  cachedSaToken = null;
  jwksCache.clear();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function utf8Bytes(str: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(str);
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  copy.set(encoded);
  return copy;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const padded = input
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(input.length / 4) * 4, '=');
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', utf8Bytes(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleAccessToken(
  env: WorkerEnv
): Promise<{ token: string; projectId: string }> {
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    throw new ApiError(500, 'internal', 'Worker service account credentials are not configured.');
  }
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON) as {
    client_email: string;
    private_key: string;
    project_id?: string;
    token_uri?: string;
  };
  const projectId = env.FIREBASE_PROJECT_ID || sa.project_id || DEFAULT_PROJECT_ID;
  // Temporary, non-secret identity diagnostic: never log credential material or tokens.
  console.info('AUREVO_FIRESTORE_IDENTITY_DIAGNOSTIC', {
    serviceAccountEmail: sa.client_email || null,
    credentialProjectId: sa.project_id || null,
    firestoreProjectId: projectId,
  });
  const nowSec = Math.floor(Date.now() / 1000);

  if (
    cachedSaToken &&
    cachedSaToken.clientEmail === sa.client_email &&
    cachedSaToken.projectId === projectId &&
    cachedSaToken.expiresAtMs - 60_000 > Date.now()
  ) {
    return { token: cachedSaToken.token, projectId };
  }

  const header = base64UrlEncode(utf8Bytes(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = base64UrlEncode(
    utf8Bytes(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    utf8Bytes(signingInput)
  );
  const assertion = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new ApiError(502, 'unavailable', 'Failed to obtain Firestore service token.');
  }
  const tokenJson = (await tokenRes.json()) as { access_token: string; expires_in?: number };
  cachedSaToken = {
    clientEmail: sa.client_email,
    projectId,
    token: tokenJson.access_token,
    expiresAtMs: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
  };
  return { token: tokenJson.access_token, projectId };
}


async function lookupAuthAccount(accessToken: string, projectId: string, uid: string): Promise<{ email: string; emailVerified: boolean; customClaims: Record<string, unknown> }> {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:lookup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: [uid], targetProjectId: projectId }),
  });
  if (!response.ok) {
    const rawBody = await response.text().catch(() => '');
    let upstream: { error?: { code?: number | string; status?: string; message?: string; details?: unknown[] } } | null = null;
    try { const parsed: unknown = JSON.parse(rawBody); upstream = parsed as { error?: { code?: number | string; status?: string; message?: string; details?: unknown[] } }; } catch { upstream = null; }
    const upstreamCode = String(upstream?.error?.status || upstream?.error?.code || 'UNKNOWN');
    const upstreamMessage = String(upstream?.error?.message || rawBody || 'No response body').replace(/\s+/g, ' ').slice(0, 400);
    console.error('Firebase owner account lookup failed', { status: response.status, upstreamCode, upstreamMessage });
    throw new ApiError(502, 'unavailable', `Unable to verify the Firebase owner account. Google Auth error: ${upstreamCode} — ${upstreamMessage}`, { upstreamStatus: response.status, upstreamCode });
  }
  const payload = await response.json() as { users?: Array<{ email?: string; emailVerified?: boolean; customAttributes?: string }> };
  const account = payload.users?.[0];
  if (!account) throw new ApiError(404, 'not-found', 'Firebase owner account not found.');
  let customClaims: Record<string, unknown> = {};
  if (account.customAttributes) {
    try { customClaims = JSON.parse(account.customAttributes) as Record<string, unknown>; } catch { throw new ApiError(502, 'unavailable', 'Owner custom claims are malformed.'); }
  }
  return { email: String(account.email || '').trim().toLowerCase(), emailVerified: account.emailVerified === true, customClaims };
}

async function writeAuthCustomClaims(accessToken: string, projectId: string, uid: string, claims: Record<string, unknown>): Promise<void> {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:update`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, customAttributes: JSON.stringify(claims), targetProjectId: projectId }),
  });
  if (!response.ok) throw new ApiError(502, 'unavailable', 'Unable to update Firebase owner permissions.');
}

function cleanRegistrationText(value: unknown, label: string, max: number, required = false): string {
  if (typeof value !== 'string') throw new ApiError(400, 'invalid-argument', `${label} must be text.`);
  const result = value.trim();
  if ((required && !result) || result.length > max) throw new ApiError(400, 'invalid-argument', `${label}${required ? ' is required.' : ' is too long.'}`);
  return result;
}

function registrationSlug(value: string): string {
  // Strip only Unicode combining marks; do not consume ordinary ASCII letters.
  const normalized = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const slug = normalized.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 65);
  if (slug.length < 2) throw new ApiError(400, 'invalid-argument', 'Restaurant name must produce a valid public URL.');
  return slug;
}

async function fetchJwksKeys(jwksUrl: string): Promise<JsonWebKey[]> {
  const cached = jwksCache.get(jwksUrl);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.keys;
  }
  const res = await fetch(jwksUrl);
  if (!res.ok) {
    throw new ApiError(502, 'unavailable', 'Unable to fetch token verification keys.');
  }
  const json = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  jwksCache.set(jwksUrl, { keys, expiresAtMs: Date.now() + 300_000 });
  return keys;
}

async function verifyRs256Jwt(
  token: string,
  jwksUrl: string
): Promise<Record<string, unknown>> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new ApiError(401, 'unauthenticated', 'Malformed JWT.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64))) as {
      alg?: string;
      kid?: string;
    };
    payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(payloadB64))
    ) as Record<string, unknown>;
  } catch {
    throw new ApiError(401, 'unauthenticated', 'Malformed JWT encoding.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new ApiError(401, 'unauthenticated', 'Unsupported JWT signature algorithm.');
  }

  const keys = await fetchJwksKeys(jwksUrl);
  const matchingKey = keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!matchingKey) {
    throw new ApiError(401, 'unauthenticated', 'Signing key not found for JWT.');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    matchingKey,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlDecode(sigB64),
    utf8Bytes(`${headerB64}.${payloadB64}`)
  );
  if (!valid) {
    throw new ApiError(401, 'unauthenticated', 'Invalid JWT signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new ApiError(401, 'unauthenticated', 'Token has expired.');
  }

  return payload;
}

async function verifyFirebaseIdToken(
  authHeader: string | null,
  projectId: string
): Promise<{ uid: string; role: string | null; restaurantId: string | null; email: string; emailVerified: boolean }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new ApiError(401, 'unauthenticated', 'Authorization Bearer token is required.');
  }
  const token = authHeader.slice(7).trim();
  const payload = await verifyRs256Jwt(
    token,
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== 'string' ||
    !SAFE_ID_REGEX.test(payload.sub)
  ) {
    throw new ApiError(401, 'unauthenticated', 'Invalid Firebase Auth token claims.');
  }
  return {
    uid: payload.sub,
    role: typeof payload.role === 'string' ? payload.role : null,
    restaurantId: typeof payload.restaurantId === 'string' ? payload.restaurantId : null,
    email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
    emailVerified: payload.email_verified === true,
  };
}

async function verifyFirebaseAppCheckToken(
  tokenHeader: string | null,
  env: WorkerEnv
): Promise<{ appId: string; exp: number }> {
  if (!tokenHeader || !tokenHeader.trim()) {
    throw new ApiError(
      401,
      'unauthenticated',
      'X-Firebase-AppCheck header is required.'
    );
  }
  const payload = await verifyRs256Jwt(
    tokenHeader.trim(),
    'https://firebaseappcheck.googleapis.com/v1/jwks'
  );
  const projectNumber = (env.FIREBASE_PROJECT_NUMBER || DEFAULT_PROJECT_NUMBER).trim();
  const expectedAud = `projects/${projectNumber}`;
  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];
  if (
    payload.iss !== `https://firebaseappcheck.googleapis.com/${projectNumber}` ||
    !audList.includes(expectedAud) ||
    typeof payload.sub !== 'string'
  ) {
    throw new ApiError(401, 'unauthenticated', 'Invalid Firebase App Check token.');
  }

  if (env.ALLOWED_APP_IDS) {
    const allowed = env.ALLOWED_APP_IDS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowed.length > 0 && !allowed.includes(payload.sub)) {
      throw new ApiError(403, 'permission-denied', 'App ID is not allowlisted.');
    }
  }

  return { appId: payload.sub, exp: Number(payload.exp ?? 0) };
}

// ---------- Strict Exact CSV Origin & CORS Handling ----------

export function getAllowedOrigins(env: WorkerEnv): Set<string> {
  const allowed = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  for (const entry of (env.ALLOWED_ORIGINS || '').split(',')) {
    const trimmed = entry.trim();
    if (trimmed) {
      allowed.add(trimmed);
    }
  }
  return allowed;
}

export function isAllowedOrigin(origin: string | null, env: WorkerEnv): boolean {
  if (!origin) return false;
  const trimmed = origin.trim();
  if (!trimmed) return false;
  return getAllowedOrigins(env).has(trimmed);
}

export function buildCorsHeaders(
  origin: string | null,
  env: WorkerEnv
): Record<string, string> {
  const allowedOrigin =
    origin && isAllowedOrigin(origin, env)
      ? origin.trim()
      : 'https://aurevo-50fac.web.app';
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Firebase-AppCheck',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

// ---------- Firestore v1 REST Value Codec & Transaction Runner ----------

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

const SERVER_TS_MARKER = { __serverTimestamp: true } as const;

function decodeValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((entry) => decodeValue(entry));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return undefined;
}

function encodeValue(val: unknown, nowIso: string): FirestoreValue {
  if (val === SERVER_TS_MARKER) {
    return { timestampValue: nowIso };
  }
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((entry) => encodeValue(entry, nowIso)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeValue(v, nowIso);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function encodeFields(
  obj: Record<string, unknown>,
  nowIso: string
): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = encodeValue(v, nowIso);
    }
  }
  return fields;
}

class RestFirestoreTxAdapter {
  private readonly apiBase: string;
  private readonly docBase: string;

  constructor(
    private readonly projectId: string,
    private readonly accessToken: string
  ) {
    this.apiBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
    this.docBase = `projects/${projectId}/databases/(default)/documents`;
  }

  randomId(): string {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }

  async findTableByNumber(
    restaurantId: string,
    tableNumber: string
  ): Promise<{ id: string } | null> {
    const res = await fetch(`${this.apiBase}/restaurants/${restaurantId}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'tables' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'tableNumber' },
              op: 'EQUAL',
              value: { stringValue: tableNumber },
            },
          },
          limit: 5,
        },
      }),
    });
    if (!res.ok) {
      const upstreamBody = await res.text().catch(() => '');
      console.error('Firestore table lookup failed', {
        restaurantId,
        tableNumber,
        status: res.status,
        statusText: res.statusText,
        body: upstreamBody.slice(0, 1200),
      });
      throw new ApiError(
        502,
        'FIRESTORE_TABLE_QUERY_FAILED',
        `Firestore table lookup failed (HTTP ${res.status}). Check Worker logs for the upstream reason.`,
        { upstreamStatus: res.status }
      );
    }
    const rows = (await res.json()) as Array<{
      document?: { name: string; fields?: Record<string, FirestoreValue> };
    }>;
    const docs = rows.filter((r) => Boolean(r.document?.name));
    if (docs.length === 0) return null;
    const preferred =
      docs.find((r) => r.document?.fields?.active && decodeValue(r.document.fields.active) === true) ??
      docs[0];
    const parts = preferred.document!.name.split('/');
    return { id: parts[parts.length - 1] };
  }

  async listCollection(relPath: string): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
    const all: Array<{ id: string; data: Record<string, unknown> }> = [];
    let pageToken = '';
    for (let page = 0; page < 20; page += 1) {
      const query = new URLSearchParams({ pageSize: '100' });
      if (pageToken) query.set('pageToken', pageToken);
      const res = await fetch(`${this.apiBase}/${relPath}?${query.toString()}`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      });
      if (!res.ok) throw new ApiError(502, 'unavailable', `Unable to list ${relPath}.`);
      const payload = (await res.json()) as {
        documents?: Array<{ name: string; fields?: Record<string, FirestoreValue> }>;
        nextPageToken?: string;
      };
      for (const document of payload.documents ?? []) {
        const data: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(document.fields ?? {})) data[key] = decodeValue(value);
        all.push({ id: document.name.split('/').pop() || '', data });
      }
      pageToken = payload.nextPageToken || '';
      if (!pageToken) break;
    }
    return all;
  }

  async runTransaction<T>(fn: (tx: RestTxSession) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const beginRes = await fetch(`${this.apiBase}:beginTransaction`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ options: { readWrite: {} } }),
      });
      if (!beginRes.ok) {
        throw new ApiError(502, 'unavailable', 'Unable to begin Firestore transaction.');
      }
      const { transaction } = (await beginRes.json()) as { transaction: string };
      const session = new RestTxSession(
        this.apiBase,
        this.docBase,
        this.accessToken,
        transaction
      );

      try {
        const result = await fn(session);
        const commitRes = await fetch(`${this.apiBase}:commit`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            transaction,
            writes: session.writes,
          }),
        });
        if (commitRes.ok) {
          return result;
        }
        if (commitRes.status === 409 && attempt < 3) {
          continue;
        }
        throw new ApiError(
          commitRes.status === 409 ? 409 : 500,
          commitRes.status === 409 ? 'aborted' : 'internal',
          'Transaction commit failed due to concurrent update.'
        );
      } catch (err) {
        await fetch(`${this.apiBase}:rollback`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ transaction }),
        }).catch(() => {});
        throw err;
      }
    }
    throw new ApiError(409, 'aborted', 'Concurrent transaction retries exceeded.');
  }
}

class RestTxSession {
  readonly writes: Array<Record<string, unknown>> = [];
  readonly nowIso = new Date().toISOString();

  constructor(
    private readonly apiBase: string,
    private readonly docBase: string,
    private readonly accessToken: string,
    private readonly txToken: string
  ) {}

  async listCollection(relPath: string): Promise<Array<{ id:string; data:Record<string,unknown>; updateTime?:string }>> {
    const all: Array<{ id:string; data:Record<string,unknown>; updateTime?:string }> = [];
    let pageToken = '';
    for (let page = 0; page < 20; page += 1) {
      const query = new URLSearchParams({ pageSize:'100', transaction:this.txToken });
      if (pageToken) query.set('pageToken', pageToken);
      const res = await fetch(`${this.apiBase}/${relPath}?${query.toString()}`, {
        headers:{ Authorization:`Bearer ${this.accessToken}` },
      });
      if (!res.ok) throw new ApiError(502,'unavailable',`Unable to list ${relPath} in transaction.`);
      const payload = await res.json() as { documents?:Array<{name:string;updateTime?:string;fields?:Record<string,FirestoreValue>}>; nextPageToken?:string };
      for (const document of payload.documents ?? []) {
        const data:Record<string,unknown> = {};
        for (const [key,value] of Object.entries(document.fields ?? {})) data[key] = decodeValue(value);
        all.push({ id:document.name.split('/').pop() || '', data, updateTime:document.updateTime });
      }
      pageToken = payload.nextPageToken || '';
      if (!pageToken) break;
    }
    return all;
  }

  async get(relPath: string): Promise<{
    id: string;
    exists: boolean;
    updateTime?: string;
    data: () => Record<string, unknown> | undefined;
  }> {
    const id = relPath.split('/').pop() || '';
    const res = await fetch(
      `${this.apiBase}/${relPath}?transaction=${encodeURIComponent(this.txToken)}`,
      {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      }
    );
    if (res.status === 404) {
      return { id, exists: false, data: () => undefined };
    }
    if (!res.ok) {
      throw new ApiError(502, 'unavailable', `Failed reading ${relPath}.`);
    }
    const raw = (await res.json()) as {
      updateTime?: string;
      fields?: Record<string, FirestoreValue>;
    };
    const decoded: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw.fields ?? {})) {
      decoded[k] = decodeValue(v);
    }
    return {
      id,
      exists: true,
      updateTime: raw.updateTime,
      data: () => decoded,
    };
  }

  create(relPath: string, data: Record<string, unknown>): void {
    this.writes.push({
      update: {
        name: `${this.docBase}/${relPath}`,
        fields: encodeFields(data, this.nowIso),
      },
      currentDocument: { exists: false },
    });
  }

  update(relPath: string, data: Record<string, unknown>, updateTime?: string): void {
    this.writes.push({
      update: {
        name: `${this.docBase}/${relPath}`,
        fields: encodeFields(data, this.nowIso),
      },
      // Firestore REST updates replace the document unless an updateMask is supplied.
      // Treat tx.update as a field-level patch so untouched fields (especially timestamps)
      // survive while explicitly supplied nulls and values are still written.
      updateMask: { fieldPaths: Object.keys(data) },
      currentDocument: updateTime ? { updateTime } : { exists: true },
    });
  }

  delete(relPath: string): void {
    this.writes.push({
      delete: `${this.docBase}/${relPath}`,
    });
  }
}

function jsonResponse(
  status: number,
  body: unknown,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders,
    },
  });
}

function assertId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SAFE_ID_REGEX.test(value.trim())) {
    throw new ApiError(400, 'invalid-argument', `Invalid ${label}.`);
  }
  return value.trim();
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(val)));
}

function writePosAudit(
  tx: RestTxSession,
  db: RestFirestoreTxAdapter,
  restaurantId: string,
  action: string,
  entityType: 'tableSession' | 'bill' | 'payment' | 'table' | 'order',
  entityId: string,
  actorUid: string,
  summary: string,
  metadata?: Record<string, unknown>
): void {
  const auditId = db.randomId();
  tx.create(`restaurants/${restaurantId}/posAuditLogs/${auditId}`, {
    id: auditId,
    restaurantId,
    action,
    entityType,
    entityId,
    actorUid,
    summary,
    ...(metadata ? { metadata } : {}),
    createdAt: SERVER_TS_MARKER,
  });
}

async function authorizeStaff(
  tx: RestTxSession,
  auth: { uid: string; role: string | null; restaurantId: string | null },
  restaurantId: string
): Promise<{ uid: string; currency: string }> {
  const isSuperAdmin = auth.role === 'super_admin';
  const isOwner = auth.role === 'restaurant_owner' && auth.restaurantId === restaurantId;
  if (!isSuperAdmin && !isOwner) {
    throw new ApiError(
      403,
      'permission-denied',
      'Owner authorization required for this restaurant.'
    );
  }
  const restSnap = await tx.get(`restaurants/${restaurantId}`);
  if (!restSnap.exists) {
    throw new ApiError(404, 'not-found', 'Restaurant not found.');
  }
  const rData = restSnap.data() ?? {};
  if (!isSuperAdmin && (rData.ownerUid !== auth.uid || rData.status === 'suspended')) {
    throw new ApiError(
      403,
      'permission-denied',
      'Owner permission revoked or restaurant suspended.'
    );
  }
  const currency =
    typeof rData.currency === 'string' && CURRENCY_REGEX.test(rData.currency)
      ? rData.currency
      : 'INR';
  return { uid: auth.uid, currency };
}

interface NormalizedOrderLineInput {
  menuItemId: string;
  itemType: 'menu' | 'beverage';
  quantity: number;
  notes?: string;
}

function normalizeAndValidateOrderBody(body: Record<string, unknown>): {
  restaurantId: string;
  tableNumber: string;
  items: NormalizedOrderLineInput[];
  customerNotes?: string;
  idempotencyKey?: string;
} {
  const restaurantId = assertId(body.restaurantId, 'restaurantId');
  if (typeof body.tableNumber !== 'string') {
    throw new ApiError(400, 'invalid-argument', 'tableNumber is required.');
  }
  const tableNumber = body.tableNumber.trim();
  if (!TABLE_NUMBER_REGEX.test(tableNumber)) {
    throw new ApiError(
      400,
      'invalid-argument',
      'Invalid tableNumber: expected 1-24 alphanumeric, underscore, or hyphen characters.'
    );
  }

  let customerNotes: string | undefined;
  if (body.customerNotes !== undefined && body.customerNotes !== null) {
    if (typeof body.customerNotes !== 'string') {
      throw new ApiError(400, 'invalid-argument', 'customerNotes must be a string.');
    }
    const trimmedNotes = body.customerNotes.trim();
    if (trimmedNotes.length > MAX_CUSTOMER_NOTES_LENGTH) {
      throw new ApiError(
        400,
        'invalid-argument',
        `customerNotes exceeds maximum length of ${MAX_CUSTOMER_NOTES_LENGTH} characters.`
      );
    }
    if (trimmedNotes.length > 0) {
      customerNotes = trimmedNotes;
    }
  }

  let idempotencyKey: string | undefined;
  if (body.idempotencyKey !== undefined && body.idempotencyKey !== null) {
    if (typeof body.idempotencyKey !== 'string') {
      throw new ApiError(400, 'invalid-argument', 'idempotencyKey must be a string.');
    }
    const trimmedKey = body.idempotencyKey.trim();
    if (!IDEMPOTENCY_KEY_REGEX.test(trimmedKey)) {
      throw new ApiError(
        400,
        'invalid-argument',
        'Invalid idempotencyKey: expected 8-128 alphanumeric, underscore, or hyphen characters.'
      );
    }
    idempotencyKey = trimmedKey;
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new ApiError(400, 'invalid-argument', 'Order must include at least one line item.');
  }
  if (body.items.length > MAX_CART_LINES) {
    throw new ApiError(
      400,
      'invalid-argument',
      `Order cannot exceed ${MAX_CART_LINES} line items.`
    );
  }

  const normalizedItems: NormalizedOrderLineInput[] = [];
  const seenLineKeys = new Set<string>();
  let totalUnits = 0;

  for (let i = 0; i < body.items.length; i += 1) {
    const entry = body.items[i];
    if (!isPlainObject(entry)) {
      throw new ApiError(400, 'invalid-argument', `Line item at index ${i} must be an object.`);
    }
    const menuItemId = assertId(entry.menuItemId, `menuItemId at index ${i}`);
    const itemType = entry.itemType === 'beverage' ? 'beverage' : 'menu';
    const lineKey = itemType + ':' + menuItemId;
    if (seenLineKeys.has(lineKey)) throw new ApiError(400, 'invalid-argument', 'Duplicate item lines are not allowed.');
    seenLineKeys.add(lineKey);

    const quantity = entry.quantity;
    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_LINE_QUANTITY
    ) {
      throw new ApiError(
        400,
        'invalid-argument',
        `Invalid quantity at index ${i}: expected integer between 1 and ${MAX_LINE_QUANTITY}.`
      );
    }

    totalUnits += quantity;
    if (totalUnits > MAX_TOTAL_CART_UNITS) {
      throw new ApiError(
        400,
        'invalid-argument',
        `Total cart item quantity cannot exceed ${MAX_TOTAL_CART_UNITS} units.`
      );
    }

    let notes: string | undefined;
    if (entry.notes !== undefined && entry.notes !== null) {
      if (typeof entry.notes !== 'string') {
        throw new ApiError(400, 'invalid-argument', `Item notes at index ${i} must be a string.`);
      }
      const trimmedItemNotes = entry.notes.trim();
      if (trimmedItemNotes.length > MAX_ITEM_NOTES_LENGTH) {
        throw new ApiError(
          400,
          'invalid-argument',
          `Item notes at index ${i} exceed ${MAX_ITEM_NOTES_LENGTH} characters.`
        );
      }
      if (trimmedItemNotes.length > 0) {
        notes = trimmedItemNotes;
      }
    }

    // Security: intentionally ignore client-supplied price, subtotal, tax, discount, or total fields.
    normalizedItems.push({
      menuItemId,
      itemType,
      quantity,
      ...(notes !== undefined ? { notes } : {}),
    });
  }

  return {
    restaurantId,
    tableNumber,
    items: normalizedItems,
    ...(customerNotes !== undefined ? { customerNotes } : {}),
    ...(idempotencyKey !== undefined ? { idempotencyKey } : {}),
  };
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const origin = request.headers.get('Origin');
    const cors = buildCorsHeaders(origin, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      const url = new URL(request.url);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';

      // 1. Public QR table context verification (`GET /table-context`)
      if (request.method === 'GET' && pathname === '/table-context') {
        if (origin !== null && !isAllowedOrigin(origin, env)) {
          throw new ApiError(403, 'ORIGIN_DENIED', 'Origin is not allowlisted.');
        }

        const restaurantId = assertId(url.searchParams.get('restaurantId'), 'restaurantId');
        const tableNumber = (url.searchParams.get('tableNumber') || '').trim();
        if (!TABLE_NUMBER_REGEX.test(tableNumber)) {
          throw new ApiError(400, 'invalid-argument', 'Invalid tableNumber.');
        }

        const { token: accessToken, projectId } = await getGoogleAccessToken(env);
        const db = new RestFirestoreTxAdapter(projectId, accessToken);

        const matchedTable = await db.findTableByNumber(restaurantId, tableNumber);
        if (!matchedTable) {
          throw new ApiError(404, 'not-found', `Table "${tableNumber}" is not registered.`);
        }

        const ctx = await db.runTransaction(async (tx) => {
          const [restSnap, tableSnap, lockSnap] = await Promise.all([
            tx.get(`restaurants/${restaurantId}`),
            tx.get(`restaurants/${restaurantId}/tables/${matchedTable.id}`),
            tx.get(`restaurants/${restaurantId}/tableActiveLocks/${matchedTable.id}`),
          ]);
          if (
            !restSnap.exists ||
            restSnap.data()?.status !== 'active' ||
            restSnap.data()?.menuPublished !== true
          ) {
            throw new ApiError(412, 'failed-precondition', 'Restaurant menu is unavailable.');
          }
          if (!tableSnap.exists) {
            throw new ApiError(404, 'not-found', `Table "${tableNumber}" was not found.`);
          }
          const tData = tableSnap.data()!;
          if (tData.restaurantId !== restaurantId || tData.active !== true) {
            throw new ApiError(412, 'failed-precondition', `Table "${tableNumber}" is inactive.`);
          }

          let occupancyStatus: 'available' | 'occupied' | 'bill_requested' | 'payment_pending' =
            'available';
          let activeSessionId: string | null = null;
          let acceptingOrders = true;

          if (lockSnap.exists && typeof lockSnap.data()?.sessionId === 'string') {
            const lockedSessionId = lockSnap.data()!.sessionId as string;
            if (SAFE_ID_REGEX.test(lockedSessionId)) {
              const sSnap = await tx.get(
                `restaurants/${restaurantId}/tableSessions/${lockedSessionId}`
              );
              if (sSnap.exists) {
                const sData = sSnap.data()!;
                const st = String(sData.status || '');
                // Never trust stale locks pointing to closed/voided or mismatched sessions
                if (
                  sData.restaurantId === restaurantId &&
                  sData.tableId === matchedTable.id &&
                  (st === 'open' || st === 'bill_requested' || st === 'payment_pending')
                ) {
                  activeSessionId = sSnap.id;
                  occupancyStatus =
                    st === 'bill_requested'
                      ? 'bill_requested'
                      : st === 'payment_pending'
                        ? 'payment_pending'
                        : 'occupied';
                  acceptingOrders = st !== 'payment_pending';
                }
              }
            }
          }

          return {
            restaurantId,
            tableId: matchedTable.id,
            tableNumber,
            label: String(tData.label || `Table ${tableNumber}`),
            seatCapacity: Number(tData.seatCapacity || 4),
            active: true,
            occupancyStatus,
            activeSessionId,
            acceptingOrders,
          };
        });
        return jsonResponse(200, ctx, cors);
      }

      // All POST routes require strict exact-match Origin, App Check, Firebase ID Token & JSON object body
      if (request.method !== 'POST') {
        throw new ApiError(405, 'method_not_allowed', 'Unsupported HTTP method.');
      }

      if (!isAllowedOrigin(origin, env)) {
        throw new ApiError(403, 'ORIGIN_DENIED', 'Origin is not allowlisted.');
      }

      const { token: accessToken, projectId } = await getGoogleAccessToken(env);
      const db = new RestFirestoreTxAdapter(projectId, accessToken);

      await verifyFirebaseAppCheckToken(request.headers.get('X-Firebase-AppCheck'), env);
      const auth = await verifyFirebaseIdToken(request.headers.get('Authorization'), projectId);
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!isPlainObject(body)) {
        throw new ApiError(400, 'invalid-argument', 'JSON object body is required.');
      }


      // Spark-safe Owner Portal registration endpoints (no Cloud Functions required).
      if (pathname === '/registration/submit') {
        if (!auth.emailVerified || !auth.email) throw new ApiError(412, 'failed-precondition', 'Verify your email address before submitting a restaurant request.');
        if (auth.role === 'super_admin' || auth.role === 'restaurant_owner') throw new ApiError(409, 'already-exists', 'This account is already assigned to a platform role.');
        const payload = {
          applicantUid: auth.uid, email: auth.email,
          restaurantName: cleanRegistrationText(body.restaurantName, 'Restaurant name', 120, true),
          ownerName: cleanRegistrationText(body.ownerName, 'Owner name', 100, true),
          phone: cleanRegistrationText(body.phone, 'Phone', 32, true),
          address: cleanRegistrationText(body.address, 'Restaurant address', 500, true),
          description: cleanRegistrationText(body.description ?? '', 'Description', 1000),
          gstin: cleanRegistrationText(body.gstin ?? '', 'GSTIN', 15),
          legalBusinessName: cleanRegistrationText(body.legalBusinessName ?? '', 'Legal business name', 150),
          gstAddress: cleanRegistrationText(body.gstAddress ?? '', 'GST registered address', 500),
          logoUrl: cleanRegistrationText(body.logoUrl ?? '', 'Logo URL', 1024),
        };
        if (payload.gstin && !/^[0-9A-Z]{15}$/.test(payload.gstin)) throw new ApiError(400, 'invalid-argument', 'Enter a valid 15-character GSTIN.');
        const existing = await db.listCollection('restaurantRegistrationRequests');
        if (existing.some((item) => item.data.applicantUid === auth.uid && item.data.status === 'pending_review')) {
          throw new ApiError(409, 'already-exists', 'You already have a registration request awaiting review.');
        }
        const requestId = db.randomId();
        await db.runTransaction(async (tx) => {
          tx.create(`restaurantRegistrationRequests/${requestId}`, {
            ...payload, status: 'pending_review', createdAt: SERVER_TS_MARKER, updatedAt: SERVER_TS_MARKER,
          });
          return true;
        });
        return jsonResponse(200, { requestId, status: 'pending_review' }, cors);
      }

      if (pathname === '/registration/list') {
        if (auth.role !== 'super_admin' || !auth.emailVerified) throw new ApiError(403, 'permission-denied', 'Verified Super Admin access is required.');
        const requests = await db.listCollection('restaurantRegistrationRequests');
        requests.sort((a, b) => String(b.data.createdAt || '').localeCompare(String(a.data.createdAt || '')));
        return jsonResponse(200, { requests: requests.slice(0, 100).map((item) => ({ id: item.id, ...item.data })) }, cors);
      }

      if (pathname === '/registration/decision') {
        if (auth.role !== 'super_admin' || !auth.emailVerified) throw new ApiError(403, 'permission-denied', 'Verified Super Admin access is required.');
        const requestId = assertId(body.requestId, 'requestId');
        const decision = body.decision;
        if (decision !== 'approve' && decision !== 'reject') throw new ApiError(400, 'invalid-argument', 'Decision must be approve or reject.');
        const requestSnap = await db.runTransaction(async (tx) => {
          const snap = await tx.get(`restaurantRegistrationRequests/${requestId}`);
          if (!snap.exists) throw new ApiError(404, 'not-found', 'Registration request was not found.');
          const application = snap.data()!;
          if (application.status !== 'pending_review') throw new ApiError(412, 'failed-precondition', 'This request has already been reviewed.');
          return application;
        });
        if (decision === 'reject') {
          await db.runTransaction(async (tx) => {
            const snap = await tx.get(`restaurantRegistrationRequests/${requestId}`);
            if (!snap.exists || snap.data()?.status !== 'pending_review') throw new ApiError(412, 'failed-precondition', 'This request has already been reviewed.');
            tx.update(`restaurantRegistrationRequests/${requestId}`, {
              status: 'rejected', reviewedBy: auth.uid, reviewedAt: SERVER_TS_MARKER,
              rejectionReason: cleanRegistrationText(body.reason ?? '', 'Rejection reason', 500), updatedAt: SERVER_TS_MARKER,
            }, snap.updateTime);
            return true;
          });
          return jsonResponse(200, { status: 'rejected' }, cors);
        }
        const applicantUid = assertId(requestSnap.applicantUid, 'applicantUid');
        const account = await lookupAuthAccount(accessToken, projectId, applicantUid);
        if (account.email !== String(requestSnap.email || '').trim().toLowerCase() || !account.emailVerified) {
          throw new ApiError(412, 'failed-precondition', 'Applicant email verification is no longer valid.');
        }
        if (account.customClaims.role) throw new ApiError(409, 'already-exists', 'Applicant already has a platform role.');
        const baseSlug = registrationSlug(String(requestSnap.restaurantName || ''));
        const restaurantId = 'rest_' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
        const slugCandidates = [baseSlug, ...Array.from({ length: 19 }, (_, i) => baseSlug + '-' + (i + 2))];
        let selectedSlug = '';
        for (const candidate of slugCandidates) {
          const exists = await db.runTransaction(async (tx) => (await tx.get(`restaurantSlugs/${candidate}`)).exists);
          if (!exists) { selectedSlug = candidate; break; }
        }
        if (!selectedSlug) throw new ApiError(409, 'resource-exhausted', 'Unable to allocate a unique restaurant URL slug.');
        const oldClaims = account.customClaims;
        const nextClaims = { ...oldClaims, role: 'restaurant_owner', restaurantId };
        await writeAuthCustomClaims(accessToken, projectId, applicantUid, nextClaims);
        try {
          await db.runTransaction(async (tx) => {
            const [freshRequest, slugSnap, restaurantSnap, userSnap] = await Promise.all([
              tx.get(`restaurantRegistrationRequests/${requestId}`),
              tx.get(`restaurantSlugs/${selectedSlug}`),
              tx.get(`restaurants/${restaurantId}`),
              tx.get(`users/${applicantUid}`),
            ]);
            if (!freshRequest.exists || freshRequest.data()?.status !== 'pending_review') throw new ApiError(412, 'failed-precondition', 'This request has already been processed.');
            if (slugSnap.exists || restaurantSnap.exists) throw new ApiError(409, 'aborted', 'Generated tenant identifier conflicted. Retry approval.');
            tx.create(`restaurants/${restaurantId}`, {
              id: restaurantId, slug: selectedSlug, name: requestSnap.restaurantName,
              description: requestSnap.description || '', ownerUid: applicantUid,
              status: 'pending_approval', menuPublished: false, currency: 'INR', timezone: 'Asia/Kolkata',
              logoUrl: requestSnap.logoUrl || null, coverImageUrl: null, address: requestSnap.address,
              phone: requestSnap.phone, openingHours: '', gstin: requestSnap.gstin || '',
              legalBusinessName: requestSnap.legalBusinessName || '', gstAddress: requestSnap.gstAddress || '',
              createdAt: SERVER_TS_MARKER, updatedAt: SERVER_TS_MARKER,
            });
            tx.create(`restaurantSlugs/${selectedSlug}`, { slug: selectedSlug, restaurantId, active: false });
            const userProfile = {
              uid: applicantUid, email: requestSnap.email, displayName: requestSnap.ownerName,
              role: 'restaurant_owner', restaurantId, updatedAt: SERVER_TS_MARKER,
            };
            if (userSnap.exists) tx.update(`users/${applicantUid}`, userProfile, userSnap.updateTime);
            else tx.create(`users/${applicantUid}`, { ...userProfile, createdAt: SERVER_TS_MARKER });
            tx.update(`restaurantRegistrationRequests/${requestId}`, {
              status: 'approved', reviewedBy: auth.uid, reviewedAt: SERVER_TS_MARKER,
              restaurantId, restaurantSlug: selectedSlug, updatedAt: SERVER_TS_MARKER,
            }, freshRequest.updateTime);
            return true;
          });
        } catch (error) {
          await writeAuthCustomClaims(accessToken, projectId, applicantUid, oldClaims).catch(() => {});
          throw error;
        }
        return jsonResponse(200, { status: 'approved', restaurantId, slug: selectedSlug }, cors);
      }

      // Authenticated owner Smart POS workspace snapshot.
      if (pathname === '/pos/workspace' && request.method === 'POST') {
        const restaurantId = assertId(body.restaurantId, 'restaurantId');
        await db.runTransaction(async (tx) => {
          await authorizeStaff(tx, auth, restaurantId);
          return true;
        });
        const [tables, sessions, bills, orders] = await Promise.all([
          db.listCollection(`restaurants/${restaurantId}/tables`),
          db.listCollection(`restaurants/${restaurantId}/tableSessions`),
          db.listCollection(`restaurants/${restaurantId}/bills`),
          db.listCollection(`restaurants/${restaurantId}/orders`),
        ]);
        return jsonResponse(200, {
          tables: tables.map((item) => ({ id: item.id, ...item.data })),
          sessions: sessions.map((item) => ({ id: item.id, ...item.data })),
          bills: bills.map((item) => ({ id: item.id, ...item.data })),
          orders: orders.map((item) => ({ id: item.id, ...item.data })),
        }, cors);
      }

      // 2. Customer Order Creation (`POST /orders`)
      if (pathname === '/orders') {
        const orderReq = normalizeAndValidateOrderBody(body);
        const { restaurantId, tableNumber, items: normalizedItems, customerNotes, idempotencyKey } =
          orderReq;

        const requestHash = await sha256Hex(
          JSON.stringify({
            restaurantId,
            tableNumber,
            items: normalizedItems,
            customerNotes: customerNotes ?? null,
          })
        );

        const matchedTable = await db.findTableByNumber(restaurantId, tableNumber);
        if (!matchedTable) {
          throw new ApiError(404, 'not-found', `Table "${tableNumber}" is not registered.`);
        }

        const idemDocId = idempotencyKey
          ? await sha256Hex(`${auth.uid}:${restaurantId}:${idempotencyKey}`)
          : null;
        const uidHash = await sha256Hex(`uid:${auth.uid}`);

        const result = await db.runTransaction(async (tx) => {
          let idemSnapExisted = false;
          let idemSnapUpdateTime: string | undefined;

          if (idemDocId) {
            const idemSnap = await tx.get(
              `restaurants/${restaurantId}/orderIdempotency/${idemDocId}`
            );
            if (idemSnap.exists) {
              idemSnapExisted = true;
              idemSnapUpdateTime = idemSnap.updateTime;
              const idemData = idemSnap.data() ?? {};

              if (
                idemData.customerUid !== auth.uid ||
                idemData.requestHash !== requestHash ||
                typeof idemData.orderId !== 'string'
              ) {
                throw new ApiError(
                  409,
                  'already-exists',
                  'This idempotency key has already been used for a different order request.'
                );
              }

              const existingOrder = await tx.get(
                `restaurants/${restaurantId}/orders/${idemData.orderId}`
              );
              if (existingOrder.exists) {
                const od = existingOrder.data()!;
                return {
                  orderId: existingOrder.id,
                  restaurantId,
                  tableId: typeof od.tableId === 'string' ? od.tableId : matchedTable.id,
                  tableSessionId:
                    typeof od.tableSessionId === 'string' ? od.tableSessionId : '',
                  roundNumber: typeof od.roundNumber === 'number' ? od.roundNumber : 1,
                  subtotalMinor: od.subtotalMinor,
                  taxMinor: od.taxMinor,
                  totalMinor: od.totalMinor,
                  currency: od.currency,
                  status: 'pending',
                  pricingVerified: true,
                  deduplicated: true,
                };
              }
            }
          }

          const [restSnap, tableSnap, lockSnap, rateSnap] = await Promise.all([
            tx.get(`restaurants/${restaurantId}`),
            tx.get(`restaurants/${restaurantId}/tables/${matchedTable.id}`),
            tx.get(`restaurants/${restaurantId}/tableActiveLocks/${matchedTable.id}`),
            tx.get(`orderRateLimits/${uidHash}`),
          ]);
          if (!restSnap.exists) {
            throw new ApiError(404, 'not-found', 'Restaurant not found.');
          }
          const rData = restSnap.data()!;
          if (rData.status !== 'active' || rData.menuPublished !== true) {
            throw new ApiError(412, 'failed-precondition', 'Restaurant is not accepting orders.');
          }
          if (typeof rData.currency !== 'string' || !CURRENCY_REGEX.test(rData.currency)) {
            throw new ApiError(
              412,
              'failed-precondition',
              'Restaurant currency configuration is invalid.'
            );
          }
          const restaurantCurrency = rData.currency;

          if (!tableSnap.exists) {
            throw new ApiError(404, 'not-found', `Table "${tableNumber}" was not found.`);
          }
          const tableData = tableSnap.data()!;
          if (
            tableData.restaurantId !== restaurantId ||
            tableData.tableNumber !== tableNumber
          ) {
            throw new ApiError(
              412,
              'failed-precondition',
              `Table "${tableNumber}" verification failed.`
            );
          }
          if (tableData.active !== true) {
            throw new ApiError(
              412,
              'failed-precondition',
              `Table "${tableNumber}" is currently inactive.`
            );
          }

          let existingSessionSnap: Awaited<ReturnType<RestTxSession['get']>> | null = null;
          if (lockSnap.exists && typeof lockSnap.data()?.sessionId === 'string') {
            const lockedSessionId = lockSnap.data()!.sessionId as string;
            if (!SAFE_ID_REGEX.test(lockedSessionId)) {
              throw new ApiError(
                412,
                'failed-precondition',
                'Table session lock is invalid. Please contact staff.'
              );
            }
            existingSessionSnap = await tx.get(
              `restaurants/${restaurantId}/tableSessions/${lockedSessionId}`
            );
            if (!existingSessionSnap.exists) {
              throw new ApiError(
                412,
                'failed-precondition',
                'Active table session is missing.'
              );
            }
            const sData = existingSessionSnap.data()!;
            if (sData.restaurantId !== restaurantId || sData.tableId !== matchedTable.id) {
              throw new ApiError(
                412,
                'failed-precondition',
                'Table session belongs to a different restaurant or table.'
              );
            }
            const st = sData.status;
            if (st !== 'open' && st !== 'bill_requested') {
              throw new ApiError(412, 'failed-precondition', 'Table bill is locked for payment.');
            }
          }

          const uniqueLineKeys = Array.from(new Set(normalizedItems.map(i => i.itemType + ':' + i.menuItemId)));
          const itemMap = new Map<string, { name:string; priceMinor:number; purchaseCostMinor:number|null; categoryId:string; currency:string; itemType:'menu'|'beverage'; beverageData?:Record<string,unknown>; beverageUpdateTime?:string; publicBeverageUpdateTime?:string; packagedProductId?:string; packagedStockPerMenuUnit?:number; packagedProductData?:Record<string,unknown>; packagedProductUpdateTime?:string }>();
          const uniqueCategoryIds = new Set<string>();
          for (const key of uniqueLineKeys) {
            const separator = key.indexOf(':');
            const itemType = key.slice(0, separator) as 'menu'|'beverage';
            const itemId = key.slice(separator + 1);
            if (itemType === 'beverage') {
              const [snap, publicSnap] = await Promise.all([
                tx.get(`restaurants/${restaurantId}/beverages/${itemId}`),
                tx.get(`restaurants/${restaurantId}/beverageMenu/${itemId}`),
              ]);
              if (!snap.exists || !publicSnap.exists) throw new ApiError(404, 'not-found', `Beverage ${itemId} not found.`);
              const data = snap.data()!;
              const publicData = publicSnap.data()!;
              const beveragePriceMinor = data.priceMinor;
              const beverageStockAvailable = data.stockAvailable;
              if (data.restaurantId !== restaurantId || data.isPublished !== true || data.isAvailable !== true) throw new ApiError(412, 'failed-precondition', `Beverage ${itemId} is unavailable.`);
              if (data.currency !== restaurantCurrency || typeof data.name !== 'string' || typeof beveragePriceMinor !== 'number' || !Number.isInteger(beveragePriceMinor) || beveragePriceMinor < 0 || beveragePriceMinor > MAX_PRICE_MINOR || publicData.isPublished !== true || publicData.isAvailable !== true || publicData.priceMinor !== beveragePriceMinor) throw new ApiError(412, 'failed-precondition', `Beverage ${itemId} has invalid catalogue data.`);
              if (!Array.isArray(data.batches) || typeof beverageStockAvailable !== 'number' || !Number.isInteger(beverageStockAvailable) || beverageStockAvailable < 0) throw new ApiError(412, 'failed-precondition', `Beverage ${itemId} has invalid stock data.`);
              const storedBatches = data.batches as Array<Record<string,unknown>>;
              const batchStockTotal = storedBatches.reduce((sum,batch) => {
                if (typeof batch.batchId !== 'string' || typeof batch.receivedAt !== 'string' || typeof batch.receivedQuantity !== 'number' || !Number.isInteger(batch.receivedQuantity) || batch.receivedQuantity < 1 || typeof batch.remainingQuantity !== 'number' || !Number.isInteger(batch.remainingQuantity) || batch.remainingQuantity < 0 || batch.remainingQuantity > batch.receivedQuantity || typeof batch.unitCostMinor !== 'number' || !Number.isInteger(batch.unitCostMinor) || batch.unitCostMinor < 0) throw new ApiError(412, 'failed-precondition', `Beverage ${itemId} has an invalid FIFO purchase batch.`);
                return sum + batch.remainingQuantity;
              }, 0);
              if (batchStockTotal !== beverageStockAvailable) throw new ApiError(412, 'failed-precondition', `Beverage ${itemId} stock balance does not match its FIFO batches.`);
              itemMap.set(key, { name:data.name.trim(), priceMinor:beveragePriceMinor, purchaseCostMinor:null, categoryId:'common-beverages', currency:restaurantCurrency, itemType:'beverage', beverageData:data, beverageUpdateTime:snap.updateTime, publicBeverageUpdateTime:publicSnap.updateTime });
              continue;
            }
            const snap = await tx.get(`restaurants/${restaurantId}/menuItems/${itemId}`);
            if (!snap.exists) throw new ApiError(404, 'not-found', `Item ${itemId} not found.`);
            const data = snap.data()!;
            if (data.restaurantId !== restaurantId || data.isPublished !== true || data.isAvailable !== true || data.categoryVisible !== true) throw new ApiError(412, 'failed-precondition', `Item ${itemId} is unavailable.`);
            if (typeof data.categoryId !== 'string' || !SAFE_ID_REGEX.test(data.categoryId) || typeof data.name !== 'string' || !data.name.trim() || typeof data.priceMinor !== 'number' || !Number.isInteger(data.priceMinor) || data.priceMinor < 0 || data.priceMinor > MAX_PRICE_MINOR || data.currency !== restaurantCurrency) throw new ApiError(412, 'failed-precondition', `Menu item ${itemId} has invalid catalogue data.`);
            if (data.purchaseCostMinor !== undefined && data.purchaseCostMinor !== null && (!Number.isInteger(data.purchaseCostMinor) || Number(data.purchaseCostMinor) < 0 || Number(data.purchaseCostMinor) > MAX_PRICE_MINOR)) throw new ApiError(412, 'failed-precondition', `Menu item ${itemId} has an invalid purchase cost.`);
            uniqueCategoryIds.add(data.categoryId);
            const packagedProductId = typeof data.packagedProductId === 'string' && data.packagedProductId.trim() ? data.packagedProductId.trim() : undefined;
            const packagedStockPerMenuUnit = data.packagedStockPerMenuUnit === undefined ? 1 : Number(data.packagedStockPerMenuUnit);
            if (packagedProductId && (!SAFE_ID_REGEX.test(packagedProductId) || !Number.isInteger(packagedStockPerMenuUnit) || packagedStockPerMenuUnit < 1 || packagedStockPerMenuUnit > 99)) throw new ApiError(412, 'failed-precondition', `Menu item ${itemId} has invalid packaged-stock mapping.`);
            let packagedProductData: Record<string,unknown> | undefined;
            let packagedProductUpdateTime: string | undefined;
            if (packagedProductId) {
              const packagedSnap = await tx.get(`restaurants/${restaurantId}/packagedProducts/${packagedProductId}`);
              if (!packagedSnap.exists) throw new ApiError(412, 'failed-precondition', `Mapped packaged product for ${data.name} is missing.`);
              packagedProductData = packagedSnap.data()!;
              packagedProductUpdateTime = packagedSnap.updateTime;
              if (packagedProductData.restaurantId !== restaurantId || !Number.isInteger(packagedProductData.stockQty) || Number(packagedProductData.stockQty) < 0) throw new ApiError(412, 'failed-precondition', `Mapped packaged product for ${data.name} has invalid stock data.`);
            }
            itemMap.set(key, { name:data.name.trim(), priceMinor:Number(data.priceMinor), purchaseCostMinor:typeof data.purchaseCostMinor==='number'?data.purchaseCostMinor:null, categoryId:data.categoryId, currency:data.currency, itemType:'menu', packagedProductId, packagedStockPerMenuUnit, packagedProductData, packagedProductUpdateTime });
          }

          const categoryIds = Array.from(uniqueCategoryIds);
          const categorySnaps = await Promise.all(categoryIds.map(catId => tx.get(`restaurants/${restaurantId}/categories/${catId}`)));
          for (let i=0;i<categoryIds.length;i++) {
            const catData = categorySnaps[i].data() ?? {};
            if (!categorySnaps[i].exists || catData.restaurantId !== restaurantId || catData.isVisible !== true) throw new ApiError(412, 'failed-precondition', `Parent category "${categoryIds[i]}" is hidden or missing.`);
          }

          const packagedBatchState = new Map<string, Array<{id:string; data:Record<string,unknown>; updateTime?:string}>>();
          const packagedIds = Array.from(new Set(Array.from(itemMap.values()).map(item => item.packagedProductId).filter((id): id is string => Boolean(id))));
          for (const productId of packagedIds) {
            packagedBatchState.set(productId, await tx.listCollection(`restaurants/${restaurantId}/packagedProducts/${productId}/batches`));
          }

          const nowMs = Date.now();
          const prevTs = Array.isArray(rateSnap.data()?.recentOrderTimestampsMs)
            ? (rateSnap.data()!.recentOrderTimestampsMs as unknown[]).filter(
                (t): t is number =>
                  typeof t === 'number' &&
                  Number.isFinite(t) &&
                  t > nowMs - ORDER_RATE_LIMIT_WINDOW_MS
              )
            : [];
          if (prevTs.length >= ORDER_RATE_LIMIT_MAX_ORDERS) {
            throw new ApiError(
              429,
              'resource-exhausted',
              'Order rate limit exceeded. Please wait before retrying.'
            );
          }

          let subtotalMinor = 0;
          const packagedDeductions = new Map<string, { quantity:number; data:Record<string,unknown>; updateTime?:string }>();
          const verifiedItems = normalizedItems.map((entry) => {
            const catItem = itemMap.get(entry.itemType + ':' + entry.menuItemId)!;
            subtotalMinor += catItem.priceMinor * entry.quantity;
            let unitCostMinor = catItem.purchaseCostMinor;
            let costTotalMinor: number | undefined;
            let costAllocations: Array<{batchId:string;quantity:number;unitCostMinor:number}> | undefined;
            if (catItem.itemType === 'beverage') {
              const batches = (catItem.beverageData?.batches as Array<Record<string,unknown>>).map(batch => ({
                batchId:String(batch.batchId), receivedAt:String(batch.receivedAt), receivedQuantity:Number(batch.receivedQuantity),
                remainingQuantity:Number(batch.remainingQuantity), unitCostMinor:Number(batch.unitCostMinor),
              })).sort((a,b)=>a.receivedAt.localeCompare(b.receivedAt)||a.batchId.localeCompare(b.batchId));
              const available = batches.reduce((sum,b)=>sum+b.remainingQuantity,0);
              if (available < entry.quantity) throw new ApiError(412,'failed-precondition',`${catItem.name} has only ${available} unit(s) remaining.`);
              let need=entry.quantity; let cost=0; costAllocations=[];
              const nextBatches=batches.map(batch=>{
                if(need<=0||batch.remainingQuantity<=0)return batch;
                const take=Math.min(need,batch.remainingQuantity);need-=take;cost+=take*batch.unitCostMinor;
                costAllocations!.push({batchId:batch.batchId,quantity:take,unitCostMinor:batch.unitCostMinor});
                return {...batch,remainingQuantity:batch.remainingQuantity-take};
              });
              unitCostMinor=entry.quantity>0?Math.floor(cost/entry.quantity):0;
              costTotalMinor=cost;
              const original=catItem.beverageData!;
              const nextStock=available-entry.quantity;
              tx.update(`restaurants/${restaurantId}/beverages/${entry.menuItemId}`,{
                batches:nextBatches,isAvailable:nextStock>0,updatedAt:SERVER_TS_MARKER,
              },String(catItem.beverageUpdateTime||''));
              tx.update(`restaurants/${restaurantId}/beverageMenu/${entry.menuItemId}`,{
                stockAvailable:nextStock,isAvailable:nextStock>0,updatedAt:SERVER_TS_MARKER,
              },String(catItem.publicBeverageUpdateTime||''));
              catItem.beverageData={...original,batches:nextBatches,stockAvailable:nextStock};
            }
            let packagedCostAllocations: Array<{batchId:string;quantity:number;unitCostMinor:number}> | undefined;
            if (catItem.packagedProductId) {
              const batches = packagedBatchState.get(catItem.packagedProductId) ?? [];
              const totalBatchStock = batches.reduce((sum,batch)=>sum+Math.max(0,Number(batch.data.remainingQty||0)),0);
              const required = entry.quantity * Number(catItem.packagedStockPerMenuUnit || 1);
              if (batches.length > 0) {
                if (totalBatchStock < required) throw new ApiError(412,'failed-precondition',`${catItem.name} has only ${totalBatchStock} batch unit(s) available; reconcile opening stock before ordering.`);
                packagedCostAllocations = [];
                let need = required;
                const ordered = [...batches].sort((a,b)=>String(a.data.expiryDate||'9999-12-31').localeCompare(String(b.data.expiryDate||'9999-12-31')) || a.id.localeCompare(b.id));
                for (const batch of ordered) {
                  if (need <= 0) break;
                  const remaining = Math.max(0,Number(batch.data.remainingQty||0));
                  if (!remaining) continue;
                  const take = Math.min(need,remaining);
                  need -= take;
                  const rate = Number(batch.data.purchaseRateMinor ?? catItem.packagedProductData?.purchaseRateMinor ?? 0);
                  packagedCostAllocations.push({batchId:batch.id,quantity:take,unitCostMinor:rate});
                  batch.data = {...batch.data,remainingQty:remaining-take};
                }
              }
            }
            return {
              menuItemId: entry.menuItemId, ...(entry.itemType === 'beverage' ? { itemType: 'beverage' } : {}),
              ...(catItem.packagedProductId ? { packagedProductId:catItem.packagedProductId, packagedStockPerMenuUnit:catItem.packagedStockPerMenuUnit } : {}),
              categoryId: catItem.categoryId, name: catItem.name,
              unitPriceMinor: catItem.priceMinor, unitCostMinor,
              ...(costTotalMinor !== undefined ? { costTotalMinor } : {}),
              ...(costAllocations ? { costAllocations } : {}),
              ...(packagedCostAllocations ? { packagedCostAllocations } : {}),
              quantity: entry.quantity, ...(entry.notes !== undefined ? { notes: entry.notes } : {}),
            };
          });
          for (const entry of normalizedItems) {
            const catItem = itemMap.get(entry.itemType + ':' + entry.menuItemId)!;
            if (!catItem.packagedProductId || !catItem.packagedProductData) continue;
            const current = packagedDeductions.get(catItem.packagedProductId) ?? { quantity:0, data:catItem.packagedProductData, updateTime:catItem.packagedProductUpdateTime };
            current.quantity += entry.quantity * Number(catItem.packagedStockPerMenuUnit || 1);
            packagedDeductions.set(catItem.packagedProductId, current);
          }
          for (const [productId, batches] of packagedBatchState) {
            for (const batch of batches) {
              const originalQty = Number(batch.data.receivedQty || 0);
              const remainingQty = Number(batch.data.remainingQty || 0);
              if (remainingQty < originalQty) {
                tx.update(`restaurants/${restaurantId}/packagedProducts/${productId}/batches/${batch.id}`, { remainingQty, updatedAt:SERVER_TS_MARKER }, batch.updateTime);
              }
            }
          }
          for (const [productId, deduction] of packagedDeductions) {
            const available = Number(deduction.data.stockQty);
            if (available < deduction.quantity) throw new ApiError(412, 'failed-precondition', `${String(deduction.data.name || productId)} has only ${available} unit(s) remaining.`);
            tx.update(`restaurants/${restaurantId}/packagedProducts/${productId}`, { stockQty:available-deduction.quantity, updatedAt:SERVER_TS_MARKER }, deduction.updateTime);
          }

          if (
            !Number.isSafeInteger(subtotalMinor) ||
            subtotalMinor < 0 ||
            subtotalMinor > MAX_PRICE_MINOR
          ) {
            throw new ApiError(
              400,
              'invalid-argument',
              'Calculated order subtotal exceeds allowed limits.'
            );
          }

          const orderId = db.randomId();
          let sessionId = '';
          let roundNumber = 1;

          if (existingSessionSnap) {
            const sData = existingSessionSnap.data()!;
            const prevIds = Array.isArray(sData.orderIds)
              ? (sData.orderIds as unknown[]).filter((x): x is string => typeof x === 'string')
              : [];
            sessionId = existingSessionSnap.id;
            roundNumber = prevIds.length + 1;
            tx.update(
              `restaurants/${restaurantId}/tableSessions/${sessionId}`,
              {
                ...sData,
                orderIds: [...prevIds, orderId],
                activeOrderCount: Number(sData.activeOrderCount || prevIds.length) + 1,
                runningSubtotalMinor: Number(sData.runningSubtotalMinor || 0) + subtotalMinor,
                updatedAt: SERVER_TS_MARKER,
              },
              existingSessionSnap.updateTime
            );
          } else {
            sessionId = db.randomId();
            tx.create(`restaurants/${restaurantId}/tableSessions/${sessionId}`, {
              id: sessionId,
              restaurantId,
              tableId: matchedTable.id,
              tableNumber,
              tableLabel: String(tableData.label || `Table ${tableNumber}`),
              status: 'open',
              orderIds: [orderId],
              activeOrderCount: 1,
              runningSubtotalMinor: subtotalMinor,
              activeBillId: null,
              paymentStatus: 'unpaid',
              openedByUid: auth.uid,
              openedSource: 'customer_qr',
              openedAt: SERVER_TS_MARKER,
              billRequestedAt: null,
              closedAt: null,
              closedByUid: null,
              updatedAt: SERVER_TS_MARKER,
            });
            tx.create(`restaurants/${restaurantId}/tableActiveLocks/${matchedTable.id}`, {
              tableId: matchedTable.id,
              tableNumber,
              sessionId,
              status: 'open',
              updatedAt: SERVER_TS_MARKER,
            });
            tx.update(
              `restaurants/${restaurantId}/tables/${matchedTable.id}`,
              {
                ...tableData,
                activeSessionId: sessionId,
                occupancyStatus: 'occupied',
                updatedAt: SERVER_TS_MARKER,
              },
              tableSnap.updateTime
            );
            writePosAudit(
              tx,
              db,
              restaurantId,
              'session_opened',
              'tableSession',
              sessionId,
              auth.uid,
              `Opened session for Table ${tableNumber} via customer QR order`,
              { tableId: matchedTable.id, orderId }
            );
          }

          tx.create(`restaurants/${restaurantId}/orders/${orderId}`, {
            id: orderId,
            restaurantId,
            tableNumber,
            tableId: matchedTable.id,
            tableSessionId: sessionId,
            roundNumber,
            billId: null,
            source: 'customer_qr',
            status: 'pending',
            items: verifiedItems,
            subtotalMinor,
            taxMinor: 0,
            totalMinor: subtotalMinor,
            currency: restaurantCurrency,
            pricingVerified: true,
            customerUid: auth.uid,
            ...(customerNotes !== undefined ? { customerNotes } : {}),
            ...(idempotencyKey !== undefined ? { idempotencyKey } : {}),
            createdAt: SERVER_TS_MARKER,
            updatedAt: SERVER_TS_MARKER,
          });

          if (rateSnap.exists) {
            tx.update(
              `orderRateLimits/${uidHash}`,
              {
                uidHash,
                windowMs: ORDER_RATE_LIMIT_WINDOW_MS,
                maxOrders: ORDER_RATE_LIMIT_MAX_ORDERS,
                recentOrderTimestampsMs: [...prevTs, nowMs],
                expiresAtMs: nowMs + ORDER_RATE_LIMIT_WINDOW_MS,
                updatedAt: SERVER_TS_MARKER,
              },
              rateSnap.updateTime
            );
          } else {
            tx.create(`orderRateLimits/${uidHash}`, {
              uidHash,
              windowMs: ORDER_RATE_LIMIT_WINDOW_MS,
              maxOrders: ORDER_RATE_LIMIT_MAX_ORDERS,
              recentOrderTimestampsMs: [...prevTs, nowMs],
              expiresAtMs: nowMs + ORDER_RATE_LIMIT_WINDOW_MS,
              updatedAt: SERVER_TS_MARKER,
            });
          }

          if (idemDocId) {
            const idemPayload = {
              orderId,
              restaurantId,
              customerUid: auth.uid,
              requestHash,
              createdAt: SERVER_TS_MARKER,
            };
            if (idemSnapExisted) {
              tx.update(
                `restaurants/${restaurantId}/orderIdempotency/${idemDocId}`,
                idemPayload,
                idemSnapUpdateTime
              );
            } else {
              tx.create(
                `restaurants/${restaurantId}/orderIdempotency/${idemDocId}`,
                idemPayload
              );
            }
          }

          return {
            orderId,
            restaurantId,
            tableId: matchedTable.id,
            tableSessionId: sessionId,
            roundNumber,
            subtotalMinor,
            taxMinor: 0,
            totalMinor: subtotalMinor,
            currency: restaurantCurrency,
            status: 'pending',
            pricingVerified: true,
            deduplicated: false,
          };
        });

        return jsonResponse(200, result, cors);
      }

      // 3. POS Staff Endpoints (`/pos/*`)
      const restaurantId = assertId(body.restaurantId, 'restaurantId');

      if (pathname === '/pos/orders/modify') {
        const orderId = assertId(body.orderId, 'orderId');
        const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
        if (reason.length < 3) throw new ApiError(400, 'invalid-argument', 'A cancellation reason (3-200 characters) is required.');
        if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > MAX_CART_LINES) {
          throw new ApiError(400, 'invalid-argument', 'Updated order items are required.');
        }
        const desired = new Map<string, number>();
        for (const entry of body.items) {
          if (!isPlainObject(entry)) throw new ApiError(400, 'invalid-argument', 'Each updated item must be an object.');
          const menuItemId = assertId(entry.menuItemId, 'menuItemId');
          if (typeof entry.quantity !== 'number' || !Number.isInteger(entry.quantity) || entry.quantity < 0 || entry.quantity > MAX_LINE_QUANTITY) {
            throw new ApiError(400, 'invalid-argument', 'Updated quantities must be whole numbers from 0 to 99.');
          }
          if (desired.has(menuItemId)) throw new ApiError(400, 'invalid-argument', 'Duplicate menu item in update request.');
          desired.set(menuItemId, entry.quantity);
        }

        const updatedOrder = await db.runTransaction(async (tx) => {
          const { uid } = await authorizeStaff(tx, auth, restaurantId);
          const orderSnap = await tx.get(`restaurants/${restaurantId}/orders/${orderId}`);
          if (!orderSnap.exists) throw new ApiError(404, 'not-found', 'Order not found.');
          const order = orderSnap.data()!;
          if (order.restaurantId !== restaurantId) throw new ApiError(403, 'permission-denied', 'Order belongs to another restaurant.');
          if (order.status !== 'pending' && order.status !== 'confirmed') {
            throw new ApiError(412, 'failed-precondition', 'Items can only be modified before preparation starts.');
          }
          if (order.billId) throw new ApiError(412, 'failed-precondition', 'This order is already included in a bill and cannot be edited.');
          const sessionId = assertId(order.tableSessionId, 'tableSessionId');
          const sessionSnap = await tx.get(`restaurants/${restaurantId}/tableSessions/${sessionId}`);
          if (!sessionSnap.exists) throw new ApiError(404, 'not-found', 'Active table session not found.');
          const session = sessionSnap.data()!;
          if (session.restaurantId !== restaurantId || !['open', 'bill_requested'].includes(String(session.status)) || session.activeBillId) {
            throw new ApiError(412, 'failed-precondition', 'Table session is locked for billing or payment.');
          }
          const currentItems = Array.isArray(order.items) ? order.items as Array<Record<string, unknown>> : [];
          if (!currentItems.length) throw new ApiError(412, 'failed-precondition', 'Order has no editable items.');
          if (desired.size !== currentItems.length || currentItems.some(item => !desired.has(String(item.menuItemId)))) {
            throw new ApiError(400, 'invalid-argument', 'Update must include every existing order item.');
          }

          const originalItems = Array.isArray(order.originalItems) ? order.originalItems : currentItems;
          const cancellations = Array.isArray(order.itemCancellations) ? [...order.itemCancellations] : [];
          const nextItems: Array<Record<string, unknown>> = [];
          let nextSubtotal = 0;
          let cancelledMinor = 0;
          const newlyCancelled: Array<Record<string, unknown>> = [];
          const beverageLineIds = currentItems.filter(item => item.itemType === 'beverage' && Number(item.quantity) > (desired.get(String(item.menuItemId)) ?? Number(item.quantity))).map(item => String(item.menuItemId));
          const packagedRestoreIds = Array.from(new Set(currentItems.filter(item => Number(item.quantity) > (desired.get(String(item.menuItemId)) ?? Number(item.quantity)) && typeof item.packagedProductId === 'string').map(item => String(item.packagedProductId))));
          const packagedRestoreSnaps = await Promise.all(packagedRestoreIds.map(id => tx.get(`restaurants/${restaurantId}/packagedProducts/${id}`)));
          const packagedRestoreById = new Map(packagedRestoreIds.map((id,index) => [id, packagedRestoreSnaps[index]]));
          const packagedRestoreBatches = new Map<string, Array<{id:string;data:Record<string,unknown>;updateTime?:string}>>();
          for (const productId of packagedRestoreIds) packagedRestoreBatches.set(productId, await tx.listCollection(`restaurants/${restaurantId}/packagedProducts/${productId}/batches`));
          const packagedBatchRestoreQty = new Map<string, Map<string,number>>();
          const packagedRestores = new Map<string, number>();
          const beverageStockSnaps = await Promise.all(beverageLineIds.map(id => tx.get(`restaurants/${restaurantId}/beverages/${id}`)));
          const beveragePublicSnaps = await Promise.all(beverageLineIds.map(id => tx.get(`restaurants/${restaurantId}/beverageMenu/${id}`)));
          const beverageStockById = new Map(beverageLineIds.map((id,index) => [id, { privateSnap:beverageStockSnaps[index], publicSnap:beveragePublicSnaps[index] }]));
          const beverageStockUpdates: Array<{id:string; data:Record<string,unknown>; updateTime?:string; publicUpdateTime?:string}> = [];
          for (const item of currentItems) {
            const itemId = String(item.menuItemId);
            const oldQty = Number(item.quantity);
            const newQty = desired.get(itemId)!;
            const unitPrice = Number(item.unitPriceMinor);
            if (!Number.isInteger(oldQty) || oldQty < 1 || !Number.isInteger(unitPrice) || unitPrice < 0) {
              throw new ApiError(412, 'failed-precondition', 'Existing order line item data is invalid.');
            }
            if (newQty > oldQty) throw new ApiError(400, 'invalid-argument', 'An existing order quantity cannot be increased during cancellation.');
            const removed = oldQty - newQty;
            if (removed > 0 && typeof item.packagedProductId === 'string') {
              const productId = item.packagedProductId;
              const productSnap = packagedRestoreById.get(productId);
              if (!productSnap?.exists) throw new ApiError(412, 'failed-precondition', `Packaged stock record ${productId} is missing; cancellation cannot safely restore stock.`);
              const productData = productSnap.data()!;
              const perUnit = Number(item.packagedStockPerMenuUnit || 1);
              if (!Number.isInteger(perUnit) || perUnit < 1 || productData.restaurantId !== restaurantId || !Number.isInteger(productData.stockQty) || Number(productData.stockQty) < 0) throw new ApiError(412, 'failed-precondition', 'Packaged stock mapping is invalid; cancellation cannot safely restore stock.');
              packagedRestores.set(productId, (packagedRestores.get(productId) || 0) + removed * perUnit);
            }
            if (removed > 0) {
              const amountMinor = removed * unitPrice;
              cancelledMinor += amountMinor;
              newlyCancelled.push({
                menuItemId: itemId,
                name: String(item.name || itemId),
                cancelledQuantity: removed,
                unitPriceMinor: unitPrice,
                amountMinor,
                reason,
                cancelledByUid: uid,
                cancelledAt: SERVER_TS_MARKER,
              });
            }
            let nextItem: Record<string, unknown> = { ...item, quantity: newQty };
            if (removed > 0 && typeof item.packagedProductId === 'string') {
              const productId = item.packagedProductId;
              const batchDocs = packagedRestoreBatches.get(productId) ?? [];
              const allocations = Array.isArray(item.packagedCostAllocations) ? (item.packagedCostAllocations as Array<Record<string,unknown>>).map(a=>({batchId:String(a.batchId),quantity:Number(a.quantity),unitCostMinor:Number(a.unitCostMinor)})) : [];
              if (batchDocs.length > 0 && allocations.length === 0) throw new ApiError(412,'failed-precondition','This packaged product order has no FIFO batch snapshot; manual stock reconciliation is required before cancellation.');
              const retained = allocations.map(a=>({...a}));
              let restoreRemaining = removed * Number(item.packagedStockPerMenuUnit || 1);
              for (let index=retained.length-1; index>=0 && restoreRemaining>0; index--) {
                const allocation=retained[index];
                const restore=Math.min(restoreRemaining,allocation.quantity);
                const batch=batchDocs.find(b=>b.id===allocation.batchId);
                if(!batch) throw new ApiError(412,'failed-precondition',`Original packaged FIFO batch ${allocation.batchId} is missing.`);
                batch.data={...batch.data,remainingQty:Number(batch.data.remainingQty||0)+restore};
                allocation.quantity-=restore;
                restoreRemaining-=restore;
                const byBatch=packagedBatchRestoreQty.get(productId) ?? new Map<string,number>();
                byBatch.set(batch.id,(byBatch.get(batch.id)||0)+restore);
                packagedBatchRestoreQty.set(productId,byBatch);
              }
              if(restoreRemaining>0) throw new ApiError(412,'failed-precondition','Packaged FIFO allocations do not cover the cancelled quantity.');
              nextItem={...nextItem,packagedCostAllocations:retained.filter(a=>a.quantity>0)};
            }
            if (removed > 0 && item.itemType === 'beverage') {
              const stockPair = beverageStockById.get(itemId);
              const stockSnap = stockPair?.privateSnap;
              const publicStockSnap = stockPair?.publicSnap;
              if (!stockSnap?.exists || !publicStockSnap?.exists) throw new ApiError(412, 'failed-precondition', `Beverage stock record ${itemId} is missing; cancellation cannot safely restore stock.`);
              const allocations = Array.isArray(item.costAllocations) ? (item.costAllocations as Array<Record<string,unknown>>).map(a=>({batchId:String(a.batchId),quantity:Number(a.quantity),unitCostMinor:Number(a.unitCostMinor)})) : [];
              if (!allocations.length) throw new ApiError(412, 'failed-precondition', 'This beverage order has no FIFO allocation snapshot; manual stock reconciliation is required.');
              const stockData = stockSnap.data()!;
              const batches = Array.isArray(stockData.batches) ? (stockData.batches as Array<Record<string,unknown>>).map(b=>({...b})) : [];
              const retained = allocations.map(a=>({...a}));
              let restoreRemaining = removed;
              for (let index=retained.length-1; index>=0 && restoreRemaining>0; index--) {
                const allocation=retained[index];
                const restore=Math.min(restoreRemaining,allocation.quantity);
                const batch=batches.find(b=>String(b.batchId)===allocation.batchId);
                if(!batch) throw new ApiError(412,'failed-precondition',`Original FIFO batch ${allocation.batchId} is missing.`);
                batch.remainingQuantity=Number(batch.remainingQuantity||0)+restore;
                allocation.quantity-=restore;
                restoreRemaining-=restore;
              }
              if(restoreRemaining>0) throw new ApiError(412,'failed-precondition','FIFO allocations do not cover the cancelled quantity.');
              const retainedAllocations=retained.filter(a=>a.quantity>0);
              const retainedCost=retainedAllocations.reduce((sum,a)=>sum+a.quantity*a.unitCostMinor,0);
              const stockAvailable=Number(stockData.stockAvailable||0)+removed;
              beverageStockUpdates.push({id:itemId,data:{batches,stockAvailable,isAvailable:stockAvailable>0,updatedAt:SERVER_TS_MARKER},updateTime:stockSnap.updateTime,publicUpdateTime:publicStockSnap.updateTime});
              nextItem={...nextItem,costAllocations:retainedAllocations,costTotalMinor:retainedCost,unitCostMinor:newQty>0?Math.floor(retainedCost/newQty):0};
            }
            if (newQty > 0) {
              nextItems.push(nextItem);
              nextSubtotal += unitPrice * newQty;
            }
          }
          if (!newlyCancelled.length) throw new ApiError(400, 'invalid-argument', 'No item quantity was reduced.');
          if (!Number.isSafeInteger(nextSubtotal) || !Number.isSafeInteger(cancelledMinor)) {
            throw new ApiError(400, 'invalid-argument', 'Updated order total exceeds safe limits.');
          }
          const allCancelled = nextItems.length === 0;
          const oldSubtotal = Number(order.subtotalMinor || 0);
          const oldTax = Number(order.taxMinor || 0);
          if (!Number.isSafeInteger(oldSubtotal) || oldSubtotal < 0 || !Number.isSafeInteger(oldTax) || oldTax < 0) {
            throw new ApiError(412, 'failed-precondition', 'Existing order pricing data is invalid.');
          }
          // Preserve any previously applied tax proportionally; never silently zero tax on an edit.
          const nextTax = oldSubtotal > 0 ? Math.round((oldTax * nextSubtotal) / oldSubtotal) : 0;
          const nextTotal = nextSubtotal + nextTax;
          if (!Number.isSafeInteger(nextTax) || !Number.isSafeInteger(nextTotal)) {
            throw new ApiError(400, 'invalid-argument', 'Updated order total exceeds safe limits.');
          }
          // Write only changed fields. Rewriting the decoded document would turn Firestore
          // timestamp values (createdAt, openedAt, etc.) into strings and corrupt reporting.
          const nextOrder = {
            originalItems,
            items: nextItems,
            itemCancellations: [...cancellations, ...newlyCancelled],
            subtotalMinor: nextSubtotal,
            taxMinor: nextTax,
            totalMinor: nextTotal,
            status: allCancelled ? 'cancelled' : order.status,
            updatedAt: SERVER_TS_MARKER,
          };
          const nextSession = {
            runningSubtotalMinor: Math.max(0, Number(session.runningSubtotalMinor || 0) - oldSubtotal + nextSubtotal),
            activeOrderCount: Math.max(0, Number(session.activeOrderCount || 0) - (allCancelled ? 1 : 0)),
            updatedAt: SERVER_TS_MARKER,
          };
          for (const [productId, quantity] of packagedRestores) {
            const productSnap = packagedRestoreById.get(productId)!;
            const productData = productSnap.data()!;
            tx.update(`restaurants/${restaurantId}/packagedProducts/${productId}`, { stockQty:Number(productData.stockQty)+quantity, updatedAt:SERVER_TS_MARKER }, productSnap.updateTime);
          }
          for (const [productId, quantities] of packagedBatchRestoreQty) {
            const docs = packagedRestoreBatches.get(productId) ?? [];
            for (const batch of docs) {
              const add = quantities.get(batch.id) || 0;
              if (add > 0) tx.update(`restaurants/${restaurantId}/packagedProducts/${productId}/batches/${batch.id}`, { remainingQty:Number(batch.data.remainingQty), updatedAt:SERVER_TS_MARKER }, batch.updateTime);
            }
          }
          for (const stockUpdate of beverageStockUpdates) {
            tx.update(`restaurants/${restaurantId}/beverages/${stockUpdate.id}`, stockUpdate.data, stockUpdate.updateTime);
            tx.update(`restaurants/${restaurantId}/beverageMenu/${stockUpdate.id}`, { stockAvailable:stockUpdate.data.stockAvailable, isAvailable:stockUpdate.data.isAvailable, updatedAt:SERVER_TS_MARKER }, stockUpdate.publicUpdateTime);
          }
          tx.update(`restaurants/${restaurantId}/orders/${orderId}`, nextOrder, orderSnap.updateTime);
          tx.update(`restaurants/${restaurantId}/tableSessions/${sessionId}`, nextSession, sessionSnap.updateTime);
          writePosAudit(tx, db, restaurantId, 'order_items_modified', 'order', orderId, uid,
            `Cancelled ${newlyCancelled.reduce((sum, item) => sum + Number(item.cancelledQuantity), 0)} item unit(s) from order ${orderId}`,
            { tableSessionId: sessionId, cancelledMinor, reason, allCancelled });
          return nextOrder;
        });
        return jsonResponse(200, updatedOrder, cors);
      }

      if (pathname === '/pos/sessions/open') {
        const tableId = assertId(body.tableId, 'tableId');
        const sessionDoc = await db.runTransaction(async (tx) => {
          const { uid } = await authorizeStaff(tx, auth, restaurantId);
          const [tSnap, lSnap] = await Promise.all([
            tx.get(`restaurants/${restaurantId}/tables/${tableId}`),
            tx.get(`restaurants/${restaurantId}/tableActiveLocks/${tableId}`),
          ]);
          if (!tSnap.exists || tSnap.data()?.active !== true) {
            throw new ApiError(412, 'failed-precondition', 'Table does not exist or is inactive.');
          }
          const tData = tSnap.data()!;
          if (tData.restaurantId && tData.restaurantId !== restaurantId) {
            throw new ApiError(403, 'permission-denied', 'Table does not belong to this restaurant.');
          }

          if (lSnap.exists && typeof lSnap.data()?.sessionId === 'string') {
            const existingId = lSnap.data()!.sessionId as string;
            if (SAFE_ID_REGEX.test(existingId)) {
              const sSnap = await tx.get(
                `restaurants/${restaurantId}/tableSessions/${existingId}`
              );
              if (
                sSnap.exists &&
                sSnap.data()?.restaurantId === restaurantId &&
                sSnap.data()?.status !== 'closed' &&
                sSnap.data()?.status !== 'voided'
              ) {
                return sSnap.data()!;
              }
            }
          }

          const sessionId = db.randomId();
          const docData = {
            id: sessionId,
            restaurantId,
            tableId,
            tableNumber: String(tData.tableNumber),
            tableLabel: String(tData.label || `Table ${tData.tableNumber}`),
            status: 'open',
            orderIds: [],
            activeOrderCount: 0,
            runningSubtotalMinor: 0,
            activeBillId: null,
            paymentStatus: 'unpaid',
            openedByUid: uid,
            openedSource: 'staff_pos',
            openedAt: SERVER_TS_MARKER,
            billRequestedAt: null,
            closedAt: null,
            closedByUid: null,
            updatedAt: SERVER_TS_MARKER,
          };
          tx.create(`restaurants/${restaurantId}/tableSessions/${sessionId}`, docData);
          const lockPayload = {
            tableId,
            tableNumber: String(tData.tableNumber),
            sessionId,
            status: 'open',
            updatedAt: SERVER_TS_MARKER,
          };
          if (lSnap.exists) {
            tx.update(
              `restaurants/${restaurantId}/tableActiveLocks/${tableId}`,
              lockPayload,
              lSnap.updateTime
            );
          } else {
            tx.create(`restaurants/${restaurantId}/tableActiveLocks/${tableId}`, lockPayload);
          }
          tx.update(
            `restaurants/${restaurantId}/tables/${tableId}`,
            {
              ...tData,
              activeSessionId: sessionId,
              occupancyStatus: 'occupied',
              updatedAt: SERVER_TS_MARKER,
            },
            tSnap.updateTime
          );
          writePosAudit(
            tx,
            db,
            restaurantId,
            'session_opened',
            'tableSession',
            sessionId,
            uid,
            `Staff opened session for Table ${String(tData.tableNumber ?? '')}`,
            { tableId }
          );
          return docData;
        });
        return jsonResponse(200, sessionDoc, cors);
      }

      if (pathname === '/pos/sessions/request-bill') {
        const sessionId = assertId(body.tableSessionId, 'tableSessionId');
        const updated = await db.runTransaction(async (tx) => {
          const { uid } = await authorizeStaff(tx, auth, restaurantId);
          const sSnap = await tx.get(`restaurants/${restaurantId}/tableSessions/${sessionId}`);
          if (!sSnap.exists) throw new ApiError(404, 'not-found', 'Session not found.');
          const sData = sSnap.data()!;
          if (sData.restaurantId !== restaurantId) {
            throw new ApiError(403, 'permission-denied', 'Session belongs to another restaurant.');
          }
          if (sData.status === 'closed' || sData.status === 'voided') {
            throw new ApiError(412, 'failed-precondition', 'Session is already closed.');
          }
          if (sData.status === 'payment_pending') {
            return sData;
          }
          const tSnap = await tx.get(
            `restaurants/${restaurantId}/tables/${String(sData.tableId)}`
          );
          const next = {
            ...sData,
            status: 'bill_requested',
            billRequestedAt: sData.billRequestedAt ?? SERVER_TS_MARKER,
            updatedAt: SERVER_TS_MARKER,
          };
          tx.update(`restaurants/${restaurantId}/tableSessions/${sessionId}`, next, sSnap.updateTime);
          if (tSnap.exists) {
            tx.update(
              `restaurants/${restaurantId}/tables/${String(sData.tableId)}`,
              {
                ...tSnap.data()!,
                occupancyStatus: 'bill_requested',
                updatedAt: SERVER_TS_MARKER,
              },
              tSnap.updateTime
            );
          }
          writePosAudit(
            tx,
            db,
            restaurantId,
            'bill_requested',
            'tableSession',
            sessionId,
            uid,
            `Marked Table ${String(sData.tableNumber ?? '')} as Bill Requested`,
            { tableId: sData.tableId }
          );
          return next;
        });
        return jsonResponse(200, updated, cors);
      }

      if (pathname === '/pos/sessions/reopen') {
        const sessionId = assertId(body.tableSessionId, 'tableSessionId');
        const updated = await db.runTransaction(async (tx) => {
          const { uid } = await authorizeStaff(tx, auth, restaurantId);
          const sSnap = await tx.get(`restaurants/${restaurantId}/tableSessions/${sessionId}`);
          if (!sSnap.exists) throw new ApiError(404, 'not-found', 'Session not found.');
          const sData = sSnap.data()!;
          if (sData.restaurantId !== restaurantId) {
            throw new ApiError(403, 'permission-denied', 'Session belongs to another restaurant.');
          }
          if (sData.status === 'closed' || sData.status === 'voided') {
            throw new ApiError(412, 'failed-precondition', 'Closed sessions cannot be reopened.');
          }
          const activeBillId =
            typeof sData.activeBillId === 'string' && SAFE_ID_REGEX.test(sData.activeBillId)
              ? sData.activeBillId
              : null;
          const bSnap = activeBillId
            ? await tx.get(`restaurants/${restaurantId}/bills/${activeBillId}`)
            : null;
          const tSnap = await tx.get(
            `restaurants/${restaurantId}/tables/${String(sData.tableId)}`
          );

          if (bSnap && bSnap.exists) {
            const bd = bSnap.data()!;
            if (bd.restaurantId !== restaurantId) {
              throw new ApiError(403, 'permission-denied', 'Bill belongs to another restaurant.');
            }
            if (
              Number(bd.paidMinor || 0) > 0 ||
              bd.paymentStatus === 'paid' ||
              bd.paymentStatus === 'partially_paid'
            ) {
              throw new ApiError(
                412,
                'failed-precondition',
                'Cannot reopen after payments are recorded.'
              );
            }
            if (bd.status !== 'voided') {
              tx.update(
                `restaurants/${restaurantId}/bills/${bSnap.id}`,
                {
                  ...bd,
                  status: 'voided',
                  paymentStatus: 'voided',
                  updatedAt: SERVER_TS_MARKER,
                },
                bSnap.updateTime
              );
              writePosAudit(
                tx,
                db,
                restaurantId,
                'bill_voided',
                'bill',
                bSnap.id,
                uid,
                `Voided unpaid bill ${String(bd.billNumber ?? bSnap.id)} upon reopening Table ${String(sData.tableNumber ?? '')}`,
                { tableSessionId: sessionId }
              );
            }
          }

          const next = {
            ...sData,
            status: 'open',
            activeBillId: null,
            updatedAt: SERVER_TS_MARKER,
          };
          tx.update(`restaurants/${restaurantId}/tableSessions/${sessionId}`, next, sSnap.updateTime);
          if (tSnap.exists) {
            tx.update(
              `restaurants/${restaurantId}/tables/${String(sData.tableId)}`,
              { ...tSnap.data()!, occupancyStatus: 'occupied', updatedAt: SERVER_TS_MARKER },
              tSnap.updateTime
            );
          }
          writePosAudit(
            tx,
            db,
            restaurantId,
            'session_reopened',
            'tableSession',
            sessionId,
            uid,
            `Reopened Table ${String(sData.tableNumber ?? '')} for additional orders`,
            { tableId: sData.tableId }
          );
          return next;
        });
        return jsonResponse(200, updated, cors);
      }

      if (pathname === '/pos/bills/generate') {
        const sessionId = assertId(body.tableSessionId, 'tableSessionId');
        const idempotencyKey =
          typeof body.idempotencyKey === 'string' &&
          IDEMPOTENCY_KEY_REGEX.test(body.idempotencyKey.trim())
            ? body.idempotencyKey.trim()
            : '';
        if (!idempotencyKey) {
          throw new ApiError(400, 'invalid-argument', 'Valid idempotencyKey required.');
        }

        const discountType =
          body.discountType === 'flat' || body.discountType === 'percent'
            ? body.discountType
            : body.discountType === undefined || body.discountType === null || body.discountType === 'none'
              ? 'none'
              : (() => {
                  throw new ApiError(400, 'invalid-argument', 'Invalid discountType.');
                })();

        if (
          discountType !== 'none' &&
          body.discountValue !== undefined &&
          body.discountValue !== null &&
          (typeof body.discountValue !== 'number' ||
            !Number.isFinite(body.discountValue) ||
            body.discountValue < 0)
        ) {
          throw new ApiError(400, 'invalid-argument', 'discountValue must be a non-negative number.');
        }

        const discountReason =
          typeof body.discountReason === 'string' && body.discountReason.trim()
            ? body.discountReason.trim().slice(0, 120)
            : null;

        const billRequestHash = await sha256Hex(
          JSON.stringify({
            restaurantId,
            tableSessionId: sessionId,
            discountType,
            discountValue: body.discountValue ?? 0,
            discountReason,
          })
        );
        const idemHash = await sha256Hex(`bill:${restaurantId}:${sessionId}:${idempotencyKey}`);

        const billOut = await db.runTransaction(async (tx) => {
          const { uid, currency } = await authorizeStaff(tx, auth, restaurantId);
          const idemSnap = await tx.get(
            `restaurants/${restaurantId}/posIdempotency/${idemHash}`
          );
          if (idemSnap.exists) {
            const idemData = idemSnap.data() ?? {};
            if (
              idemData.type !== 'bill' ||
              (typeof idemData.requestHash === 'string' &&
                idemData.requestHash !== billRequestHash) ||
              typeof idemData.entityId !== 'string'
            ) {
              throw new ApiError(
                409,
                'already-exists',
                'This idempotencyKey has already been used for a different bill request.'
              );
            }
            const bSnap = await tx.get(
              `restaurants/${restaurantId}/bills/${idemData.entityId}`
            );
            if (bSnap.exists) return { bill: bSnap.data()!, deduplicated: true };
          }

          const [sSnap, cfgSnap, cntSnap] = await Promise.all([
            tx.get(`restaurants/${restaurantId}/tableSessions/${sessionId}`),
            tx.get(`restaurants/${restaurantId}/settings/pos`),
            tx.get(`restaurants/${restaurantId}/posCounters/bills`),
          ]);
          if (!sSnap.exists) throw new ApiError(404, 'not-found', 'Session not found.');
          const sData = sSnap.data()!;
          if (sData.restaurantId !== restaurantId) {
            throw new ApiError(403, 'permission-denied', 'Session belongs to another restaurant.');
          }
          if (sData.status === 'closed' || sData.status === 'voided') {
            throw new ApiError(412, 'failed-precondition', 'Session already closed.');
          }
          const orderIds = Array.isArray(sData.orderIds)
            ? (sData.orderIds as unknown[]).filter(
                (id): id is string => typeof id === 'string' && SAFE_ID_REGEX.test(id)
              )
            : [];
          if (orderIds.length === 0) {
            throw new ApiError(412, 'failed-precondition', 'Session has no orders.');
          }

          const priorBillId =
            typeof sData.activeBillId === 'string' && SAFE_ID_REGEX.test(sData.activeBillId)
              ? sData.activeBillId
              : null;
          const [priorBillSnap, tSnap, ...orderSnaps] = await Promise.all([
            priorBillId
              ? tx.get(`restaurants/${restaurantId}/bills/${priorBillId}`)
              : Promise.resolve(null),
            tx.get(`restaurants/${restaurantId}/tables/${String(sData.tableId)}`),
            ...orderIds.map((oid) => tx.get(`restaurants/${restaurantId}/orders/${oid}`)),
          ]);

          // Inspect activeBillId before creating a new bill
          let voidedDraftBill: { id: string; data: Record<string, unknown>; updateTime?: string } | null =
            null;
          if (priorBillSnap && priorBillSnap.exists) {
            const priorData = priorBillSnap.data()!;
            if (priorData.restaurantId && priorData.restaurantId !== restaurantId) {
              throw new ApiError(
                403,
                'permission-denied',
                'Active bill belongs to another restaurant.'
              );
            }
            const priorPaid = Number(priorData.paidMinor || 0);
            if (
              priorPaid > 0 ||
              priorData.paymentStatus === 'paid' ||
              priorData.paymentStatus === 'partially_paid' ||
              priorData.status === 'settled'
            ) {
              throw new ApiError(
                412,
                'failed-precondition',
                'A bill with recorded payments or settled status already exists for this session.'
              );
            }
            if (priorData.status === 'draft') {
              voidedDraftBill = {
                id: priorBillSnap.id,
                data: priorData,
                updateTime: priorBillSnap.updateTime,
              };
            } else if (priorData.status !== 'voided') {
              throw new ApiError(
                412,
                'failed-precondition',
                'An active finalized bill already exists for this session. Reopen the session before generating a revised bill.'
              );
            }
          }

          const grouped = new Map<
            string,
            {
              menuItemId: string;
              name: string;
              unitPriceMinor: number;
              quantity: number;
              lineSubtotalMinor: number;
              orderIds: string[];
            }
          >();
          const includedIds: string[] = [];
          const includedSnaps: typeof orderSnaps = [];

          for (const oSnap of orderSnaps) {
            if (!oSnap.exists) continue;
            const oData = oSnap.data()!;
            if (oData.restaurantId !== restaurantId) {
              throw new ApiError(
                403,
                'permission-denied',
                `Order "${oSnap.id}" does not belong to restaurant "${restaurantId}".`
              );
            }
            if (oData.status === 'cancelled') continue;
            if (oData.pricingVerified !== true) {
              throw new ApiError(412, 'failed-precondition', `Order ${oSnap.id} unverified.`);
            }
            includedIds.push(oSnap.id);
            includedSnaps.push(oSnap);
            for (const line of (Array.isArray(oData.items)
              ? oData.items
              : []) as Array<Record<string, unknown>>) {
              const mid = String(line.menuItemId || '');
              const price = clampInt(line.unitPriceMinor, 0, MAX_PRICE_MINOR, 0);
              const qty = clampInt(line.quantity, 0, 999, 0);
              if (!mid || qty <= 0) continue;
              const k = `${mid}::${price}`;
              const ex = grouped.get(k);
              if (ex) {
                ex.quantity += qty;
                ex.lineSubtotalMinor = ex.unitPriceMinor * ex.quantity;
                if (!ex.orderIds.includes(oSnap.id)) ex.orderIds.push(oSnap.id);
              } else {
                grouped.set(k, {
                  menuItemId: mid,
                  name: String(line.name || 'Item'),
                  unitPriceMinor: price,
                  quantity: qty,
                  lineSubtotalMinor: price * qty,
                  orderIds: [oSnap.id],
                });
              }
            }
          }
          if (includedIds.length === 0 || grouped.size === 0) {
            throw new ApiError(412, 'failed-precondition', 'No active items to bill.');
          }

          const lineItems = Array.from(grouped.values()).sort((a, b) =>
            a.name.localeCompare(b.name)
          );
          const subtotalMinor = lineItems.reduce((s, x) => s + x.lineSubtotalMinor, 0);
          const cfg = cfgSnap.exists ? cfgSnap.data()! : {};
          const taxMode =
            cfg.taxMode === 'none' || cfg.taxMode === 'inclusive'
              ? cfg.taxMode
              : 'exclusive';
          const taxLabel =
            typeof cfg.taxLabel === 'string' && cfg.taxLabel.trim()
              ? cfg.taxLabel.trim()
              : 'GST';
          const taxRateBps = clampInt(cfg.taxRateBps, 0, 5000, 500);
          const serviceChargeBps = clampInt(cfg.serviceChargeBps, 0, 2500, 0);
          const roundingMode =
            cfg.roundingMode === 'nearest_100' || cfg.roundingMode === 'nearest_50'
              ? cfg.roundingMode
              : 'none';

          const discountValue =
            discountType === 'flat'
              ? clampInt(body.discountValue, 0, subtotalMinor, 0)
              : discountType === 'percent'
                ? clampInt(body.discountValue, 0, 10000, 0)
                : 0;
          const discountMinor =
            discountType === 'flat'
              ? discountValue
              : discountType === 'percent'
                ? Math.min(subtotalMinor, Math.round((subtotalMinor * discountValue) / 10000))
                : 0;
          const netSubtotal = Math.max(0, subtotalMinor - discountMinor);
          const serviceChargeMinor =
            serviceChargeBps > 0 ? Math.round((netSubtotal * serviceChargeBps) / 10000) : 0;
          const taxableBase = netSubtotal + serviceChargeMinor;
          const taxMinor =
            taxMode === 'none' || taxRateBps <= 0
              ? 0
              : taxMode === 'exclusive'
                ? Math.round((taxableBase * taxRateBps) / 10000)
                : Math.round((taxableBase * taxRateBps) / (10000 + taxRateBps));
          const unrounded = taxMode === 'exclusive' ? taxableBase + taxMinor : taxableBase;
          const totalMinor = Math.max(
            0,
            roundingMode === 'nearest_100'
              ? Math.round(unrounded / 100) * 100
              : roundingMode === 'nearest_50'
                ? Math.round(unrounded / 50) * 50
                : unrounded
          );
          const roundOffMinor = totalMinor - unrounded;
          const nextSeq = cntSnap.exists ? Number(cntSnap.data()?.nextSequence || 1) : 1;
          const billNumber = `INV-${new Date().getUTCFullYear()}-${String(nextSeq).padStart(6, '0')}`;
          const billId = db.randomId();
          const isZero = totalMinor === 0;
          const billDoc = {
            id: billId,
            restaurantId,
            billNumber,
            tableSessionId: sessionId,
            tableId: String(sData.tableId),
            tableNumber: String(sData.tableNumber),
            orderIds: includedIds,
            lineItems,
            currency,
            subtotalMinor,
            discountType,
            discountValue,
            discountMinor,
            discountReason,
            serviceChargeBps,
            serviceChargeMinor,
            taxBreakdown:
              taxRateBps > 0 && taxMode !== 'none'
                ? [{ label: taxLabel, rateBps: taxRateBps, mode: taxMode, amountMinor: taxMinor }]
                : [],
            taxMinor,
            roundOffMinor,
            totalMinor,
            paidMinor: 0,
            balanceDueMinor: totalMinor,
            paymentStatus: isZero ? 'paid' : 'unpaid',
            status: isZero ? 'settled' : 'finalized',
            printCount: 0,
            generatedByUid: uid,
            createdAt: SERVER_TS_MARKER,
            updatedAt: SERVER_TS_MARKER,
            settledAt: isZero ? SERVER_TS_MARKER : null,
            lastPrintedAt: null,
          };

          if (voidedDraftBill) {
            tx.update(
              `restaurants/${restaurantId}/bills/${voidedDraftBill.id}`,
              {
                ...voidedDraftBill.data,
                status: 'voided',
                paymentStatus: 'voided',
                updatedAt: SERVER_TS_MARKER,
              },
              voidedDraftBill.updateTime
            );
            writePosAudit(
              tx,
              db,
              restaurantId,
              'bill_voided',
              'bill',
              voidedDraftBill.id,
              uid,
              `Voided previous unpaid draft bill ${String(voidedDraftBill.data.billNumber ?? voidedDraftBill.id)} upon generating ${billNumber}`,
              { tableSessionId: sessionId, supersededByBillId: billId }
            );
          }

          tx.create(`restaurants/${restaurantId}/bills/${billId}`, billDoc);
          if (cntSnap.exists) {
            tx.update(
              `restaurants/${restaurantId}/posCounters/bills`,
              { nextSequence: nextSeq + 1, updatedAt: SERVER_TS_MARKER },
              cntSnap.updateTime
            );
          } else {
            tx.create(`restaurants/${restaurantId}/posCounters/bills`, {
              nextSequence: nextSeq + 1,
              updatedAt: SERVER_TS_MARKER,
            });
          }
          for (const os of includedSnaps) {
            tx.update(
              `restaurants/${restaurantId}/orders/${os.id}`,
              { ...os.data()!, billId, updatedAt: SERVER_TS_MARKER },
              os.updateTime
            );
          }
          tx.update(
            `restaurants/${restaurantId}/tableSessions/${sessionId}`,
            {
              ...sData,
              status: 'payment_pending',
              activeBillId: billId,
              paymentStatus: isZero ? 'paid' : 'unpaid',
              updatedAt: SERVER_TS_MARKER,
            },
            sSnap.updateTime
          );
          if (tSnap.exists) {
            tx.update(
              `restaurants/${restaurantId}/tables/${String(sData.tableId)}`,
              { ...tSnap.data()!, occupancyStatus: 'payment_pending', updatedAt: SERVER_TS_MARKER },
              tSnap.updateTime
            );
          }
          tx.create(`restaurants/${restaurantId}/posIdempotency/${idemHash}`, {
            entityId: billId,
            type: 'bill',
            requestHash: billRequestHash,
            actorUid: uid,
            createdAt: SERVER_TS_MARKER,
          });
          writePosAudit(
            tx,
            db,
            restaurantId,
            'bill_generated',
            'bill',
            billId,
            uid,
            `Generated consolidated bill ${billNumber} for Table ${String(sData.tableNumber ?? '')} (${totalMinor} minor)`,
            { tableSessionId: sessionId, totalMinor, discountMinor }
          );
          return { bill: billDoc, deduplicated: false };
        });
        return jsonResponse(200, billOut, cors);
      }

      if (pathname === '/pos/bills/printed') {
        const billId = assertId(body.billId, 'billId');
        const updated = await db.runTransaction(async (tx) => {
          const { uid } = await authorizeStaff(tx, auth, restaurantId);
          const bSnap = await tx.get(`restaurants/${restaurantId}/bills/${billId}`);
          if (!bSnap.exists) throw new ApiError(404, 'not-found', 'Bill not found.');
          const bData = bSnap.data()!;
          if (bData.restaurantId && bData.restaurantId !== restaurantId) {
            throw new ApiError(403, 'permission-denied', 'Bill belongs to another restaurant.');
          }

          const sessionId = assertId(bData.tableSessionId, 'bill.tableSessionId');
          const sSnap = await tx.get(`restaurants/${restaurantId}/tableSessions/${sessionId}`);
          if (!sSnap.exists) throw new ApiError(404, 'not-found', 'Bill table session not found.');
          const sData = sSnap.data()!;
          if (sData.restaurantId !== restaurantId || sData.activeBillId !== billId) {
            throw new ApiError(412, 'failed-precondition', 'Bill is not the active bill for this table session.');
          }

          const tableId = assertId(sData.tableId, 'session.tableId');
          const [tSnap, lSnap] = await Promise.all([
            tx.get(`restaurants/${restaurantId}/tables/${tableId}`),
            tx.get(`restaurants/${restaurantId}/tableActiveLocks/${tableId}`),
          ]);
          if (!tSnap.exists) throw new ApiError(404, 'not-found', 'Bill table not found.');

          const nextCount = Number(bData.printCount || 0) + 1;
          const next = {
            ...bData,
            printCount: nextCount,
            lastPrintedAt: SERVER_TS_MARKER,
            updatedAt: SERVER_TS_MARKER,
          };
          tx.update(`restaurants/${restaurantId}/bills/${billId}`, next, bSnap.updateTime);

          // Printing the final bill ends this table session; payment is handled outside AUREVO.
          if (sData.status !== 'closed' && sData.status !== 'voided') {
            tx.update(
              `restaurants/${restaurantId}/tableSessions/${sessionId}`,
              {
                ...sData,
                status: 'closed',
                closedAt: SERVER_TS_MARKER,
                closedByUid: uid,
                updatedAt: SERVER_TS_MARKER,
              },
              sSnap.updateTime
            );
            if (lSnap.exists && lSnap.data()?.sessionId === sessionId) {
              tx.delete(`restaurants/${restaurantId}/tableActiveLocks/${tableId}`);
            }
            if (tSnap.data()?.activeSessionId === sessionId) {
              tx.update(
                `restaurants/${restaurantId}/tables/${tableId}`,
                {
                  ...tSnap.data()!,
                  activeSessionId: null,
                  occupancyStatus: 'available',
                  updatedAt: SERVER_TS_MARKER,
                },
                tSnap.updateTime
              );
            }
            writePosAudit(
              tx,
              db,
              restaurantId,
              'session_closed_after_bill_print',
              'tableSession',
              sessionId,
              uid,
              `Released Table ${String(sData.tableNumber ?? '')} after final bill print; payment remains outside AUREVO`,
              { tableId, billId }
            );
          }

          writePosAudit(
            tx,
            db,
            restaurantId,
            'bill_printed',
            'bill',
            billId,
            uid,
            `${nextCount > 1 ? 'Reprinted' : 'Printed'} bill ${String(bData.billNumber ?? billId)} (count ${nextCount})`,
            {
              tableSessionId: sessionId,
              printCount: nextCount,
              tableReleased: sData.status !== 'closed' && sData.status !== 'voided',
            }
          );
          return { ...next, tableReleased: sData.status !== 'closed' && sData.status !== 'voided' };
        });
        return jsonResponse(200, updated, cors);
      }

      if (pathname === '/pos/payments/record') {
        for (const k of Object.keys(body)) {
          if (FORBIDDEN_CARD_KEYS.has(k.toLowerCase())) {
            throw new ApiError(400, 'invalid-argument', `Sensitive card field "${k}" is forbidden.`);
          }
        }
        const billId = assertId(body.billId, 'billId');
        const idempotencyKey =
          typeof body.idempotencyKey === 'string' &&
          IDEMPOTENCY_KEY_REGEX.test(body.idempotencyKey.trim())
            ? body.idempotencyKey.trim()
            : '';
        if (!idempotencyKey) {
          throw new ApiError(400, 'invalid-argument', 'Valid idempotencyKey required.');
        }
        const method = body.method;
        if (method !== 'cash' && method !== 'upi' && method !== 'card') {
          throw new ApiError(400, 'invalid-argument', 'Method must be cash, upi, or card.');
        }
        const amountMinor = body.amountMinor;
        if (
          typeof amountMinor !== 'number' ||
          !Number.isSafeInteger(amountMinor) ||
          amountMinor <= 0 ||
          amountMinor > MAX_PRICE_MINOR
        ) {
          throw new ApiError(
            400,
            'invalid-argument',
            `amountMinor must be a positive safe integer up to ${MAX_PRICE_MINOR}.`
          );
        }

        let tenderedMinor: number | undefined;
        if (body.tenderedMinor !== undefined && body.tenderedMinor !== null) {
          if (
            typeof body.tenderedMinor !== 'number' ||
            !Number.isSafeInteger(body.tenderedMinor) ||
            body.tenderedMinor < amountMinor ||
            body.tenderedMinor > MAX_PRICE_MINOR
          ) {
            throw new ApiError(
              400,
              'invalid-argument',
              'tenderedMinor must be a safe integer >= amountMinor.'
            );
          }
          tenderedMinor = body.tenderedMinor;
        }

        const referenceId =
          typeof body.referenceId === 'string' && body.referenceId.trim()
            ? body.referenceId.trim().slice(0, 64)
            : null;
        const notes =
          typeof body.notes === 'string' && body.notes.trim()
            ? body.notes.trim().slice(0, 160)
            : undefined;

        const paymentRequestHash = await sha256Hex(
          JSON.stringify({
            restaurantId,
            billId,
            method,
            amountMinor,
            tenderedMinor: tenderedMinor ?? null,
            referenceId,
            notes: notes ?? null,
          })
        );
        const idemHash = await sha256Hex(`payment:${restaurantId}:${billId}:${idempotencyKey}`);

        const paymentOut = await db.runTransaction(async (tx) => {
          const { uid } = await authorizeStaff(tx, auth, restaurantId);
          const [idemSnap, bSnap] = await Promise.all([
            tx.get(`restaurants/${restaurantId}/posIdempotency/${idemHash}`),
            tx.get(`restaurants/${restaurantId}/bills/${billId}`),
          ]);
          if (idemSnap.exists) {
            const idemData = idemSnap.data() ?? {};
            if (
              idemData.type !== 'payment' ||
              (typeof idemData.requestHash === 'string' &&
                idemData.requestHash !== paymentRequestHash) ||
              typeof idemData.entityId !== 'string'
            ) {
              throw new ApiError(
                409,
                'already-exists',
                'This idempotencyKey has already been used for a different payment request.'
              );
            }
            const pSnap = await tx.get(
              `restaurants/${restaurantId}/payments/${idemData.entityId}`
            );
            if (pSnap.exists && bSnap.exists) {
              return { payment: pSnap.data()!, bill: bSnap.data()!, deduplicated: true };
            }
          }
          if (!bSnap.exists) throw new ApiError(404, 'not-found', 'Bill not found.');
          const bData = bSnap.data()!;
          if (bData.restaurantId && bData.restaurantId !== restaurantId) {
            throw new ApiError(403, 'permission-denied', 'Bill belongs to another restaurant.');
          }
          if (bData.status === 'voided' || bData.paymentStatus === 'voided') {
            throw new ApiError(
              412,
              'failed-precondition',
              'Cannot record payment against a voided bill.'
            );
          }

          const totalMinor = Number(bData.totalMinor || 0);
          const paidMinor = Number(bData.paidMinor || 0);
          const balanceDue = Number(bData.balanceDueMinor ?? totalMinor - paidMinor);
          if (balanceDue <= 0 || bData.paymentStatus === 'paid' || bData.status === 'settled') {
            throw new ApiError(412, 'failed-precondition', 'Bill is already paid in full.');
          }
          if (amountMinor > balanceDue) {
            throw new ApiError(400, 'invalid-argument', 'Payment exceeds remaining balance due.');
          }

          const sessionId = String(bData.tableSessionId || '');
          const sSnap = await tx.get(`restaurants/${restaurantId}/tableSessions/${sessionId}`);
          if (!sSnap.exists) throw new ApiError(404, 'not-found', 'Parent table session not found.');
          const sData = sSnap.data()!;
          if (sData.restaurantId !== restaurantId) {
            throw new ApiError(403, 'permission-denied', 'Session belongs to another restaurant.');
          }
          if (sData.status === 'closed' || sData.status === 'voided') {
            throw new ApiError(
              412,
              'failed-precondition',
              'Cannot record payment on a closed or voided session.'
            );
          }
          if (sData.activeBillId && sData.activeBillId !== billId) {
            throw new ApiError(
              412,
              'failed-precondition',
              'Cannot record payment against a superseded bill.'
            );
          }

          const nextPaid = paidMinor + amountMinor;
          const nextBal = totalMinor - nextPaid;
          const nextStatus = nextBal === 0 ? 'paid' : 'partially_paid';
          const paymentId = db.randomId();
          const paymentDoc = {
            id: paymentId,
            restaurantId,
            billId,
            tableSessionId: sessionId,
            tableNumber: String(bData.tableNumber),
            method,
            amountMinor,
            ...(tenderedMinor !== undefined
              ? { tenderedMinor, changeMinor: tenderedMinor - amountMinor }
              : {}),
            referenceId,
            ...(notes ? { notes } : {}),
            currency: String(bData.currency || 'INR'),
            status: 'confirmed',
            idempotencyKey,
            recordedByUid: uid,
            createdAt: SERVER_TS_MARKER,
          };
          const nextBill = {
            ...bData,
            paidMinor: nextPaid,
            balanceDueMinor: nextBal,
            paymentStatus: nextStatus,
            status: nextBal === 0 ? 'settled' : 'finalized',
            settledAt: nextBal === 0 ? SERVER_TS_MARKER : null,
            updatedAt: SERVER_TS_MARKER,
          };

          tx.create(`restaurants/${restaurantId}/payments/${paymentId}`, paymentDoc);
          tx.update(`restaurants/${restaurantId}/bills/${billId}`, nextBill, bSnap.updateTime);
          tx.update(
            `restaurants/${restaurantId}/tableSessions/${sessionId}`,
            { ...sData, paymentStatus: nextStatus, updatedAt: SERVER_TS_MARKER },
            sSnap.updateTime
          );
          tx.create(`restaurants/${restaurantId}/posIdempotency/${idemHash}`, {
            entityId: paymentId,
            type: 'payment',
            requestHash: paymentRequestHash,
            actorUid: uid,
            createdAt: SERVER_TS_MARKER,
          });
          writePosAudit(
            tx,
            db,
            restaurantId,
            'payment_recorded',
            'payment',
            paymentId,
            uid,
            `Recorded ${method.toUpperCase()} payment of ${amountMinor} minor on ${String(bData.billNumber ?? billId)}`,
            {
              billId,
              tableSessionId: sessionId,
              method,
              amountMinor,
              nextBalanceDue: nextBal,
            }
          );
          return { payment: paymentDoc, bill: nextBill, deduplicated: false };
        });
        return jsonResponse(200, paymentOut, cors);
      }

      if (pathname === '/pos/sessions/close') {
        const sessionId = assertId(body.tableSessionId, 'tableSessionId');
        const closed = await db.runTransaction(async (tx) => {
          const { uid } = await authorizeStaff(tx, auth, restaurantId);
          const sSnap = await tx.get(`restaurants/${restaurantId}/tableSessions/${sessionId}`);
          if (!sSnap.exists) throw new ApiError(404, 'not-found', 'Session not found.');
          const sData = sSnap.data()!;
          if (sData.restaurantId !== restaurantId) {
            throw new ApiError(403, 'permission-denied', 'Session belongs to another restaurant.');
          }
          if (sData.status === 'closed') return sData;
          const activeOrderCount = Number(sData.activeOrderCount || 0);
          if (activeOrderCount > 0) {
            if (typeof sData.activeBillId !== 'string' || !SAFE_ID_REGEX.test(sData.activeBillId)) {
              throw new ApiError(
                412,
                'failed-precondition',
                'Generate the consolidated bill before releasing this table.'
              );
            }
            const bSnap = await tx.get(
              `restaurants/${restaurantId}/bills/${sData.activeBillId}`
            );
            const bData = bSnap.exists ? bSnap.data()! : null;
            if (
              !bData ||
              bData.restaurantId !== restaurantId ||
              bData.tableSessionId !== sessionId ||
              bData.status === 'voided' ||
              Number(bData.printCount || 0) < 1
            ) {
              throw new ApiError(
                412,
                'failed-precondition',
                'Print the final consolidated bill before releasing this table.'
              );
            }
          }
          const tableId = String(sData.tableId);
          const [tSnap, lSnap] = await Promise.all([
            tx.get(`restaurants/${restaurantId}/tables/${tableId}`),
            tx.get(`restaurants/${restaurantId}/tableActiveLocks/${tableId}`),
          ]);
          const next = {
            ...sData,
            status: activeOrderCount === 0 ? 'voided' : 'closed',
            closedAt: SERVER_TS_MARKER,
            closedByUid: uid,
            updatedAt: SERVER_TS_MARKER,
          };
          tx.update(`restaurants/${restaurantId}/tableSessions/${sessionId}`, next, sSnap.updateTime);
          if (lSnap.exists && lSnap.data()?.sessionId === sessionId) {
            tx.delete(`restaurants/${restaurantId}/tableActiveLocks/${tableId}`);
          }
          if (tSnap.exists && tSnap.data()?.activeSessionId === sessionId) {
            tx.update(
              `restaurants/${restaurantId}/tables/${tableId}`,
              {
                ...tSnap.data()!,
                activeSessionId: null,
                occupancyStatus: 'available',
                updatedAt: SERVER_TS_MARKER,
              },
              tSnap.updateTime
            );
          }
          writePosAudit(
            tx,
            db,
            restaurantId,
            activeOrderCount === 0 ? 'session_voided' : 'session_closed',
            'tableSession',
            sessionId,
            uid,
            activeOrderCount === 0
              ? `Closed empty session for Table ${String(sData.tableNumber ?? '')}`
              : `Closed paid session for Table ${String(sData.tableNumber ?? '')}`,
            { activeBillId: sData.activeBillId ?? null, tableId }
          );
          return next;
        });
        return jsonResponse(200, closed, cors);
      }

      throw new ApiError(404, 'not-found', 'Endpoint not found.');
    } catch (error) {
      const origin = request.headers.get('Origin');
      const cors = buildCorsHeaders(origin, env);
      if (error instanceof ApiError) {
        return jsonResponse(
          error.status,
          { ok: false, error: { code: error.code, message: error.message, details: error.details } },
          cors
        );
      }
      return jsonResponse(
        500,
        { ok: false, error: { code: 'internal', message: 'Internal Worker error.' } },
        cors
      );
    }
  },
};
