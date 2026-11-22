export interface Env {
  FIREBASE_PROJECT_ID: string;
  FIREBASE_PROJECT_NUMBER: string;
  FIREBASE_SERVICE_ACCOUNT_JSON: string;
  ALLOWED_ORIGIN?: string;
  FIREBASE_APP_ID_ALLOWLIST?: string;
}

type Json = Record<string, unknown>;
type Claims = { sub?: string; aud?: string | string[]; iss?: string; exp?: number; iat?: number };
type FirestoreDoc = { name: string; fields?: Record<string, unknown>; updateTime?: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const keyCache = new Map<string, { keys: Json[]; expiresAt: number }>();
let accessTokenCache: { token: string; expiresAt: number } | null = null;

function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function decodeB64url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function decodeJsonPart(value: string): Json {
  return JSON.parse(decoder.decode(decodeB64url(value))) as Json;
}
function jsonResponse(status: number, body: Json, origin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "authorization, content-type, x-firebase-appcheck",
      "access-control-allow-methods": "POST, OPTIONS",
      "vary": "Origin",
    },
  });
}
function fail(status: number, code: string, message: string, origin: string): Response {
  return jsonResponse(status, { ok: false, error: { code, message } }, origin);
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, "0")).join("");
}
async function getJwks(url: string): Promise<Json[]> {
  const cached = keyCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.keys;
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to retrieve token verification keys.");
  const data = await response.json() as { keys?: Json[] };
  if (!Array.isArray(data.keys)) throw new Error("Invalid token verification key set.");
  keyCache.set(url, { keys: data.keys, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
  return data.keys;
}
async function verifyJwt(token: string, jwksUrl: string, expectedIssuer: string, expectedAudience: string): Promise<Claims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed token.");
  const header = decodeJsonPart(parts[0]);
  const claims = decodeJsonPart(parts[1]) as Claims;
  if (header.alg !== "RS256" || header.typ !== "JWT" || typeof header.kid !== "string") throw new Error("Unsupported token.");
  if (claims.iss !== expectedIssuer) throw new Error("Invalid token issuer.");
  const audience = claims.aud;
  if (!(audience === expectedAudience || (Array.isArray(audience) && audience.includes(expectedAudience)))) throw new Error("Invalid token audience.");
  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== "number" || claims.exp <= now || (typeof claims.iat === "number" && claims.iat > now + 60)) throw new Error("Expired or invalid token.");
  const keys = await getJwks(jwksUrl);
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) throw new Error("Unknown signing key.");
  const publicKey = await crypto.subtle.importKey("jwk", jwk as JsonWebKey, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    decodeB64url(parts[2]).buffer as ArrayBuffer,
    encoder.encode(parts[0] + "." + parts[1]).buffer as ArrayBuffer,
  );
  if (!valid) throw new Error("Invalid token signature.");
  return claims;
}
function pemToBytes(pem: string): Uint8Array {
  const base64 = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  return decodeB64url(base64.replace(/\+/g, "-").replace(/\//g, "_"));
}
async function getGoogleAccessToken(env: Env): Promise<string> {
  if (accessTokenCache && accessTokenCache.expiresAt > Date.now() + 60_000) return accessTokenCache.token;
  const serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON) as {
    client_email: string; private_key: string; token_uri?: string;
  };
  if (!serviceAccount.client_email || !serviceAccount.private_key) throw new Error("Service account secret is incomplete.");
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = b64url(encoder.encode(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: serviceAccount.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })));
  const unsigned = header + "." + claims;
  const privateKey = await crypto.subtle.importKey(
    "pkcs8", pemToBytes(serviceAccount.private_key).buffer as ArrayBuffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, encoder.encode(unsigned));
  const assertion = unsigned + "." + b64url(new Uint8Array(signature));
  const tokenUri = serviceAccount.token_uri || "https://oauth2.googleapis.com/token";
  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const data = await response.json() as { access_token?: string; expires_in?: number };
  if (!response.ok || !data.access_token) throw new Error("Google service authentication failed.");
  accessTokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return data.access_token;
}
function decodeValue(value: Json): unknown {
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("nullValue" in value) return null;
  if ("arrayValue" in value) return ((value.arrayValue as { values?: Json[] }).values || []).map(decodeValue);
  if ("mapValue" in value) return decodeFields((value.mapValue as { fields?: Record<string, Json> }).fields || {});
  return null;
}
function decodeFields(fields: Record<string, Json> = {}): Json {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}
function encodeValue(value: unknown): Json {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === "object") return { mapValue: { fields: encodeFields(value as unknown as Json) } };
  throw new Error("Unsupported Firestore value.");
}
function encodeFields(data: Json): Record<string, Json> {
  const timestampKeys = new Set(["createdAt", "updatedAt"]);
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [
    key,
    timestampKeys.has(key) && typeof value === "string"
      ? { timestampValue: value }
      : encodeValue(value),
  ]));
}
function documentResourceName(projectId: string, path: string): string {
  return `projects/${projectId}/databases/(default)/documents/${path}`;
}
function documentPath(projectId: string, path: string): string {
  return `https://firestore.googleapis.com/v1/${documentResourceName(projectId, path)}`;
}
async function readDoc(env: Env, token: string, path: string): Promise<{ data: Json | null; updateTime?: string }> {
  const response = await fetch(documentPath(env.FIREBASE_PROJECT_ID, path), { headers: { authorization: `Bearer ${token}` } });
  if (response.status === 404) return { data: null };
  if (!response.ok) throw new Error("Firestore read failed.");
  const doc = await response.json() as FirestoreDoc;
  return { data: decodeFields((doc.fields || {}) as Record<string, Json>), updateTime: doc.updateTime };
}
async function commit(env: Env, token: string, writes: Json[]): Promise<void> {
  const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents:commit`;
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ writes }),
  });
  if (!response.ok) {
    const detail = await response.text();
    if (response.status === 409 || response.status === 412) throw new Error("ORDER_CONFLICT");
    throw new Error(`Firestore commit failed (${response.status}): ${detail.slice(0, 300)}`);
  }
}
function updateWrite(projectId: string, path: string, data: Json, precondition: Json): Json {
  return { update: { name: documentResourceName(projectId, path), fields: encodeFields(data) }, currentDocument: precondition };
}
function createWrite(projectId: string, path: string, data: Json): Json {
  return updateWrite(projectId, path, data, { exists: false });
}
function validatePayload(raw: unknown): { restaurantId: string; tableNumber: string; items: { menuItemId: string; quantity: number; notes?: string }[]; customerNotes?: string; idempotencyKey?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Order payload must be a JSON object.");
  const data = raw as Json;
  const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
  const restaurantId = typeof data.restaurantId === "string" ? data.restaurantId.trim() : "";
  const tableNumber = typeof data.tableNumber === "string" ? data.tableNumber.trim() : "";
  if (!idPattern.test(restaurantId)) throw new Error("Invalid restaurantId.");
  if (!/^[a-zA-Z0-9_-]{1,24}$/.test(tableNumber)) throw new Error("Invalid tableNumber.");
  if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 20) throw new Error("Order must contain 1-20 items.");
  let units = 0;
  const items = data.items.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("Invalid order line.");
    const line = entry as Json;
    const menuItemId = typeof line.menuItemId === "string" ? line.menuItemId.trim() : "";
    const quantity = line.quantity;
    if (!idPattern.test(menuItemId) || !Number.isInteger(quantity) || Number(quantity) < 1 || Number(quantity) > 99) throw new Error("Invalid menu item or quantity.");
    units += Number(quantity);
    if (units > 200) throw new Error("Cart quantity exceeds 200.");
    const notes = typeof line.notes === "string" ? line.notes.trim() : "";
    if (notes.length > 200) throw new Error("Item notes are too long.");
    return { menuItemId, quantity: Number(quantity), ...(notes ? { notes } : {}) };
  });
  const customerNotes = typeof data.customerNotes === "string" ? data.customerNotes.trim() : "";
  const idempotencyKey = typeof data.idempotencyKey === "string" ? data.idempotencyKey.trim() : "";
  if (customerNotes.length > 400) throw new Error("Customer notes are too long.");
  if (idempotencyKey && !/^[a-zA-Z0-9_-]{8,128}$/.test(idempotencyKey)) throw new Error("Invalid idempotency key.");
  return { restaurantId, tableNumber, items, ...(customerNotes ? { customerNotes } : {}), ...(idempotencyKey ? { idempotencyKey } : {}) };
}
async function handleOrder(request: Request, env: Env, origin: string): Promise<Response> {
  const authHeader = request.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const appCheckToken = request.headers.get("x-firebase-appcheck") || "";
  if (!idToken || !appCheckToken) return fail(401, "UNAUTHENTICATED", "Firebase Auth and App Check tokens are required.", origin);

  const projectNumber = env.FIREBASE_PROJECT_NUMBER;
  const [authClaims, appClaims] = await Promise.all([
    verifyJwt(idToken, "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`, env.FIREBASE_PROJECT_ID),
    verifyJwt(appCheckToken, "https://firebaseappcheck.googleapis.com/v1/jwks", `https://firebaseappcheck.googleapis.com/${projectNumber}`, `projects/${projectNumber}`),
  ]);
  if (typeof authClaims.sub !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(authClaims.sub)) return fail(401, "UNAUTHENTICATED", "Customer authentication is invalid.", origin);
  if (typeof appClaims.sub !== "string") return fail(401, "UNAUTHENTICATED", "App Check token is invalid.", origin);
  const allowedApps = (env.FIREBASE_APP_ID_ALLOWLIST || "").split(",").map((v) => v.trim()).filter(Boolean);
  if (allowedApps.length && !allowedApps.includes(appClaims.sub)) return fail(403, "PERMISSION_DENIED", "This app is not authorized.", origin);

  let input: ReturnType<typeof validatePayload>;
  try {
    input = validatePayload(await request.json());
  } catch (error) {
    return fail(
      400,
      "INVALID_ARGUMENT",
      error instanceof Error ? error.message : "Invalid order request.",
      origin,
    );
  }
  const uid = authClaims.sub;
  const uidHash = await sha256Hex(`uid:${uid}`);
  const requestHash = await sha256Hex(JSON.stringify({ restaurantId: input.restaurantId, tableNumber: input.tableNumber, items: input.items, customerNotes: input.customerNotes ?? null }));
  const idemId = input.idempotencyKey ? await sha256Hex(`${uid}:${input.restaurantId}:${input.idempotencyKey}`) : null;
  const idemPath = idemId ? `restaurants/${input.restaurantId}/orderIdempotency/${idemId}` : null;
  const token = await getGoogleAccessToken(env);
  const ratePath = `orderRateLimits/${uidHash}`;

  const reads = await Promise.all([
    readDoc(env, token, `restaurants/${input.restaurantId}`),
    readDoc(env, token, ratePath),
    idemPath ? readDoc(env, token, idemPath) : Promise.resolve({ data: null as Json | null, updateTime: undefined as string | undefined }),
    ...[...new Set(input.items.map((item) => item.menuItemId))].map((id) => readDoc(env, token, `restaurants/${input.restaurantId}/menuItems/${id}`)),
  ]);
  const restaurant = reads[0].data;
  const rate = reads[1];
  const idem = reads[2];
  if (idemPath && idem.data) {
    if (idem.data.customerUid !== uid || idem.data.requestHash !== requestHash || typeof idem.data.orderId !== "string") return fail(409, "ALREADY_EXISTS", "This idempotency key belongs to a different request.", origin);
    const existing = await readDoc(env, token, `restaurants/${input.restaurantId}/orders/${idem.data.orderId}`);
    if (existing.data) return jsonResponse(200, { ok: true, data: { orderId: idem.data.orderId, restaurantId: input.restaurantId, subtotalMinor: existing.data.subtotalMinor, taxMinor: existing.data.taxMinor, totalMinor: existing.data.totalMinor, currency: existing.data.currency, status: "pending", pricingVerified: true, deduplicated: true } }, origin);
  }
  if (!restaurant) return fail(404, "NOT_FOUND", "Restaurant not found.", origin);
  if (restaurant.status !== "active" || restaurant.menuPublished !== true) return fail(412, "FAILED_PRECONDITION", "Restaurant is not accepting orders.", origin);
  if (typeof restaurant.currency !== "string" || !/^[A-Z]{3}$/.test(restaurant.currency)) return fail(412, "FAILED_PRECONDITION", "Restaurant currency is invalid.", origin);

  const uniqueIds = [...new Set(input.items.map((item) => item.menuItemId))];
  const menuDocs = reads.slice(3);
  const categoryIds = new Set<string>();
  const menuById = new Map<string, { name: string; priceMinor: number; categoryId: string }>();
  for (let i = 0; i < uniqueIds.length; i++) {
    const data = menuDocs[i].data;
    if (!data) return fail(404, "NOT_FOUND", `Menu item ${uniqueIds[i]} not found.`, origin);
    if (data.restaurantId !== input.restaurantId) return fail(403, "PERMISSION_DENIED", "Menu item tenant mismatch.", origin);
    if (data.isPublished !== true || data.isAvailable !== true || data.categoryVisible !== true) return fail(412, "FAILED_PRECONDITION", "A menu item is not currently orderable.", origin);
    if (typeof data.categoryId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.categoryId)) return fail(412, "FAILED_PRECONDITION", "Menu category reference is invalid.", origin);
    if (typeof data.name !== "string" || !data.name.trim() || !Number.isInteger(data.priceMinor) || Number(data.priceMinor) < 0 || Number(data.priceMinor) > 100000000 || data.currency !== restaurant.currency) return fail(412, "FAILED_PRECONDITION", "Menu item pricing is invalid.", origin);
    categoryIds.add(data.categoryId);
    menuById.set(uniqueIds[i], { name: data.name.trim(), priceMinor: Number(data.priceMinor), categoryId: data.categoryId });
  }
  const categoryList = [...categoryIds];
  const categories = await Promise.all(categoryList.map((id) => readDoc(env, token, `restaurants/${input.restaurantId}/categories/${id}`)));
  for (let i = 0; i < categories.length; i++) {
    const category = categories[i].data;
    if (!category || category.restaurantId !== input.restaurantId || category.isVisible !== true) return fail(412, "FAILED_PRECONDITION", "A menu category is hidden or invalid.", origin);
  }

  const now = Date.now();
  const recent = Array.isArray(rate.data?.recentOrderTimestampsMs) ? (rate.data!.recentOrderTimestampsMs as unknown[]).filter((v): v is number => typeof v === "number" && v > now - 600000).sort((a,b) => a-b) : [];
  if (recent.length >= 5) return fail(429, "RESOURCE_EXHAUSTED", "Order limit reached. Please retry later.", origin);
  const verifiedItems = input.items.map((item) => {
    const menu = menuById.get(item.menuItemId)!;
    return { menuItemId: item.menuItemId, name: menu.name, unitPriceMinor: menu.priceMinor, quantity: item.quantity, ...(item.notes ? { notes: item.notes } : {}) };
  });
  const subtotalMinor = verifiedItems.reduce((sum, item) => sum + item.unitPriceMinor * item.quantity, 0);
  if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor > 100000000) return fail(400, "INVALID_ARGUMENT", "Order total exceeds allowed limits.", origin);
  const orderId = crypto.randomUUID().replace(/-/g, "");
  const orderPath = `restaurants/${input.restaurantId}/orders/${orderId}`;
  const timestamp = new Date().toISOString();
  const order = { id: orderId, restaurantId: input.restaurantId, tableNumber: input.tableNumber, status: "pending", items: verifiedItems, subtotalMinor, taxMinor: 0, totalMinor: subtotalMinor, currency: restaurant.currency, pricingVerified: true, customerUid: uid, ...(input.customerNotes ? { customerNotes: input.customerNotes } : {}), ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}), createdAt: timestamp, updatedAt: timestamp };
  const rateData = { uidHash, windowMs: 600000, maxOrders: 5, recentOrderTimestampsMs: [...recent, now], expiresAtMs: now + 600000, updatedAt: timestamp };
  const writes: Json[] = [
    { verify: documentResourceName(env.FIREBASE_PROJECT_ID, `restaurants/${input.restaurantId}`), currentDocument: { updateTime: reads[0].updateTime } },
    ...menuDocs.map((entry, index) => ({
      verify: documentResourceName(env.FIREBASE_PROJECT_ID, `restaurants/${input.restaurantId}/menuItems/${uniqueIds[index]}`),
      currentDocument: { updateTime: entry.updateTime },
    })),
    ...categories.map((entry, index) => ({
      verify: documentResourceName(env.FIREBASE_PROJECT_ID, `restaurants/${input.restaurantId}/categories/${categoryList[index]}`),
      currentDocument: { updateTime: entry.updateTime },
    })),
    createWrite(env.FIREBASE_PROJECT_ID, orderPath, order),
  ];
  if (rate.data) writes.push(updateWrite(env.FIREBASE_PROJECT_ID, ratePath, rateData, rate.updateTime ? { updateTime: rate.updateTime } : { exists: true }));
  else writes.push(createWrite(env.FIREBASE_PROJECT_ID, ratePath, rateData));
  if (idemPath) {
    const idemData = { orderId, restaurantId: input.restaurantId, customerUid: uid, requestHash, createdAt: timestamp };
    if (idem.data) writes.push(updateWrite(env.FIREBASE_PROJECT_ID, idemPath, idemData, idem.updateTime ? { updateTime: idem.updateTime } : { exists: true }));
    else writes.push(createWrite(env.FIREBASE_PROJECT_ID, idemPath, idemData));
  }
  try {
    await commit(env, token, writes);
  } catch (error) {
    if (error instanceof Error && error.message === "ORDER_CONFLICT") return fail(409, "ABORTED", "Order changed during submission. Please retry.", origin);
    throw error;
  }
  return jsonResponse(200, { ok: true, data: { orderId, restaurantId: input.restaurantId, subtotalMinor, taxMinor: 0, totalMinor: subtotalMinor, currency: restaurant.currency, status: "pending", pricingVerified: true, deduplicated: false } }, origin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin") || "";
    const allowedOrigin = env.ALLOWED_ORIGIN || "null";
    const appIds = (env.FIREBASE_APP_ID_ALLOWLIST || "").split(",").map((value) => value.trim()).filter(Boolean);
    const configurationReady =
      /^\d+$/.test(env.FIREBASE_PROJECT_NUMBER || "") &&
      Boolean(env.FIREBASE_PROJECT_ID) &&
      Boolean(env.FIREBASE_SERVICE_ACCOUNT_JSON) &&
      Boolean(env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN.startsWith("https://")) &&
      appIds.length > 0;
    if (!configurationReady) return fail(503, "SERVICE_NOT_CONFIGURED", "Order service is not fully configured.", allowedOrigin);
    if (origin !== env.ALLOWED_ORIGIN) return fail(403, "ORIGIN_DENIED", "Origin is not allowed.", allowedOrigin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": allowedOrigin,
      "access-control-allow-headers": "authorization, content-type, x-firebase-appcheck",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-max-age": "86400",
      "vary": "Origin",
    }});
    if (request.method !== "POST") return fail(405, "METHOD_NOT_ALLOWED", "Use POST.", allowedOrigin);
    if (new URL(request.url).pathname !== "/orders") return fail(404, "NOT_FOUND", "Endpoint not found.", allowedOrigin);
    try {
      return await handleOrder(request, env, allowedOrigin);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unexpected backend error.";
      const status = message.includes("token") || message.includes("signature") || message.includes("issuer") || message.includes("audience") ? 401 : 500;
      return fail(status, status === 401 ? "UNAUTHENTICATED" : "INTERNAL", status === 401 ? "Authentication verification failed." : "Unable to verify and place order.", allowedOrigin);
    }
  },
};
