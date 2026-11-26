# AUREVO Order & Smart POS Cloudflare Worker (`workers/order-api`)

Production Cloudflare Worker entry point (`src/index.ts`) and Wrangler configuration (`wrangler.toml`) targeting the existing AUREVO Worker at:

- **Worker Name**: `aurevo-order-api`
- **Production URL**: `https://aurevo-order-api.poppinzz1618.workers.dev`
- **Firebase Project**: `aurevo-50fac` (Project Number `752609462120`)
- **Authoritative Source**: Kept synchronized byte-for-byte with `cloudflare-worker/pos-worker.ts`

---

## Implemented Routes

All `POST` routes enforce strict exact-match CSV `Origin` validation (`403 ORIGIN_DENIED` on missing/unauthorized/substring origins), Firebase App Check verification against project number `752609462120` and `ALLOWED_APP_IDS`, and Firebase ID token (`RS256`) verification.

### Customer QR Dining & Order Intake
- `GET /table-context?restaurantId=...&tableNumber=...`
  Verifies restaurant status/publication, active table ownership (`restaurantId` & `active === true`), and active non-closed/non-voided `tableSessions` occupancy (`available`, `occupied`, `bill_requested`, `payment_pending`). Ignores stale `tableActiveLocks` pointing to closed or voided sessions.
- `POST /orders`
  Server-verified order intake:
  - Enforces App Check + Firebase Auth UID (anonymous or authenticated)
  - Verifies table registration, tenant ownership, and active session status (`open` or `bill_requested`)
  - Validates integer cart quantities (`1..99`, max `200` total units), live menu item availability, live parent category `isVisible === true`, and currency match against `restaurants/{restaurantId}.currency`
  - Computes pricing strictly server-side (ignoring client price/total fields)
  - Opens a new `tableSessions` document + `tableActiveLocks` entry when no active session exists, or increments `roundNumber` on subsequent order rounds
  - Enforces rolling per-UID rate limits and canonical `requestHash` idempotency (`409 already-exists` on payload mismatch)

### Smart POS Staff Routes (`/pos/*`)
Every `/pos/*` route requires an authorized `restaurant_owner` (`auth.restaurantId === restaurantId` and `ownerUid === auth.uid`) or `super_admin` custom claim, and records tenant-scoped `restaurants/{restaurantId}/posAuditLogs`.

- `POST /pos/sessions/open`
  Opens a staff-initiated walk-in session for an active table (or returns the existing live non-closed/non-voided session) and writes a `session_opened` audit entry.
- `POST /pos/sessions/request-bill`
  Transitions an open session and its table occupancy status to `bill_requested` and logs `bill_requested`.
- `POST /pos/sessions/reopen`
  Reopens a session (`status: 'open'`) when no payments have been recorded (`paidMinor === 0`), atomically voids any unpaid bill (`bill_voided`), resets `activeBillId: null`, and logs `session_reopened`.
- `POST /pos/bills/generate`
  Generates an immutable sequential consolidated bill (`INV-YYYY-NNNNNN`) inside a Firestore REST transaction:
  - Validates every included order's `restaurantId === restaurantId` (`403`) and `pricingVerified === true` (`412`)
  - Inspects `activeBillId`: blocks overwriting paid, partially paid, settled, or active finalized bills (`412`), and cleanly voids eligible unpaid `draft` bills (`bill_voided`)
  - Enforces `requestHash` idempotency via `posIdempotency` (`409` on payload mismatch)
  - Computes flat/percent discounts, service charge, GST/tax breakdown, and rounding strictly server-side, then logs `bill_generated`.
- `POST /pos/bills/printed`
  Atomically increments server-verified `printCount` and `lastPrintedAt`, closes the printed bill's table session, deletes its active table lock, and marks the table `available`. Payment is handled by restaurant staff outside AUREVO; printing does not wait for or record payment. Reprints of an already closed session do not affect a newer session on the same table.
- `POST /pos/payments/record`
  Records `cash`, `upi`, or `card` payments against an active non-voided, non-superseded bill:
  - Rejects forbidden raw card fields (`cardNumber`, `cvv`, `pan`, `pin`, etc.)
  - Validates positive safe integer `amountMinor <= 100_000_000` (and optional `tenderedMinor >= amountMinor`)
  - Enforces `requestHash` idempotency (`409` on payload mismatch), updates `paidMinor` / `balanceDueMinor` / `paymentStatus`, and logs `payment_recorded`.
- `POST /pos/sessions/close`
  Retained as a staff utility for closing a session after its final bill has been printed. Normal checkout closes the session automatically through `/pos/bills/printed`; no payment status or payment confirmation is required in AUREVO.

---

## Wrangler Variables & Encrypted Secret

Configured as non-secret `[vars]` in `workers/order-api/wrangler.toml`:
- `FIREBASE_PROJECT_ID = "aurevo-50fac"`
- `FIREBASE_PROJECT_NUMBER = "752609462120"`
- `ALLOWED_APP_IDS = "1:752609462120:web:5f64a525fb1c3cb85ff8dd"`
- `ALLOWED_ORIGINS = "https://aurevo-50fac.web.app,https://aurevo-50fac.firebaseapp.com"`

Configured strictly as an encrypted Wrangler secret (never commit to git or place in `wrangler.toml`):
- `FIREBASE_SERVICE_ACCOUNT_JSON` — Firebase Service Account JSON for `aurevo-50fac` with Cloud Datastore / Firestore access.

---

## Local Verification & Deployment Commands

1. Type-check the Worker strictly without emitting artifacts:
   ```bash
   npx tsc --noEmit -p workers/order-api/tsconfig.json
   ```
2. Run all unit tests covering all Smart POS & verified order Worker routes:
   ```bash
   npm run test:functions
   ```
3. Verify Cloudflare account ownership of `aurevo-order-api` before any deployment:
   ```bash
   npx wrangler whoami
   ```
4. Ensure the encrypted service account secret is configured on `aurevo-order-api`:
   ```bash
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON --config workers/order-api/wrangler.toml
   ```
5. Deploy updates directly to the existing `aurevo-order-api` Worker (without creating a duplicate Worker):
   ```bash
   npx wrangler deploy --config workers/order-api/wrangler.toml
   ```
