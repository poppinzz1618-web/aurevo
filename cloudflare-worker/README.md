# AUREVO Smart POS Cloudflare Worker

This folder contains `pos-worker.ts` and `wrangler.toml`, targeting the existing production Cloudflare Worker at `https://aurevo-order-api.poppinzz1618.workers.dev` (script name: `aurevo-order-api`).

## Implemented Routes

- `GET /table-context?restaurantId=...&tableNumber=...` — Validates table existence, `active === true`, and non-closed/non-voided active session occupancy before accepting QR orders.
- `POST /orders` — Verifies strict Origin, Firebase App Check (project number `752609462120`), Firebase Auth UID, active table ownership, live menu/category visibility, currency match, cart quantity bounds (`1..99`, max `200` total units), rolling rate limits, and `requestHash`-checked idempotency (`409` on payload mismatch).
- `POST /pos/sessions/open` — Staff-initiated walk-in table session creation with audit logging.
- `POST /pos/sessions/request-bill` — Marks active session/table as `bill_requested` with audit logging.
- `POST /pos/sessions/reopen` — Reopens an unpaid session (`paidMinor === 0`) and voids any unpaid bill cleanly with audit logging.
- `POST /pos/bills/generate` — Generates an immutable sequential consolidated bill (`INV-YYYY-NNNNNN`) inside a Firestore transaction, validates every order's `restaurantId`, protects paid/partially-paid/active finalized bills, voids eligible unpaid draft bills, enforces idempotency `requestHash`, and logs `posAuditLogs`.
- `POST /pos/bills/printed` — Tracks server-verified `printCount` for receipt `REPRINT` headers and logs `bill_printed` audit entries.
- `POST /pos/payments/record` — Records `cash`, `upi`, or `card` payments, rejects voided/settled/overpaid/superseded bills, enforces positive safe integer `amountMinor <= 100_000_000`, preserves idempotency, and logs `payment_recorded` audit entries.
- `POST /pos/sessions/close` — Payment-gated table closure; enforces `paymentStatus === 'paid' && balanceDueMinor === 0` before releasing `tableActiveLocks/{tableId}`, resetting the table to `available`, and writing `session_closed` / `session_voided` audit logs.

## Required Wrangler Bindings & Secret Names

Non-secret `[vars]` in `cloudflare-worker/wrangler.toml`:
- `FIREBASE_PROJECT_ID` (`aurevo-50fac`)
- `FIREBASE_PROJECT_NUMBER` (`752609462120` — verified from `.env.local` `VITE_FIREBASE_MESSAGING_SENDER_ID` and `VITE_FIREBASE_APP_ID`)
- `ALLOWED_APP_IDS` (`1:752609462120:web:5f64a525fb1c3cb85ff8dd`)
- `ALLOWED_ORIGINS` (`https://aurevo-50fac.web.app,https://aurevo-50fac.firebaseapp.com`)

Encrypted Wrangler Secret (configured out-of-band, never committed):
- `FIREBASE_SERVICE_ACCOUNT_JSON` — Service Account JSON for `aurevo-50fac` with Cloud Datastore/Firestore access.

## Deployment Commands (Manual Verification Required)

1. Confirm Wrangler is logged into the `poppinzz1618` Cloudflare account owning `aurevo-order-api.poppinzz1618.workers.dev`:
   `npx wrangler whoami`
2. Ensure the encrypted service-account secret is present (set once if missing):
   `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON --config cloudflare-worker/wrangler.toml`
3. Deploy without creating a duplicate Worker:
   `npx wrangler deploy --config cloudflare-worker/wrangler.toml`
4. Deploy updated Firebase security rules and indexes:
   `firebase deploy --only firestore:rules,firestore:indexes --project aurevo-50fac`
