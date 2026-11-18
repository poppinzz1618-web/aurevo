# AUREVO — Restaurant Technology Simplified.

**AUREVO** is a multi-tenant international SaaS platform for independent restaurants, unifying public QR digital menus, isolated restaurant owner dashboards, and centralized platform governance on React, TypeScript, and Firebase.

---

## Milestone 1 Scope (Foundation)

This repository currently implements **Milestone 1**:

- Clean **React 19 + TypeScript + Vite + Tailwind CSS v4** frontend architecture
- **AUREVO Design System** anchored in Deep Navy (`#071D35`), Teal (`#00A58C`), and White (`#FFFFFF`) with WCAG AA accessible contrast pairs (`#007E6B` for small teal text)
- Reusable, centrally replaceable **`AurevoLogo`** brand identity component preserving the official approved logo proportions and tagline
- Responsive international SaaS **Landing Page**
- Client-side navigation and SPA routing (`react-router-dom`) compatible with Firebase Hosting
- Separate entry points for all three core interfaces:
  - **Customer Digital Menu**: `/menu` and `/menu/:restaurantSlug`
  - **Restaurant Owner Portal**: `/owner/login` (with `/owner` redirect)
  - **AUREVO Super Admin**: `/admin/login` (with `/admin` redirect)
- Prepared **Firebase Integration Architecture** (`src/lib/firebase/*`, `firestore.rules`, `firestore.indexes.json`, `firebase.json`)
- Environment variable template (`.env.example`) with zero exposed keys or fake authentication bypasses

---

## Brand Identity & Logo Replacement

The authoritative brand configuration lives in [`src/config/brand.ts`](./src/config/brand.ts) and is consumed universally by [`src/components/brand/AurevoLogo.tsx`](./src/components/brand/AurevoLogo.tsx).

- **Brand Name**: AUREVO
- **Tagline**: Restaurant Technology Simplified.
- **Colors**: Deep Navy `#071D35` · Teal `#00A58C` · White `#FFFFFF`

To integrate final transparent PNG or SVG vector files later, update the paths in `AUREVO_BRAND.assets` inside `src/config/brand.ts`:

```ts
assets: {
  primaryLogoUrl: '/assets/brand/aurevo-logo-full.svg',
  horizontalLogoUrl: '/assets/brand/aurevo-logo-horizontal.svg',
  markOnlyUrl: '/assets/brand/aurevo-mark.svg',
  wordmarkOnlyUrl: '/assets/brand/aurevo-wordmark.svg',
  inverseLogoUrl: '/assets/brand/aurevo-logo-inverse.svg',
}
```

No component rewrites are required when swapping logo assets.

---

## Multi-Tenant Firestore Architecture

Every independent restaurant operates inside an isolated Firestore subtree:

| Firestore Path | Access Boundary |
| --- | --- |
| `restaurantSlugs/{slug}` | Public `get` for URL resolution; Super Admin write |
| `restaurants/{restaurantId}` | Public `get` when active & published; Owner editable profile fields |
| `restaurants/{restaurantId}/categories/*` | Public read when published; bound Owner CRUD |
| `restaurants/{restaurantId}/menuItems/*` | Public read when published; bound Owner CRUD |
| `restaurants/{restaurantId}/tables/*` | Public `get` when published; bound Owner CRUD |
| `restaurants/{restaurantId}/orders/*` | Server-verified `createVerifiedOrder` creation only; bound Owner read & status transitions |
| `restaurants/{restaurantId}/orderIdempotency/*` | Server-exclusive atomic idempotency locks (`allow read, write: if false`) |
| `restaurants/{restaurantId}/subscription/current` | Bound Owner read; Super Admin write |
| `users/{uid}` | Owner self-read (`uid == request.auth.uid`); Super Admin manage |
| `supportTickets/{ticketId}` | Tenant-scoped read/create; Super Admin manage |
| `platformSettings/{docId}` | Super Admin exclusive |
| `orderRateLimits/{uidHash}` | Server-exclusive rolling-window rate-limit records (`allow read, write: if false`) |

Role-based access control relies on server-minted Firebase Authentication custom claims (`role: 'restaurant_owner'` + `restaurantId`, or `role: 'super_admin'`).

---

## Local Development

```bash
# 1. Install dependencies (root + Cloud Functions)
npm install
npm --prefix functions install

# 2. Copy the environment variable template
cp .env.example .env.local

# 3. Start the Vite dev server (http://localhost:3000)
npm run dev
```

### Verification Commands

```bash
# TypeScript type-check (web + Cloud Functions)
npm run lint
npm --prefix functions run lint

# Build web bundle & Cloud Functions
npm run build
npm --prefix functions run build

# Lint Firestore Security Rules
npm run lint:rules

# Run Cloud Functions & App Check unit tests
npm run test:functions

# Run Firestore Rules & Cloud Functions Emulator integration tests (requires Java 21+)
npm run test:rules
npm run test:functions:emulator
```

---

## Firebase Setup & App Check Configuration

1. Create or open your Firebase project (`aurevo-50fac`) in the [Firebase Console](https://console.firebase.google.com/).
2. Enable **Authentication** (Email/Password sign-in method, plus Anonymous or customer sign-in for dining checkout).
3. Create a **Cloud Firestore** database in production mode (`asia-south1`).
4. Register a **Web App** in Firebase Project Settings and copy its public client config into `.env.local` using `.env.example` as a guide.
5. **Configure Firebase App Check (reCAPTCHA Enterprise / Fraud Defense)**:
   1. In Google Cloud / reCAPTCHA Enterprise, create a score-based **reCAPTCHA Enterprise** site key for your AUREVO domains (e.g., `localhost` for local testing and your production Hosting/custom domain).
   2. Open **Firebase Console → App Check → Apps**, select your registered Web App, choose **reCAPTCHA Enterprise**, and link your Enterprise key configuration in Firebase Console (never place any secret/API credential in frontend code or `.env*`).
   3. Copy the **public reCAPTCHA Enterprise Site Key** into `VITE_FIREBASE_APPCHECK_SITE_KEY` in `.env.local` (and in your deployment environment variables).
   4. For local non-emulator development against a live project, generate a **Debug Token** in **Firebase Console → App Check → Apps → Manage debug tokens** and set it locally in `.env.local` only when `VITE_FIREBASE_USE_EMULATORS="true"`.
   5. Keep **Cloud Functions** App Check enforcement enabled (`enforceAppCheck: true` is configured on `createVerifiedOrder`).
6. **Deployment & Billing Requirements (when ready to deploy)**:
   - Cloud Functions v2 (`createVerifiedOrder` in `asia-south1`) requires upgrading the Firebase project to the **Blaze (pay-as-you-go)** plan in Firebase Console before running `firebase deploy --only functions`.
   - Deploy security rules, indexes, functions, and hosting explicitly when ready:
     ```bash
     firebase deploy --only firestore:rules,firestore:indexes
     firebase deploy --only functions
     npm run build && firebase deploy --only hosting
     ```
7. Provision `restaurant_owner` (with `restaurantId`) and `super_admin` custom claims using a trusted server-side Firebase Admin SDK script—never via client code.

---

## Application Routes

- `/` — AUREVO Platform Landing Page
- `/menu` — Customer Digital Menu Entry & URL Resolver
- `/menu/:restaurantSlug` — Public Restaurant Menu Route (`?table=...` supported)
- `/owner/login` — Restaurant Owner Portal Entry
- `/admin/login` — AUREVO Super Admin Entry
- `/design-system` — Official Brand System, Color Tokens & UI Primitives
- `/architecture` — Live Firebase Config Status & Tenant Path Inspector

---

## Roadmap

- **Milestone 1 (Complete)**: Project foundation, design system, replaceable brand component, responsive landing page, navigation/routing, separated entry portals, Firebase integration architecture, `.env.example`, and documentation.
- **Milestone 2**: Live Firebase project wiring, Customer Digital Menu rendering from Cloud Firestore, shopping cart state, table QR context, and validated order placement.
- **Milestone 3**: Authenticated Restaurant Owner Dashboard (profile, categories, menu items, image uploads, availability toggles, live order fulfillment, QR code generator, and sales reports).
- **Milestone 4**: AUREVO Super Admin Console (tenant approvals, subscription tiers, revenue analytics, support tickets, and platform settings) plus automated Firestore security rule tests.
