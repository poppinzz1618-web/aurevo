# AUREVO Spark-compatible Order API (prototype)

This Worker is a separate order-submission backend. It does not replace Firebase Auth, Firestore, Hosting, restaurant dashboards, QR routes, or tenant data.

## Security model

- Verifies Firebase Authentication ID tokens against Google's Secure Token JWKS.
- Verifies Firebase App Check tokens against Firebase App Check JWKS.
- Uses a Cloudflare secret containing a Firebase service-account JSON to access Firestore REST API. Never commit that JSON or paste it into chat.
- Re-reads restaurant, menu item, and category records from Firestore; client prices and totals are ignored.
- Uses Firestore commit preconditions for order creation, idempotency, rate-limit state, and catalog version checks.
- Direct client order writes remain denied by Firestore Security Rules.

## Free-plan constraints

Cloudflare Workers Free currently documents 100,000 requests/day and 10 ms CPU per request. JWT verification, signing a Google service-account assertion, and multiple Firestore REST operations must be load-tested against the 10 ms CPU ceiling before production. Network wait is not CPU time, but cryptographic work and JSON processing are. A 10 ms limit may be too tight; do not assume free-tier production suitability until measured.

## Setup still required

1. Obtain the Firebase numeric project number from Firebase Project Settings.
2. Create a Cloudflare account and Worker named `aurevo-order-api`.
3. Add `FIREBASE_SERVICE_ACCOUNT_JSON` as a Cloudflare Worker secret using a service account with only the minimum Firestore access required. Do not place credentials in Git.
4. Replace the placeholder project number in `wrangler.toml`, set the Firebase Web App ID allowlist, and set the production origin.
5. Configure the Worker, test with emulator/staging data, and measure CPU time.
6. Only after tests pass, set `VITE_AUREVO_ORDER_API_URL` for the frontend and deploy the frontend.

## Important

This is an implementation prototype and is not production-ready until the integration tests, concurrency tests, security review, and Cloudflare CPU measurements pass. Do not deploy this Worker or switch customer traffic yet.
