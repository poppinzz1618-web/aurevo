# AUREVO Smart POS Sync Package for PR #6 (`feature/spark-safe-order-backend`)

Packaged from the 10 verified Smart POS & CI files currently intact in the workspace.
Contains NO `.env.local`, `node_modules`, `dist`, private keys, or credentials.

## Apply to GitHub Checkout (`poppinzz1618-web/aurevo`)
```bash
git fetch origin
git checkout feature/spark-safe-order-backend
unzip -o aurevo-pr6-smart-pos-sync.zip -x PR6_SYNC_README.md
sha256sum -c <(cat <<'EOF'
f2e2892ab248610f517218e34dace61d2da7d93df626bbb7872cb4b7476e6eae  workers/order-api/src/index.ts
9509cdc084abf522a003ebe3e60fd698d2c630a57836c829a8e00f5b5e24a8f3  workers/order-api/wrangler.toml
7d3919687fdaedbf169c70512f64d8e7680f9fd70cda23743d87241097da19a1  workers/order-api/tsconfig.json
165751cb5cc49ffbd1e5b0f0cf028a3c9a81d4c3080c4344bbd9d096fa7b85f0  workers/order-api/README.md
f2e2892ab248610f517218e34dace61d2da7d93df626bbb7872cb4b7476e6eae  cloudflare-worker/pos-worker.ts
c49e0dac222e84d8d302a597b734df34a04f224ed72b6e531e8a422d56ea7706  cloudflare-worker/wrangler.toml
63c8fdde6b9569e712c4d483c92a8185487136970872e7e03e233385036cc743  cloudflare-worker/README.md
f5aaadfe451ddece8dc740fba375ba7d4dfa18d9015f55369da84f8d536aee60  .github/workflows/firebase-hosting-deploy.yml
9844c91bda5e92a02d0cb9460a2e9ae763298fa7951b20676bc60ecd7ed6a409  .github/workflows/firestore-rules-tests.yml
14c9d42c0749aa92f7c687102e1694970fee6245a7648acfd904015e565b0749  tests/posWorker.unit.test.ts
EOF
)
npm ci
npm run lint
npx tsc --noEmit -p workers/order-api/tsconfig.json
npm run test:functions
npm run lint:rules
npm run build
git add workers/order-api cloudflare-worker .github/workflows/firebase-hosting-deploy.yml .github/workflows/firestore-rules-tests.yml tests/posWorker.unit.test.ts
git commit -m "feat(pos): synchronize Smart POS Cloudflare Worker, wrangler config, README, and CI checks"
git push origin feature/spark-safe-order-backend
```

## SHA-256 Checksums
- `f2e2892ab248610f517218e34dace61d2da7d93df626bbb7872cb4b7476e6eae`  `workers/order-api/src/index.ts` (88524 bytes)
- `9509cdc084abf522a003ebe3e60fd698d2c630a57836c829a8e00f5b5e24a8f3`  `workers/order-api/wrangler.toml` (1079 bytes)
- `7d3919687fdaedbf169c70512f64d8e7680f9fd70cda23743d87241097da19a1`  `workers/order-api/tsconfig.json` (285 bytes)
- `165751cb5cc49ffbd1e5b0f0cf028a3c9a81d4c3080c4344bbd9d096fa7b85f0`  `workers/order-api/README.md` (5847 bytes)
- `f2e2892ab248610f517218e34dace61d2da7d93df626bbb7872cb4b7476e6eae`  `cloudflare-worker/pos-worker.ts` (88524 bytes)
- `c49e0dac222e84d8d302a597b734df34a04f224ed72b6e531e8a422d56ea7706`  `cloudflare-worker/wrangler.toml` (1062 bytes)
- `63c8fdde6b9569e712c4d483c92a8185487136970872e7e03e233385036cc743`  `cloudflare-worker/README.md` (3368 bytes)
- `f5aaadfe451ddece8dc740fba375ba7d4dfa18d9015f55369da84f8d536aee60`  `.github/workflows/firebase-hosting-deploy.yml` (3635 bytes)
- `9844c91bda5e92a02d0cb9460a2e9ae763298fa7951b20676bc60ecd7ed6a409`  `.github/workflows/firestore-rules-tests.yml` (1646 bytes)
- `14c9d42c0749aa92f7c687102e1694970fee6245a7648acfd904015e565b0749`  `tests/posWorker.unit.test.ts` (33548 bytes)


CI validation trigger: complete archive synchronization was committed to the feature branch by GitHub Actions; checks are re-run on the resulting branch head.
