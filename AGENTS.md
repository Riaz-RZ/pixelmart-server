# AGENTS.md — PixelMart Server

Guidance for AI agents (and humans) working on this repository.

**What this is:** the Express.js backend for *PixelMart — Digital Product Marketplace*
(Assignment-10, CAT_0006). Multi-vendor digital goods: sellers list products (cover images
hosted on ImgBB), buyers purchase through Stripe. File storage and downloads are **v2**
(plan §7.6) — this version has no file uploads or download endpoints.

**Source of truth (approved — do not change without explicit user approval):**

| Doc | Governs |
|---|---|
| [`docs/IMPLEMENTATION_PLAN.md`](./docs/IMPLEMENTATION_PLAN.md) | Architecture, middleware, phases, risks, Vercel runbook |
| [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md) | The six collections, fields, indexes, aggregations |
| [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md) | Every endpoint: method, body, query, response, access |
| [`docs/openapi.yaml`](./docs/openapi.yaml) | Machine-readable mirror of the API contract (OpenAPI 3.0.3) |

**Status:** Phases 0–6, 8–11 of the plan (§13) are implemented and committed:
bootstrap, auth, seller applications, products with admin moderation, query/Explore,
Stripe checkout/webhooks, reviews, dashboards/admin management, optional wishlist,
comparison, coupons, and **AI recommendations (Phase 10 — `POST /api/ai/recommendations`,
Gemini via env-only key, 502 fallback payload)**. Phase 7 (file storage & downloads) is
**v2 — deferred**. Only Phase 12 (deployment, production smoke testing, README, and
submission polish) remains.

Current implementation gaps are:
- No README/live deployment section is present in this repository.
- Production deployment, live CORS/webhook/purchase smoke tests, and final acceptance
  checklist runs are not complete.
- The local database has **8 collections — an approved deviation** (§2):
  Better Auth's own `jwks` + `verification` alongside the six application collections.
  Verified locally: `listCollections()` returns exactly the approved eight.
- Optional seller verification/update-notification features are not required once the
  minimum Phase 11 choices are complete; wishlist, comparison, and coupons satisfy
  the ≥2 optional-feature rule. Contract-listed but intentionally unimplemented
  optional endpoints: `GET/PUT/DELETE /api/users/me/cart` (cart is client-held,
  contract §6.5) and `PATCH /api/seller/products/:id/versions` (contract §6 — not
  chosen). The 7 `/api/auth/*` operations in `openapi.yaml` are served by the
  Next.js auth server, not this API (openapi header note).

When implementing, follow the phase order in the plan (§13), keep the contract as
written, and do not add any collection beyond the approved eight (§2) or deferred
file-storage behavior.

---

## 1. Non-negotiable security rules

These are hard rules. A change that violates them is a bug, even if tests pass.

1. **Never trust the client.** Not for identity, roles, prices, ownership, or payment status:
   - **Roles** — only the server writes `user.role`. Registration forces `buyer`
     (Better Auth hook). `role`/`status`/`email` are silently dropped from profile updates.
     The seller role is written only by admin application approval; admin only by the
     admin role endpoint (or the one-time `promote-admin` script).
   - **Prices** — checkout recomputes every amount from the `products` collection.
     Client-supplied prices/totals are ignored. Stripe's `amount_total` is verified against
     the server-computed `order.total` before anything is marked paid.
   - **Ownership** — `req.user` comes only from the verified JWT + a fresh DB read.
     Ownership checks (`sellerId`, `buyerId`) compare against that, never against ids in
     the body/query.
   - **Payment status** — **only** the Stripe webhook (or server-side Stripe verification)
     may set `payment.status = "paid"`. There is deliberately **no** "mark paid" endpoint,
     not even for admins.
2. **JWT verification** (`middleware/verifyToken.js`): offline verification against Better
   Auth's JWKS (`jose.createRemoteJWKSet`, EdDSA; HS256 shared-secret fallback), then a
   **fresh DB load of the user on every request** — blocked account → 403
   `ACCOUNT_BLOCKED` immediately; DB role wins over the token claim.
3. **Never expose private file URLs or secrets:**
   - This version handles **no files**: cover images are uploaded by the browser to ImgBB
     and only the `https` URL is stored — the server never proxies uploads.
   - v2 (`products.file`): the key never appears in any response; the bucket stays
     **private**; downloads mint presigned GET URLs with **≤ 5 minutes TTL** and require a
     paid-order entitlement check first.
   - No secrets in responses, logs, or git: `DB_URI`, `STRIPE_*`, `AI_API_KEY`,
     `STORAGE_*_KEY`, `BETTER_AUTH_SECRET` stay in env only (`.env` is gitignored).
   - No card data, no raw Stripe payloads, no session/JWT material in any response.
4. **Never allow privilege escalation.** Role gates (`requireRole`) run before controllers;
   ownership checks run inside services. Public reads force `status: "approved"`; a
   non-approved id requested publicly → 404 (no status leak).
5. **Blocked means blocked.** Because status is re-read per request, a blocked user loses
   every authenticated action on their very next call.

---

## 2. Collection limit (assignment mandate + approved exception)

Exactly these six **application** collections, no seventh — ever:

```
user, session, account, products, orders, reviews
```

**Approved deviation (user decision, Dec 2026):** the database may contain **two
additional Better Auth-owned collections — 8 total**:

```
user, session, account, products, orders, reviews, jwks, verification
```

- `jwks` — signing keys for the client's plain `jwt()` plugin (public keys served
  by `GET /api/auth/jwks`, verified by `middleware/verifyToken.js`).
- `verification` — OAuth state only. **Email verification and password reset stay
  disabled** (the assignment still forbids them; plan §7.1 / B4).
- This is the trade-off for the simplest auth config: the earlier attempts to hold
  both collections out of the DB (static signing keyring, in-memory
  `secondaryStorage`) broke login (sessions must persist to MongoDB) and are
  **not to be reintroduced**.
- Any collection **beyond these eight** still fails boot hard.
- `config/db.js` logs `listCollections()` at boot as a guard, and `getCollection()`
  still refuses `jwks`/`verification` — application code can never touch them.

**Still embedded (never collections):** seller application (`user.sellerApplication`),
wishlist (`user.wishlist`), coupons (`user.platform.coupons`), payment records
(`orders.payment`), product versions (`products.versions[]`).

- **Categories are a constant list** in `src/config/constants.js` — not a collection.
- **No email verification / password reset** — forbidden by the assignment and must
  stay disabled in Better Auth (this is why `verification` holds OAuth state only).

---

## 3. Architecture rules

**Stack:** Express **5**, JavaScript **ES modules** (`"type": "module"`, `.js` extensions
in relative imports), native `mongodb` driver (no Mongoose), Node ≥ 18.

**Layer pattern — strict flow:**

```
routes → controllers → services → config / middleware / utils
```

1. `routes/` — method, path, middleware chain, controller reference. **No business logic.**
2. `controllers/` — parse + validate input, call **one** service function, return
   `ApiResponse`. **Never touch the DB.**
3. `services/` — all MongoDB queries/aggregations, Stripe/storage/AI calls, ownership
   checks and invariants live here.
4. `middleware/` — generic only (auth, role, rate limit, 404, error). Resource-specific
   ownership checks belong in services (they load the document anyway).
5. `utils/` — `ApiError`, `ApiResponse`, `asyncHandler`, `pagination`, `queryBuilder`,
   `validate`, `sanitize`, `logger`.

**Keep it beginner-friendly and modular — do not over-engineer:**

- One small file per concern; plain functions over classes (except `ApiError`).
- Hand-rolled validation helpers in `utils/validate.js` — **no** schema framework (Joi,
  Zod, express-validator) unless the user asks for one.
- No Mongoose, no ORM, no TypeScript conversion, no DI containers, no repository layer.
- No extra npm dependencies beyond the plan's list (§12.2): `express`, `cors`, `dotenv`,
  `mongodb`, `stripe`, `jose`, `express-rate-limit`.
- Reuse the cohort patterns found in sibling projects (`mentorlagbe-server`,
  `booknook-server`) when unsure.

**Express 5 specifics:**

- No bare `*` wildcards in paths (`path-to-regexp` v8) — use `app.use(notFound)` fall-through.
- `req.query` is a read-only getter — copy before mutating.
- Mount the Stripe webhook route with `express.raw({ type: 'application/json' })`
  **before** `express.json()` (signature needs exact bytes).
- `express.json({ limit: '1mb' })` — file uploads never pass through it.
- Wrap risky logic in `asyncHandler` for consistent logging (rejected promises are
  forwarded automatically, but keep it explicit).

---

## 4. Naming conventions

| Thing | Convention | Example |
|---|---|---|
| Files | `camelCase.js` | `verifyToken.js`, `orderService.js` |
| Layers | suffix by role | `productService.js`, `errorHandler.js` |
| Routes | `kebab-case` paths under `/api` | `/api/seller-applications`, `/api/products/by-ids` |
| Route params | `:id` in Express, `{id}` in the contract/OpenAPI | `/api/orders/:id` |
| Controllers | verb-based exports | `getProduct`, `createOrder` |
| Services | `domainAction` functions | `buildProductQuery`, `verifyOwnership` |
| Middleware | verb phrases | `verifyToken`, `requireRole`, `ensureDatabase` |
| Role helpers | assignment names | `verifyAdmin`, `verifySeller`, `verifyBuyer` |
| Error codes | `SCREAMING_SNAKE` from the contract §4.3 | `VALIDATION_ERROR`, `ACCOUNT_BLOCKED` |
| Constants | `SCREAMING_SNAKE` in `config/constants.js` | `CATEGORIES`, `PLATFORM_COMMISSION_RATE` (`FILE_TYPES`: v2) |
| Collections | exactly as in §2 (lowercase/singular as MongoDB names them) | `user`, `products` |
| DB fields | `camelCase` | `effectivePrice`, `totalSales`, `buyerId` |
| Envelope | always `{ success, message, data }` / `{ success, message, code }` | — |
| Env vars | `SCREAMING_SNAKE` | `DB_URI`, `STRIPE_WEBHOOK_SECRET` |
| Commits | descriptive, conventional-ish | `feat: add order checkout with Stripe webhook payment verification` |

---

## 5. Validation rules

Validate in controllers (shape) and services (business rules). Central helpers:
`utils/validate.js` + `utils/sanitize.js`.

- **Every** request field is type-checked and length-checked; unknown fields are ignored
  (never mass-assigned).
- Enums are whitelisted server-side against `config/constants.js`:
  - `category`: `website-templates, ui-kits, source-code, graphics, illustrations,
    e-books, presentations, icons, fonts, photos, other`
  - `fileType`: *(v2 — deferred with file storage)* `zip, pdf, psd, ai, fig, sketch, svg, epub, pptx, docx, mp4, other`
  - `sort`: `price_asc, price_desc, newest, best_selling, rating` (default `newest`) —
    **never** pass raw client input into Mongo sort.
- `q` search: trimmed, 2–100 chars, regex metacharacters escaped (`escapeRegex`).
- `regularPrice`: 0–9999; `discountPrice` must be `< regularPrice`; `effectivePrice`
  recomputed on every write.
- `rating` / `minRating`: integer 1–5; `quantity`: 1–5; `tags`: 1–10 entries × ≤30 chars.
- `page` ≥ 1; `limit` clamped 1–50 (section endpoints use their documented defaults).
- Required admin reasons (`reason` on product reject / review removal): 5–500 chars.
- Password rule (enforced at the auth server, not here): ≥6 chars, ≥1 uppercase,
  ≥1 lowercase.
- Mongo ids: 24-hex check before any point read.

---

## 6. Error handling

**Envelope (the API contract §1.2):**

```json
{ "success": true, "message": "…", "data": { } }      // success
{ "success": false, "message": "…", "code": "NOT_FOUND" }  // error
```

- Throw `ApiError(status, message, code)` from services/controllers; the central
  `errorHandler` middleware produces the envelope. Unknown errors → 500
  `INTERNAL_ERROR` with a generic message (never leak internals).
- Error codes are exactly the contract's catalog (§4.3):

  | Status | Code | Use for |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | Bad/missing field, bad enum, bad `q` |
  | 401 | `UNAUTHENTICATED` | Missing/invalid/expired token, deleted user |
  | 403 | `FORBIDDEN` | Wrong role or wrong owner of a **public** resource |
  | 403 | `ACCOUNT_BLOCKED` | `status = "blocked"` |
  | 404 | `NOT_FOUND` | Missing, invisible, or wrong owner of a **private** resource (orders) |
  | 409 | `CONFLICT` | Duplicate review, pending application, last-admin guard |
  | 429 | `RATE_LIMITED` | Rate limiters (include `Retry-After`) |
  | 500 | `INTERNAL_ERROR` | Unexpected fault |
  | 502 | `AI_UPSTREAM_ERROR` | AI provider failure — the **only** error carrying `data` (fallback products) |
  | 503 | `SERVICE_UNAVAILABLE` | DB or JWKS unreachable |

- **Denial rule of thumb:** wrong owner of a *public* resource (product/review) → 403;
  wrong owner of a *private* resource (someone else's order) → 404 (no id enumeration).
- 404 handler for unknown routes returns JSON (never HTML).
- Log only errors ≥ 500; never log secrets or full request bodies.

---

## 7. Environment variables

Validated at boot by `config/env.js` (fail fast, no secret values logged). Full table:
plan §5.

| Variable | Purpose |
|---|---|
| `PORT` | Local dev port |
| `DB_URI` | MongoDB Atlas connection string (secret) |
| `DB_NAME` | `pixelmart` |
| `CLIENT_URL` | Exact frontend origin for CORS (no wildcards) |
| `BETTER_AUTH_URL` | Auth server base URL for JWKS |
| `STRIPE_SECRET_KEY` | Stripe secret (lazy init) |
| `STRIPE_WEBHOOK_SECRET` | Webhook signature verification |
| `AI_API_KEY` | AI provider key — backend only, never echoed |
| `AI_MODEL`, `AI_BASE_URL` | Provider config |
| `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_BUCKET`, `STORAGE_PUBLIC_ENDPOINT` *(v2)* | Private R2/S3 bucket — **not required in this version**; needed only for the future storage phase (plan §7.6) |
| `ADMIN_EMAIL` | One-time `promote-admin` script target |

- `.env.example` lists every variable with placeholder values; `.env` is gitignored.
- Client-side secrets (`NEXT_PUBLIC_*`, imgbb key) live in the client repo only.
- **Local dev:** `STRIPE_WEBHOOK_SECRET` holds the signing secret printed by
  `stripe listen` (§8), *not* the Stripe-dashboard endpoint secret — production uses
  the dashboard webhook (§9).

---

## 8. Testing requirements

There is no test framework in the plan's dependency list — testing is **manual +
checklist-driven** (assignment §14). Phase tests so far are written as a temporary
`.tmp-*.mjs` script (plain `fetch` + `check()` counters, DB fixtures created up
front and removed in `finally`, deleted after the run) — reuse that pattern rather
than adding a test dependency. When writing code:

1. **Run the acceptance checklist** in plan §14 before calling any phase done —
   functional, technical, and deployment sections.
2. **Security probes are mandatory** (try to break your own code):
   - Registration/profile payload with `"role": "admin"` → must stay `buyer`.
   - Checkout with tampered client prices → server totals unchanged.
   - Another user's order id → 404 (own order → 200). (v2: downloading a product you didn't buy → 403.)
   - Seller hits an admin route → 403; seller approves own product → route must not exist.
   - Block a user → their next request fails 403 everywhere.
   - Duplicate Stripe webhook delivery → no double `totalSales`.
3. **Aggregation spot-checks:** hand-verify two dashboard numbers against the DB.
   All stats must come from aggregation pipelines — never hardcoded/dummy data.
4. **Index checks:** `.explain("executionStats")` on hot queries (Explore, My Purchases,
   Seller Sales, admin lists) must show `IXSCAN`; `countDocuments` in parallel with the
   page query.
5. **Envelope check:** every response (success and each error status) matches §6 above;
   76 operations in `docs/openapi.yaml` stay in sync with implemented routes.
6. **Collection check:** `show collections` → exactly the eight approved names
   (`user, session, account, products, orders, reviews` + Better Auth's `jwks`,
   `verification`; `session`/`account` appear only once Better Auth first runs —
   their absence is fine early on; anything beyond the eight is never fine).
7. Local smoke: `npm run dev` (nodemon) boots, `GET /api/health` → `{ status: "OK" }`,
   unknown route → 404 JSON.
8. **Local payment E2E needs two processes:** `npm run dev` **and** the Stripe CLI —
   `stripe listen --forward-to localhost:5000/api/webhooks/stripe --events
   checkout.session.completed,checkout.session.expired`. Copy the printed `whsec_…`
   into `.env` as `STRIPE_WEBHOOK_SECRET` (stable across CLI restarts) and keep the CLI
   running; it logs `[200]` per delivered event. Test card `4242 4242 4242 4242` →
   success page shows "Payment recorded", `orders.payment.status = "paid"`,
   `totalSales` +1 (never +2 on redelivery).
9. If a test framework is later requested, prefer `node:test` (built-in) over new deps.

---

## 9. Vercel deployment rules

- **Entry:** root `index.js` = `import app from './src/app.js'; export default app;` —
  **no `listen()`** on Vercel. `src/server.js` keeps `app.listen(PORT)` for local dev.
- **`vercel.json`:**

  ```json
  {
    "version": 2,
    "builds": [{ "src": "index.js", "use": "@vercel/node" }],
    "routes": [{ "src": "/(.*)", "dest": "index.js" }]
  }
  ```

- All routes are plain Express routes under `/api/*` — one function, no per-endpoint
  Vercel functions, webhook path stays stable.
- **Serverless design rules:**
  - Light boot: validate env, lazy-init Stripe/storage clients, cache the Mongo
    connection promise at module scope (never open a client per request).
  - Body limit ~4.5 MB → cover images never pass through the API (browser → ImgBB); v2 file uploads go **direct-to-storage** via presigned PUT URLs.
  - AI calls capped at 10 s with the 502 fallback payload (stay inside the time limit).
  - `express.raw` webhook route registered **before** `express.json`.
- **Config steps:** set env vars in Vercel → verify `/api/health` → register the Stripe
  webhook (`https://<api-domain>/api/webhooks/stripe`, events
  `checkout.session.completed` + `checkout.session.expired`) → set `CLIENT_URL` to the
  exact frontend origin → end-to-end checkout → webhook → order marked paid on production.
- **Definition of done for deploy:** no CORS errors, no 404/504 from the live frontend,
  private-page reload keeps the session, Stripe dashboard shows 200 webhook deliveries,
  README (name, purpose, live URL, features, packages) pushed, **≥12 descriptive server
  commits**.

---

## 10. Scope guardrails (out of scope unless the user asks)

- No email verification or password reset (assignment forbids them; `verification`
  then holds only OAuth state — see §2).
- No file storage or download endpoints in this version — v2 adds R2 with the
  user-pre-approved `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (install only
  after explicit approval). Cover images are ImgBB URLs via client-side upload only.
- No refunds, payouts, inventory, WebSockets, model training, or caching layers.
- No manual "mark order paid" endpoint — ever.
- Don't implement endpoints without following `docs/API_CONTRACT.md`; don't change the
  contract, schema, or plan without explicit approval.
- Don't add npm packages, new collections, or TypeScript without asking first.
