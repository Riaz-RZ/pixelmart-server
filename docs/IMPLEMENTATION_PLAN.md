# PixelMart — Backend Implementation Plan

> Complete implementation plan for the **PixelMart — Digital Product Marketplace** assignment
> (Assignment-10, CAT_0006). Scope: the **Express.js backend only** (`pixelmart-server`).
> Companion document: [`docs/DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md) — the mandated
> six-collection schema, field definitions and indexes.

---

## 1. Assignment constraints this plan must satisfy

| Constraint (from the assignment PDF) | How the plan satisfies it |
|---|---|
| Express JS + MongoDB + **modular pattern** | Express **5**, native `mongodb` driver, layers: `routes → controllers → services → config/middleware/utils` (§3). |
| JavaScript (ES modules) | `"type": "module"` everywhere; `.js` extensions in imports. |
| **Better Auth** + MongoDB adapter, JWT + role-based auth | Better Auth runs in the Next.js app (cohort pattern from `mentorlagbe-client`); the Express API verifies its JWT via JWKS (§6). |
| Exactly **three roles**: admin, seller, buyer | `user.role` enum + `requireRole()` middleware; registration always forces `buyer` (§6.5). |
| **Exactly six collections** *(approved exception, Dec 2026)* | `user, session, account, products, orders, reviews` — everything else embedded (schema doc §1). **Plus** Better Auth's own `jwks` + `verification` (8 total): plain `jwt()` needs `jwks`, OAuth state needs `verification`. Earlier attempts to avoid them (static keyring, in-memory `secondaryStorage`) broke login — sessions must persist to MongoDB. |
| No email verification / forgot-password | Never enabled → `verification` holds **OAuth state only** (email verification/reset stay disabled per the assignment). |
| Server-side role **and ownership** checks | `verifyToken` → `requireRole` → per-resource ownership checks in services (§9). |
| Users must never self-grant admin/seller | Role/status are server-written fields; profile endpoints use an allowlist; seller role only via admin approval (§6.5, §10). |
| Product management + moderation (pending/approved/rejected/archived, rejection reason, re-approval on edit) | §7.1. |
| Seller applications → automatic buyer→seller | §7.2. |
| Orders, payments, Stripe **initiated and verified by Express** | §7.4–7.5. |
| Cover images via ImgBB (browser upload → URL stored in MongoDB); private files + secure downloads deferred to **v2** | §7.1; §7.6 (v2 design). |
| Reviews: verified purchasers only, one per purchase, no self-reviews, admin moderation with reason | §7.7. |
| Server-side search/filter/sort/pagination + aggregation + indexes (Challenges 1–3) | §8, schema doc §9–12. |
| JWT verification + `verifyToken/verifyAdmin/verifySeller/verifyBuyer` middleware (Challenge 4) | §6.3–6.4 (plus documented verification flow §6.2). |
| AI recommendations through the backend, key in env, graceful errors | §7.8. |
| Admin dashboards: real aggregated data, no hardcoding, admin can't fake payments | §7.9, §8.3. |
| Blocked users lose **all** authenticated access immediately | Status re-checked from DB inside `verifyToken` on every request (§6.3). |
| Last active admin cannot be demoted/removed | Guard in `adminService` (§7.10). |
| Working production deployment (CORS / 404 / 504 = zero) | §11 Vercel runbook + §14 acceptance checklist. |
| ≥12 meaningful server commits, README | Commit mapping in §13. |

---

## 2. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Runtime | Node.js ≥ 18 (20 LTS recommended) | Express 5 requires ≥ 18. |
| Framework | **Express.js 5** (`express@^5.3`) | Same major as `mentorlagbe-server` / `booknook-server`. |
| Module system | **ES modules** (`"type": "module"`) | Explicit `.js` extensions in relative imports. |
| Database | **MongoDB** (Atlas) via native `mongodb@^7` driver | No Mongoose — matches the cohort pattern (`config/db.js` with `getDb()` + collection refs). |
| Auth | **Better Auth** (in the Next.js app) + `jose@^6` here for JWT verification | Adapter: `@better-auth/mongo-adapter`. Plugins: `admin()` + `jwt()`. |
| Payments | **Stripe** (`stripe@^23`) Checkout Sessions + webhook | Raw-body signature verification. |
| AI | Provider-agnostic REST call via built-in `fetch` (Gemini/OpenAI-compatible) | No SDK needed; key in env. |
| Cover images | **ImgBB** — the browser uploads directly with the client-held key and gets a public URL back | Server only validates the returned `https` URL; it never proxies files (§7.1). |
| File storage *(v2)* | **Cloudflare R2** via `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (user-approved; install only with explicit approval) | Private bucket, presigned PUT/GET + HEAD verify (§7.6). |
| CORS / config / limits | `cors@^2.8`, `dotenv@^18`, `express-rate-limit` | Single allowed origin from `CLIENT_URL`. |
| Validation | Small hand-rolled helpers in `utils/validate.js` + `utils/sanitize.js` | Keeps it beginner-friendly (no schema framework); all inputs type-checked, regex-escaped. |

**Express 5 specifics to respect while coding**

- Rejected promises from route handlers are forwarded to the error middleware automatically —
  still wrap risky logic in the shared `asyncHandler` for clarity and consistent logging.
- `path-to-regexp` v8: **no bare `*` wildcards** in paths (`/api/*` is invalid → use
  `app.use` fall-through for 404 instead of wildcard routes).
- `req.query` is a read-only getter — parse it into a plain object before mutating.
- The Stripe webhook route must be mounted with `express.raw({ type: 'application/json' })'
  **before** `express.json()` (signature needs the exact bytes).
- `express.json({ limit: '1mb' })` — JSON only; cover images go browser → ImgBB directly and never through this API (v2 file uploads will use presigned URLs, §7.6).

---

## 3. Project structure (modular pattern)

```
pixelmart-server/
├── index.js                  # Vercel entry: imports app, exports it (NO listen)
├── vercel.json               # @vercel/node build + route all → index.js
├── package.json              # "type": "module", scripts: dev/start/promote-admin
├── .env.example              # every variable, no secrets
├── .gitignore                # .env, node_modules
├── README.md                 # name, purpose, live URL, features, packages (submission item)
├── docs/
│   ├── IMPLEMENTATION_PLAN.md
│   └── DATABASE_SCHEMA.md
├── scripts/
│   └── promote-admin.js      # one-time: set role="admin" for ADMIN_EMAIL
└── src/
    ├── server.js             # local dev entry: connect DB → app.listen(PORT)
    ├── app.js                # app assembly: cors → webhook(raw) → json → routes → 404 → error
    ├── config/
    │   ├── env.js            # validates required env vars at boot (fail fast, no secrets logged)
    │   ├── db.js             # connectToMongoDB, getDb, collection refs, index creation, 6-collection guard
    │   └── constants.js      # ROLES, CATEGORIES, PLATFORM_COMMISSION_RATE, sort whitelist, limits (FILE_TYPES: v2)
    ├── middleware/
    │   ├── verifyToken.js    # Bearer JWT → JWKS verify → load user → req.user
    │   ├── requireRole.js    # requireRole('admin') / ('seller') / ('buyer')  [verifyAdmin/Seller/Buyer wrappers]
    │   ├── ensureDatabase.js # 503 if DB not connected (cohort pattern)
    │   ├── rateLimit.js      # per-route limiters (AI, checkout, auth-adjacent)
    │   ├── notFound.js       # 404 for unknown routes
    │   └── errorHandler.js   # ApiError-aware, { success:false, message } shape
    ├── routes/               # HTTP layer: path + middleware chain only
    │   ├── index.js          # mounts every router under /api
    │   ├── health.js  ├── categories.js  ├── products.js  ├── sellers.js  ├── reviews.js
    │   ├── users.js          # /me, profile, wishlist, buyer stats
    │   ├── orders.js         # checkout, my orders
    │   ├── payments.js       # status poll + webhook (raw)
    │   ├── downloads.js        # (v2) purchase-gated download URLs
    │   ├── sellerApplications.js
    │   ├── seller.js         # seller products/sales/earnings/reviews/profile
    │   ├── admin.js          # users/applications/products/orders/payments/reviews/stats
    │   └── ai.js             # recommendations
    ├── controllers/          # thin: parse+validate req → call one service → ApiResponse
    ├── services/             # business logic + all MongoDB queries/aggregations
    │   ├── productService.js     ├── applicationService.js   ├── orderService.js
    │   ├── paymentService.js     ├── downloadService.js (v2)  ├── storageService.js (v2)
    │   ├── reviewService.js      ├── userService.js          ├── statsService.js
    │   └── aiService.js
    └── utils/
        ├── ApiError.js  ├── ApiResponse.js  ├── asyncHandler.js
        ├── pagination.js # page/limit parsing + meta builder
        ├── queryBuilder.js # search/filter/sort → { filter, sort } (whitelisted)
        ├── validate.js      # required fields, types, price/rating rules, password rule copy
        ├── sanitize.js      # escapeRegex, string coercion, id validation
        └── logger.js        # level-filtered console logger (no secrets ever logged)
```

**Layer rules**

1. `routes` never contain business logic — only method/path, middleware chain, controller.
2. `controllers` never touch the DB — they validate input shape and delegate.
3. `services` own **all** queries, aggregations, Stripe/storage/AI calls, and invariants.
4. `middleware` is generic (auth/role/limit/errors); resource-specific ownership checks live
   in services (they need the loaded document anyway).
5. Response shape is uniform: `{ success: true, message, data }` /
   `{ success: false, message }` (cohort convention).

---

## 4. Request lifecycle

```
Client (Next.js)                     Express 5 API
────────────────                     ─────────────
sign-up / sign-in  ──► Better Auth (Next.js /api/auth/*)  ──► user/session/account
GET /token         ──► returns JWT (sub, email, role, exp)
                                            │
any API call:  Authorization: Bearer <JWT> ─┤
                                    verifyToken (JWKS verify + DB user load)
                                    requireRole(...) / ownership checks
                                    controller → service → config/db collections
                                    ApiResponse.success | next(ApiError)
                                    errorHandler → { success:false, message }
```

---

## 5. Environment variables (`.env.example`, validated by `config/env.js`)

| Variable | Used by | Purpose |
|---|---|---|
| `PORT` | server.js | Local dev port (e.g. 5000). |
| `DB_URI` | config/db.js | MongoDB Atlas connection string (secret). |
| `DB_NAME` | config/db.js | `pixelmart`. |
| `CLIENT_URL` | cors | Exact frontend origin (no wildcards with credentials). |
| `BETTER_AUTH_URL` | verifyToken | Base URL of the Next.js auth server for JWKS (`/api/auth/jwks`). |
| `STRIPE_SECRET_KEY` | paymentService | Secret key (lazy init, like mentorlagbe). |
| `STRIPE_WEBHOOK_SECRET` | webhook | Signature verification for raw body. |
| `AI_API_KEY` | aiService | AI provider key — **backend only, never returned**. |
| `AI_MODEL`, `AI_BASE_URL` | aiService | e.g. `gemini-2.0-flash` + endpoint; overridable. |
| `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_BUCKET`, `STORAGE_PUBLIC_ENDPOINT` *(v2)* | storageService *(v2)* | R2/S3 private bucket (secret) — **not required in this version**; needed only when the storage phase lands (§7.6). |
| `ADMIN_EMAIL` | scripts/promote-admin.js | One-time admin promotion target. |

Client-side secrets (`NEXT_PUBLIC_*`, the ImgBB key used for cover-image uploads) live in
the client repo only — the server never holds an image-hosting key.

---

## 6. Authentication & authorization (Challenge 4)

### 6.1 Where Better Auth runs

Better Auth (with `mongodbAdapter`, `admin()` + `jwt()` plugins, Google social provider,
email/password) is configured in the **Next.js app** — the same proven pattern as
`mentorlagbe-client/src/lib/auth.ts`. The Express API is a pure resource server: it never
handles passwords or sessions, it only **verifies the JWT** Better Auth issues.

### 6.2 How the Express backend verifies Better Auth JWTs (documentation deliverable)

1. After sign-in, the client calls Better Auth's token endpoint
   (`authClient.$fetch("/token")`) and caches the JWT (with expiry buffer) — mirroring
   `jwt-token.ts` in the cohort client.
2. Every protected API call sends `Authorization: Bearer <jwt>`.
3. `verifyToken` verifies the token **offline against Better Auth's JWKS**
   (`GET {BETTER_AUTH_URL}/api/auth/jwks`) using `jose`'s `createRemoteJWKSet` +
   `jwtVerify` with `algorithms: ['EdDSA']` and required claims `exp`, `sub` — identical to
   the working `mentorlagbe-server` implementation. The JWKS is fetched once and cached.
   *(Fallback if the deployed auth server does not expose JWKS: symmetric verification with
   the shared `BETTER_AUTH_SECRET` via `jwtVerify(key)` — same middleware, one branch.)*
4. Claims are validated: `sub` (user id), `email` (string), `role ∈ {buyer, seller, admin}`.
   A token with a missing/unknown role claim is rejected as invalid.
5. **Freshness check:** the user document is loaded by `_id` (indexed point read) and:
   - missing user → 401 (deleted account),
   - `status === "blocked"` → **403 `ACCOUNT_BLOCKED`** (immediate, no waiting for token expiry),
   - DB `role` wins over the JWT claim (admin role changes and application approvals take
     effect on the very next request).
6. `req.user = { id, email, name, role, status }` is attached; nothing from the request body
   or query is ever trusted as identity.
7. Error mapping: missing/malformed header → **401**; signature/exp claim failure → **401**
   (client clears the cached token and refetches → expired-session handling); JWKS
   unreachable → **503**; valid token but wrong role → **403**; blocked → **403**.

### 6.3 Middleware inventory

| Middleware | Contract |
|---|---|
| `verifyToken` | Runs the §6.2 flow; attaches `req.user`. Never mutates the DB. |
| `requireRole(...roles)` | 401 if `req.user` missing, 403 if role not allowed. Exported conveniences: `verifyAdmin`, `verifySeller`, `verifyBuyer` (assignment naming) = `requireRole('admin')` etc. |
| `ensureDatabase` | 503 `"Database not connected"` if `getDb()` is null (cohort pattern). |
| `rateLimit(key, {windowMs, max})` | Applied to `POST /api/ai/recommendations`, `POST /api/orders/checkout`, webhook abuse protection. Returns 429 with the standard error shape. |
| `notFound` / `errorHandler` | 404 for unknown routes; central error → `{ success:false, message }`, logs only ≥500. |

### 6.4 Route protection pattern

```
public                      → router.get(path, controller)
any logged-in, active user  → router.get(path, verifyToken, controller)
role-gated                  → router.get(path, verifyToken, verifySeller, controller)
ownership (resource-level)  → inside service: if (!doc.sellerId.equals(req.user.id)) throw 403
```

### 6.5 Role & status rules (privilege-escalation defense)

- **Registration (email/password and Google)**: Better Auth `databaseHooks.user.create.before`
  forces `role: "buyer"`, `status: "active"` — any client-provided value is discarded
  (cohort pattern: sibling maps `signupRole` → role server-side).
- **Profile updates** (`PATCH /api/users/me`): strict allowlist `{ name, phone, bio, image }`.
  `role`, `status`, `email`, `sellerApplication` are **silently dropped** if present.
- **Seller role** is only ever written by the application-approval service (admin action).
- **Admin role** is only ever written by `PATCH /api/admin/users/:id/role` (admin-only).
- **Block**: `PATCH /api/admin/users/:id/status` flips `user.status`; because §6.2 step 5
  re-reads it per request, a blocked user immediately loses checkout and every dashboard
  route on their very next request.
- **Last-admin guard**: before any role change/block/demote of a user whose current role is
  `admin`, count `user { role:'admin', status:'active' }`; if the target is the last one →
  409 with a clear message.
- **Admin seeding**: register normally through the UI, then run
  `npm run promote-admin` (`scripts/promote-admin.js` promotes `ADMIN_EMAIL` to `admin`).
  No password hashing knowledge needed; the script only writes `role`.

---

## 7. Domain modules

### 7.1 Products & moderation

- **Create (seller):** validate required fields (name, category ∈ constants, short/full
  description, thumbnail = cover-image URL, regularPrice ≥ 0, optional discountPrice <
  regularPrice, optional tags / software / previewImages), compute `effectivePrice`,
  denormalize `sellerName`, save with `status: "pending"`. **No file upload in this
  version:** the browser uploads the cover image to ImgBB and the API only validates the
  returned `https` URL (v2 adds `file.key` + HEAD verification, §7.6).
- **Update (seller, owner only):** allowlist of fields; if an *important* field changed →
  `status` resets to `pending`, `rejectionReason` cleared (assignment rule).
- **Delete/archive (seller, owner only):** archive if `totalSales > 0` (history preserved);
  hard delete allowed only when `totalSales === 0`.
- **Moderation (admin only):** approve / reject (reason required, stored, shown to seller) /
  archive / restore / delete. Sellers **cannot** approve their own products — the routes
  simply never exist outside `requireRole('admin')`.
- **Public reads** always filter `status: "approved"`; a non-approved id requested publicly →
  404 (no status leak).
- **Not in this version (v2):** digital file upload (`POST …/upload-url`, `products.file`,
  HEAD verification) and purchase-gated downloads — the design stays in §7.6.

### 7.2 Seller applications

- `POST /api/seller-applications` — buyer only; 409 if one is already `pending`; replaces a
  previous `rejected` submission; sets `status: "pending"`, `submittedAt`.
- `GET /api/seller-applications/me` — current user's status (Pending/Approved/Rejected).
- Admin approve → single `updateOne` on `user`: application → `approved`, `role → "seller"`,
  copy `storeName/storeDescription` to profile fields, `reviewedAt/By`.
- Admin reject → requires reason; role stays `buyer`.
- Because pending/rejected applicants remain `role: "buyer"`, **all seller dashboard routes
  are automatically inaccessible to them** (assignment rule falls out of the RBAC design).

### 7.3 Buyer dashboard data

- Overview: aggregation over the buyer's `orders` (total purchases, total spent, distinct
  products purchased, recent purchases) + `reviews` count.
- My Purchases: paginated `orders { buyerId }` with Order ID, date, items, total, payment
  status, order status; detail endpoint is ownership-checked.

### 7.4 Cart → checkout (orders)

- Cart lives client-side (localStorage); **all money is computed server-side**:
  1. `POST /api/orders/checkout` receives `{ items: [{productId, quantity? }] , couponCode? }`.
  2. Load each product (`_id` + `status:"approved"`), reject unknown/unapproved/price-missing.
  3. Compute per item: `unitPrice`, `unitPricePaid = effectivePrice`, `commissionAmount =
     round(unitPricePaid * 0.10)`, `netAmount = unitPricePaid - commissionAmount`
     (10%/90% rule, constants).
  4. Build `subtotal`, `discountTotal`, `total`; create the order
     (`status:"pending"`, `payment.status:"pending"`, unique `orderNo`).
  5. Create the Stripe Checkout Session (server-side) with `line_items` from the computed
     totals, `metadata: { orderId, orderNo }`, `customer_email`, success/cancel URLs, and
     return `{ url }` for `window.location.href`.
- Buyers must be logged in (guests are redirected to login by the client; the API answers 401).
- One order may contain items from several sellers; each item carries `sellerId` so seller
  sales views work with a single `$unwind`.

### 7.5 Stripe payment verification (server is the source of truth)

```
checkout created ──► Stripe Checkout ──► webhook POST /api/webhooks/stripe (raw body)
                                            │ constructEvent(raw, stripe-signature, secret)
                                            │ only checkout.session.completed with payment_status=paid
                                            ▼
                     load order by metadata.orderId
                     verify session.amount_total == order.total * 100  AND currency matches
                     atomic updateOne({ _id, "payment.status": { $ne: "paid" } }, …)
                       → order.status="paid", payment={paid, sessionId, paymentIntentId,
                         transactionId, validatedAt}  (+ $inc product.totalSales per item)
                     duplicate delivery → filter matches nothing → no-op (idempotent)
```

- **Unique sparse index on `payment.sessionId`** makes retries race-safe (11000 → ignored),
  exactly like `mentorlagbe-server`'s `stripeSessionId` pattern.
- Amount mismatch or unknown order → logged + 400 so Stripe retries/alerts; never marks paid.
- Success page polls the **read-only** `GET /api/payments/status?sessionId=…` (public,
  returns `{ recorded: boolean }`) until the webhook lands — no writes on that path.
- **There is no endpoint that can mark an order paid manually** — satisfying
  "Admins must not manually mark unverified orders as paid". Admin payment views are
  projections of `orders.payment` (no card data ever returned).
- Failure/cancel paths: `checkout.session.expired` / cancel URL → order stays `pending`,
  session cleanup; orders older than X can be marked `cancelled` by a lightweight sweep
  (optional).

### 7.6 Secure digital file storage & downloads — **v2 (deferred, design only)**

> **Not implemented in this version.** Products carry a client-uploaded ImgBB cover-image
> URL instead of a file (§7.1): there is no `upload-url` endpoint, no `products.file` and
> no download endpoint until this phase is built. The user has pre-approved the future
> packages — `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` — which may be
> installed only after explicit approval (AGENTS.md).

**Upload (seller creates product file) — planned flow:**

1. `POST /api/seller/products/upload-url` → server validates declared `mimeType`/`size`
   against `FILE_TYPES` and `MAX_FILE_SIZE`, generates the key
   `products/<sellerId>/<productId>/<uuid>.<ext>` and returns a **presigned PUT**
   (content-length-range + content-type conditions) minted with the AWS SDK v3 presigner.
   The bucket stays private; the client uploads **directly to R2/S3** — critical because
   Vercel request bodies are capped (~4.5 MB) and large assets would break a proxied upload.
2. On product create/update the service **HEAD-verifies** the object (exists, size, mime)
   before persisting `file.key` into MongoDB — the "storage key or identifier" the
   assignment requires. A missing/mismatched object → 400.

**Download (buyer) — planned flow:**

1. `GET /api/downloads/:productId` → `verifyToken` → active user.
2. Entitlement query: `orders { buyerId, status:"paid", "payment.status":"paid",
   items.productId }` must exist (point read on `buyerId` index).
3. Load product's `file.key`; mint a **presigned GET URL with ≤5 min TTL** and
   `Content-Disposition: attachment; filename="…"`; `$inc items[].downloads.count` and set
   `lastAt` (arrayFilters) — feeding the buyer "recently accessed downloads" widget.
4. Failures: no token → 401; not purchased / not paid → 403; product or file gone → 404.
   Never return the key itself to clients, never make the bucket public, never return a
   permanent URL.

### 7.7 Reviews

- `POST /api/reviews` (buyer): server checks in order — (a) product `approved`,
  (b) product not owned by requester (sellers can't review own products),
  (c) a paid order for this buyer contains this product (verified purchase),
  (d) no active review yet (partial unique index is the backstop → 409 on race).
  On success: insert review → recompute `products.rating {avg,count}` → return.
- `PATCH/DELETE /api/reviews/:id`: owner only; update recomputes product rating; delete
  removes the buyer's own review (rating recomputed).
- Admin: `DELETE /api/admin/reviews/:id` → soft `status:"removed"` + required
  `removalReason` (+ optional restore). Admin never edits review content.
- Home "Customer Reviews" section: `GET /api/reviews/featured` → active, newest, limit 8
  (client renders ≥ 4).

### 7.8 AI product recommendations

- `POST /api/ai/recommendations` — `{ query: string, limit?: number }`, public but
  rate-limited (e.g. 10 / 5 min / IP).
- **Flow:** sanitize query → fetch a candidate set from Mongo (approved products; if the
  query looks like a keyword, run the normal search first; else take top ~30 by
  `rating.avg`/`totalSales`) → build a prompt containing only lean product data
  (`id, name, category, price, rating, tags, shortDescription` — capped to bound tokens) →
  call the provider with `AbortSignal.timeout(10000)` → ask for a **JSON array of ids in
  preference order** → strip code fences, parse defensively, intersect with the candidate
  ids (never trust model output) → load the surviving products → respond
  `{ source: "ai", products: [...] }`.
- **Error handling:** provider timeout / 4xx / bad JSON → 502 with a friendly message and
  `{ source: "fallback", products: <search results> }` so the UI can render something
  sensible; the client shows its loading indicator meanwhile (assignment requirement).
- **Security:** `AI_API_KEY` only in backend env; never echoed in responses/logs; prompt
  injection limited by sending data-only context and validating ids against the DB set.

### 7.9 Dashboard statistics (Challenge 3 aggregations)

Every number is a live aggregation (pipelines specified in the schema doc §10):

- **Admin overview:** user counts by role/status, product counts by status (pending
  approvals), orders count, **verified gross revenue** (`payment.status:"paid"` only),
  monthly sales & revenue (12-month `$dateTrunc` series), registrations per month,
  category distribution.
- **Seller overview:** product counts by status, total sales / estimated earnings /
  average rating, monthly sales & earnings series, best-selling products.
- **Buyer overview:** per-buyer order aggregations (§7.3).
- Seller **Sales** table (Order ID, product, date, qty, gross, commission, net) and
  **Earnings** (gross, 10% commission, 90% net, history from paid orders) come from the
  `orders` `$unwind` pipeline filtered on `items.sellerId`.
- Admin **Payments** list: projection of embedded `orders.payment` with search
  (transaction id / buyer email / order no) and status filter, paginated.

### 7.10 Admin operations summary

| Area | Actions (all `verifyToken + verifyAdmin`) |
|---|---|
| Users | list (search/filter/pagination), detail, change role (3 allowed + last-admin guard), block/unblock. |
| Seller applications | list (status filter), approve (→ role seller), reject (reason required). |
| Products | list all statuses (search/filter), detail, approve, reject (reason required), archive/restore, delete. |
| Orders | search by Order ID (orderNo or 24-hex `_id`) or buyer email, filter by status, detail view. **No "mark paid" action exists.** |
| Payments | search by transaction id, filter by status, view validation details (no sensitive data). |
| Reviews | list with product info, remove with required reason, optional restore. |
| Stats | overview aggregations (§7.9). |

---

## 8. Search, filtering, sorting, pagination (Challenges 1–2)

### 8.1 `GET /api/products` contract

| Param | Type | Default | Notes |
|---|---|---|---|
| `q` | string | — | Case-insensitive substring over `name`, `shortDescription`, `tags`, `sellerName`, `software`. Regex metacharacters are escaped (`sanitize.escapeRegex`); min length 2. |
| `category` | enum string | — | Validated against `constants.CATEGORIES`. |
| `minPrice`, `maxPrice` | number ≥ 0 | — | Applied to `effectivePrice`. |
| `minRating` | number 1–5 | — | Applied to `rating.avg`. |
| `software` | string | — | Exact match on `software`. |
| `sort` | enum | `newest` | Whitelist: `price_asc \| price_desc \| newest \| best_selling \| rating` — **never** pass raw client input to Mongo. |
| `page`, `limit` | int | `1`, `12` (max 50) | `limit` clamped server-side. |

- `queryBuilder.buildProductQuery(query)` returns `{ filter, sort }`; the service always
  forces `filter.status = "approved"` for public callers (admin/seller lists use their own
  builders with their scopes).
- Service executes **in parallel**: `find(filter).sort(sort).skip((page-1)*limit).limit(limit)`
  and `countDocuments(filter)`.
- Response: `data: { products: [...], pagination: { total, page, limit, totalPages } }`
  (`utils/pagination.js` builds the meta — required fields of Challenge 2).
- All of search + filters + sort + pagination compose because they are merged into **one**
  filter/sort pair — one query, correct totals.
- Related endpoints share the same builder: featured (limit 6), trending
  (`sort: best_selling`), recent (`sort: newest`), by-ids (product comparison, ≤3 ids).

### 8.2 Index strategy (summary — full list in schema doc §6.5)

- Compound indexes **lead with `status`** because every public query filters it first:
  `{status, createdAt}`, `{status, effectivePrice}`, `{status, totalSales}`,
  `{status, rating.avg}`, `{status, category}`.
- Ownership/seller views: `{sellerId, status, createdAt}`; buyer views: `{buyerId, createdAt}`.
- Regex search is intentionally simple (partial words like "fig" must match); at assignment
  dataset size the status-leading index narrows first. A **text index** is documented as the
  scale-out path if `explain()` ever shows large `totalDocsExamined`.
- Every hot endpoint is verified with `.explain("executionStats")` during implementation
  (schema doc §12).

### 8.3 Aggregation usage

Admin/seller/buyer stats, featured creators, seller sales/earnings, payments list — all
aggregation pipelines (catalog in schema doc §10), never "fetch all documents and compute in
Node" (explicit Challenge 3 rule).

---

## 9. API catalog & authorization rules

Legend: **Public** = no token · **Auth** = any active user · **Buyer/Seller/Admin** = role-gated
(`verifyToken` + `requireRole`) · ownership = extra per-resource check inside the service.

### 9.1 Auth & identity (Better Auth lives on the Next.js app)

| Method | Path | Access | Notes |
|---|---|---|---|
| * | `/api/auth/*` (sign-up, sign-in, sign-out, Google, `/token`, `/jwks`) | Public (Better Auth) | Handled by the Next.js app, **not** Express. |

### 9.2 Public catalog

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/health` | Public | `{ status: "OK" }`, no secrets. |
| GET | `/api/categories` | Public | Constants list for dropdowns/filters. |
| GET | `/api/products` | Public | §8.1 search/filter/sort/pagination, approved only. |
| GET | `/api/products/featured` | Public | 6 approved (limit). |
| GET | `/api/products/trending` | Public | By `totalSales`. |
| GET | `/api/products/recent` | Public | By `createdAt`. |
| GET | `/api/products/by-ids?ids=` | Public | ≤3 approved ids (comparison, Optional 2). |
| GET | `/api/products/:id` | Public | Approved only; else 404. |
| GET | `/api/products/:id/reviews` | Public | Active reviews, paginated. |
| GET | `/api/reviews/featured` | Public | ≥4 reviews for home. |
| GET | `/api/sellers/:id` | Public | Store profile + approved listings + count. |
| GET | `/api/sellers/featured` | Public | Top sellers by approved product count. |
| POST | `/api/ai/recommendations` | Public + rate limit | §7.8. |
| GET | `/api/payments/status?sessionId=` | Public | Read-only webhook-lag poller for the success page. |
| POST | `/api/webhooks/stripe` | Public (signature) | Raw body; only Stripe can pass `constructEvent`. |

### 9.3 Any authenticated active user

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/users/me` | Auth | Profile from DB (never from client). |
| PATCH | `/api/users/me` | Auth | Allowlist: name, phone, bio, image. Role/status/email dropped. |

### 9.4 Buyer

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/users/me/stats` | Buyer | Purchases, spent, products-purchased count, reviews, recents. |
| GET | `/api/orders` | Buyer | Own orders, paginated. |
| GET | `/api/orders/:id` | Buyer + owner | 403 if `order.buyerId ≠ req.user.id`. |
| POST | `/api/orders/checkout` | Buyer | Server-priced; returns Stripe URL. |
| GET | `/api/reviews/me` | Buyer | Own reviews. |
| POST | `/api/reviews` | Buyer | Eligibility rules §7.7. |
| PATCH | `/api/reviews/:id` | Buyer + owner | |
| DELETE | `/api/reviews/:id` | Buyer + owner | |
| POST | `/api/seller-applications` | Buyer | 409 if pending exists. |
| GET | `/api/seller-applications/me` | Buyer | Status: pending/approved/rejected. |
| GET/POST/DELETE | `/api/users/me/wishlist[/:productId]` | Buyer | Optional 1, `$addToSet` dedupe. |

### 9.5 Seller (role = seller ⇒ application was approved)

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/seller/products` | Seller | **Own only**, all statuses, paginated. |
| GET | `/api/seller/products/:id` | Seller + owner | Includes `rejectionReason`. |
| POST | `/api/seller/products` | Seller | Saved as `pending`. |
| PATCH | `/api/seller/products/:id` | Seller + owner | Important edits → back to `pending`. |
| DELETE | `/api/seller/products/:id` | Seller + owner | Archive if sold; else delete. |
| PATCH | `/api/seller/products/:id/versions` | Seller + owner | Optional 5 update notes. |
| GET | `/api/seller/sales` | Seller | Own items only, paid orders, paginated. |
| GET | `/api/seller/earnings` | Seller | Gross / 10% commission / 90% net + history. |
| GET | `/api/seller/stats` | Seller | Aggregated overview (§7.9). |
| GET | `/api/seller/reviews` | Seller | Reviews on own products; filter by product/rating. **No edit/delete rights.** |
| PATCH | `/api/seller/profile` | Seller | storeName/storeDescription/phone/bio/image (+ `sellerName` backfill). |

### 9.6 Admin (`verifyAdmin` on every route)

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/admin/stats` | Admin | Aggregations §7.9. |
| GET | `/api/admin/users` | Admin | Search/filter role+status, paginated. |
| GET | `/api/admin/users/:id` | Admin | Detail. |
| PATCH | `/api/admin/users/:id/role` | Admin | 3 roles only + last-admin guard. |
| PATCH | `/api/admin/users/:id/status` | Admin | block / unblock (immediate effect §6.2). |
| GET | `/api/admin/seller-applications` | Admin | Filter + pagination. |
| PATCH | `/api/admin/seller-applications/:id/approve` | Admin | → role `seller` (atomic). |
| PATCH | `/api/admin/seller-applications/:id/reject` | Admin | Reason required. |
| GET | `/api/admin/products` | Admin | All statuses; search/filter/paginate. |
| GET | `/api/admin/products/:id` | Admin | |
| PATCH | `/api/admin/products/:id/approve` | Admin | Sellers can't reach this route. |
| PATCH | `/api/admin/products/:id/reject` | Admin | Reason required → shown to seller. |
| PATCH | `/api/admin/products/:id/archive` | Admin | + restore. |
| DELETE | `/api/admin/products/:id` | Admin | |
| GET | `/api/admin/orders` | Admin | Search orderNo / buyer email; status filter. |
| GET | `/api/admin/orders/:id` | Admin | |
| GET | `/api/admin/payments` | Admin | Search transaction id; status filter; no sensitive data. |
| GET | `/api/admin/reviews` | Admin | All reviews + product info. |
| DELETE | `/api/admin/reviews/:id` | Admin | Soft remove + reason required. |
| GET/PATCH | `/api/admin/coupons[/:id]` | Admin | Optional 3 (embedded `user.platform`). |

---

## 10. Security checklist (baked into the phases, verified in §14)

- Identity only from verified JWT + DB; client-supplied ids/roles never trusted.
- Allowlisted writes everywhere (profile, product, review, application payloads).
- Role changes: last-admin guard; seller role only via application approval.
- Blocked users: per-request status check → immediate 403 on all authenticated routes.
- Prices: server-side recomputation at checkout; Stripe amount verified against
  `order.total` before `paid`.
- Webhooks: raw body + `stripe-signature` verification; idempotency via unique index.
- Cover images: validated `https` URLs only — the browser uploads directly to ImgBB and the
  server never proxies or stores files. The file-storage rules (private bucket,
  server-generated keys, HEAD verification, presigned URLs ≤5 min, entitlement re-check,
  keys never returned) apply from **v2** on (§7.6).
- Query safety: type coercion of every query param, escaped regex, whitelisted sort field,
  clamped pagination, no `$where`/user-supplied operators.
- Rate limits on AI + checkout; `express.json({ limit: '1mb' })`; CORS locked to
  `CLIENT_URL`; no secrets in logs/responses; payment responses projected (no raw gateway
  payloads, no card data).
- Errors: 401 (missing/invalid/expired token) vs 403 (role/ownership/blocked) vs 404 vs
  400 vs 409 vs 429 vs 503 (DB/JWKS unreachable) — consistent `{ success:false, message }`.

---

## 11. Vercel deployment runbook

**Shape of the deployable**

- `index.js` (repo root): `import app from './src/app.js'; export default app;` — **no
  `listen()`** on Vercel; `src/server.js` keeps `app.listen(PORT)` for local dev
  (`npm run dev` uses `node --watch`).
- `vercel.json` — the pattern already proven in this workspace (`booknook-server`):

  ```json
  {
    "version": 2,
    "builds": [{ "src": "index.js", "use": "@vercel/node" }],
    "routes": [{ "src": "/(.*)", "dest": "index.js" }]
  }
  ```

  (Modern alternative: omit `builds` and use `rewrites: [{ "source": "/(.*)", "destination": "/index" }]`.)
- All API routes are plain Express routes under `/api/*` — no Vercel function per endpoint,
  no routing surprises, webhook path stays stable.

**Serverless behavior to design for**

| Concern | Mitigation |
|---|---|
| Cold starts | Keep boot light: validate env, lazy-init Stripe/storage clients (mentorlagbe pattern), cache the Mongo connection promise at module scope so warm invocations reuse it. |
| Connection churn | `connectToMongoDB()` guards with a module-level promise (already the cohort pattern); never open a client per request. |
| Body size (~4.5 MB) | Cover images never pass through the API (browser → ImgBB); v2 file uploads go direct-to-R2/S3 via presigned URLs (§7.6); JSON stays small. |
| Timeouts | Webhook + status poll are fast point reads; AI call capped at 10 s with fallback (stay inside the function time limit). |
| Raw webhook body | `express.raw` route registered **before** `express.json` in `app.js` (works the same on Vercel). |

**Configuration steps**

1. Create the Vercel project from the `pixelmart-server` repo (root = this directory).
2. Set env vars in Vercel → Project → Settings → Environment Variables (table §5);
   `ADMIN_EMAIL` only if running the promote script in CI/locally.
3. Deploy; confirm `GET https://<api-domain>/api/health` → `{ success:true, data:{status:"OK"} }`.
4. Stripe Dashboard → Developers → Webhooks → add
   `https://<api-domain>/api/webhooks/stripe`, events
   `checkout.session.completed`, `checkout.session.expired`; copy the signing secret into
   `STRIPE_WEBHOOK_SECRET`. (Local testing: Stripe CLI `listen --forward-to
   localhost:5000/api/webhooks/stripe`.)
5. Point the Next.js client at the API: `BETTER_AUTH_URL`/API base URLs in the client env;
   set `CLIENT_URL` here to the exact frontend origin so CORS is exact-match.
6. Verify from a fresh browser: no CORS errors, no 404/500 on any route, reload on a
   private route keeps the session (JWT refetch logic), checkout → webhook → order marked
   paid works end-to-end on production.
7. README: name, purpose, live URL, key features, npm packages (submission requirement).

---

## 12. Risks & dependencies

### 12.1 Risks (and mitigations)

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | **Collection count** exceeded by Better Auth-owned collections | Assignment rule violated (unless approved) | Email verification/forgot-password stay disabled (assignment also forbids them). `jwks` + `verification` are an **approved 8-collection exception** (AGENTS §2, user decision Dec 2026); the boot-time `listCollections()` guard (schema doc §1.2) still fails hard on anything beyond the eight. |
| R2 | Express 5 on `@vercel/node` behaves differently (path-to-regexp, body handling) | Broken routes in prod | No wildcard paths; early smoke test of `/api/*` on a preview deploy before building features; fallback = root `index.js` + `rewrites`. |
| R3 | JWKS endpoint unavailable/misconfigured on the auth server | All auth fails (503/401) | Verified in Phase 2 against the real auth server before any protected feature; documented HS256 shared-secret fallback branch in `verifyToken`. |
| R4 | Stale JWT role/status (role changed or user blocked while token valid) | Wrong access | Per-request DB load in `verifyToken` — DB is authoritative (§6.2 step 5). |
| R5 | Stripe webhook not received in production (wrong URL/secret, retries) | Paid orders stuck `pending` | Read-only status poller for UX + verify secret per environment + Stripe CLI locally + alert on 4xx from webhook; optional manual reconcile (server-side `sessions.retrieve`) as an admin-only repair path. |
| R6 | Duplicate/out-of-order webhook deliveries | Double sales counts | Unique `payment.sessionId` index + conditional atomic update + `$inc` only inside the paid transition. |
| R7 | Client tampering with prices/total | Revenue loss | Server recomputes every amount at checkout; Stripe amount verified against `order.total`. |
| R8 | Vercel body/timeout limits break uploads or AI | Feature fails in prod | Cover images bypass the API (browser → ImgBB); v2 files go direct-to-storage via presigned URLs; 10 s AI timeout with fallback payload. |
| R9 | Private file leakage (public URL, long-lived link) | Piracy | **v2 (§7.6):** private bucket, generated keys, HEAD verification, ≤5 min presigned GET, entitlement re-check, no key in responses. No file storage exists in this version. |
| R10 | Rating/totalSales denormalization drift | Wrong cards/charts | Single writer per counter (review service / webhook), recompute-on-write, startup + periodic consistency spot-check (optional script). |
| R11 | Regex search too slow at scale | Slow Explore page | Status-leading indexes + `explain()` verification; documented text-index upgrade path (§8.2). |
| R12 | Privilege escalation via registration/profile payloads | Rule violated → likely 0 mark | Server-forced `role/status` on create (Better Auth hook), allowlisted updates, role endpoints admin-only (§6.5). |
| R13 | Last admin demoted/blocked | Platform locked out | 409 guard before every admin role/status change on an admin. |
| R14 | AI provider outage/latency/key leak | Broken section, cost | Timeout + fallback to search results, rate limit, env-only key, response never echoes the key, prompt capped (~30 products). |
| R15 | Cross-origin cookie/session confusion | Auth flaky | API auth is **Bearer JWT** (no cookies needed) → CORS single origin + `credentials` not required for API calls. |
| R16 | Assignment-specific: <12 server commits, missing README, live errors | Marks lost | Commit map §13; README + deployment checklist §11/§14 are phase deliverables. |

### 12.2 Dependencies

**External services (must exist before the matching phase):**

| Dependency | Needed for | Ready by |
|---|---|---|
| MongoDB Atlas cluster + `DB_URI` | everything | Phase 1 |
| Next.js client with Better Auth (`admin()+jwt()`, MongoDB adapter) issuing JWTs + JWKS | all protected routes | Phase 2 |
| Stripe account (test keys + webhook secret) | orders/payments | Phase 6 |
| Cloudflare R2 (or S3) bucket + keys, private | product files | **v2** (deferred — not needed for this version) |
| AI provider key (Gemini/OpenAI-compatible) | recommendations | Phase 10 |
| Vercel project(s), frontend live URL | CORS + deployment | Phase 12 |
| Google OAuth credentials (optional) | Google login | optional |

**npm dependencies (server):** `express@^5`, `cors`, `dotenv`, `mongodb@^7`, `stripe@^23`,
`jose@^6`, `express-rate-limit`. Dev tooling optional (ESLint). **No** Better Auth package is
required server-side (verification is JWKS/secret-based via `jose`). For the **v2** storage
phase the user has pre-approved `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` —
installed only after explicit approval (AGENTS.md: never add a dependency unasked).

**Contracts the backend expects from the client:** Bearer JWT via `/token`, cover images
uploaded client-side to ImgBB with the resulting URL sent in product payloads, redirect
URLs for checkout success/cancel, `Authorization` header on every protected call, and
rendering of the standard `{ success, message, data }` envelope.

---

## 13. Implementation order (phases → commits)

Each phase ends green (server boots, endpoints smoke-tested) and maps to descriptive commits
— **≥12 server commits** required by the assignment.

| Phase | Deliverables | Acceptance check | Commit(s) |
|---|---|---|---|
| **0. Scaffold** | `package.json` (ESM, scripts), `.env.example`, `.gitignore`, `docs/` (this plan + schema), folder skeleton | `npm install` + `node --check` on all files | `docs: add backend implementation plan and database schema` |
| **1. Core app** | `config/env.js`, `config/db.js` (connect, collections, indexes, 6-collection guard), `app.js`, `server.js`, `index.js`, health/404/error/CORS, `ensureDatabase`, `ApiResponse/ApiError` | `GET /api/health` OK; unknown route → 404; DB logs connected + collection names | `feat: bootstrap Express 5 ESM app with MongoDB connection, health check and error handling` |
| **2. Auth core** | `verifyToken` (JWKS/EdDSA + DB freshness), `requireRole` + `verifyAdmin/Seller/Buyer`, `GET/PATCH /api/users/me`, `promote-admin` script | Real Better Auth token accepted; bad/expired → 401; wrong role → 403; blocked user → 403; profile allowlist proven | `feat: add Better Auth JWT verification and role-based middleware` + `feat: add user profile endpoints with safe field allowlist` |
| **3. Seller applications** | application submit/status, admin approve/reject, atomic role flip, last-admin guard groundwork | buyer → pending → admin approve → role seller → seller routes now pass | `feat: implement seller application flow with automatic role promotion` |
| **4. Products & moderation** | constants (categories, statuses, sorts), seller CRUD (name, descriptions, category, price, tags, ImgBB cover URL — **no file upload**), admin approve/reject/archive/restore/delete, public detail | new product is `pending`; seller cannot approve; reject reason visible to seller; edit resets status; non-https thumbnail → 400 | `feat: add product management with admin moderation workflow` |
| **5. Query engine** | `queryBuilder`, `pagination`, Explore endpoint suite (featured/trending/recent/by-ids), all schema indexes, `explain()` pass | search+filter+sort+pagination combined returns correct `total/page/totalPages`; IXSCAN verified | `feat: implement server-side search, filtering, sorting and pagination with indexes` |
| **6. Orders & Stripe** | checkout (server pricing), Stripe session, raw webhook (verify + idempotency), status poller, buyer orders endpoints | test-mode checkout → webhook marks paid → `totalSales` bumped; duplicate webhook is a no-op; client prices ignored | `feat: add order checkout with Stripe webhook payment verification` |
| **7. Storage & downloads** *(v2 — deferred)* | `storageService` (presigned PUT/GET via the pre-approved AWS SDK v3 packages), upload-url endpoint, entitlement endpoint, download log | purchased buyer gets ≤5 min URL; non-purchaser 403; bucket stays private | `feat: add private file storage and secure purchase-gated downloads` |
| **8. Reviews** | create/update/delete with eligibility, partial unique index, rating recompute, admin remove+reason, featured reviews | one review per purchase; seller self-review blocked; admin removal keeps reason | `feat: implement verified-purchase reviews with moderation` |
| **9. Dashboards & aggregations** | `statsService` for admin/seller/buyer, seller sales/earnings, admin users/orders/payments/reviews management endpoints | all chart numbers come from aggregations; commission math 10/90; blocked user loses access instantly | `feat: add role dashboard statistics via MongoDB aggregation pipelines` + `feat: add admin management endpoints for users, orders and payments` |
| **10. AI** | `aiService` + endpoint + rate limit + fallback | loading → recommendations on success; graceful message + fallback on provider failure; key never exposed | `feat: integrate AI product recommendations through the backend` |
| **11. Optional features** | Wishlist (embedded), comparison (`by-ids`), coupons (embedded), seller verification, update notes — pick ≥2 | six-collection count unchanged; dedupe/validation enforced | `feat: add wishlist and product comparison (optional features)` etc. |
| **12. Deploy & polish** | `vercel.json`, Vercel env, prod webhook, CORS check, README, hardening pass, commit hygiene | §14 checklist fully green on the live URL | `chore: configure Vercel deployment and production environment` + `docs: write README with setup, features and live links` |

Ordering rationale: auth before everything protected (all later phases ride the middleware);
products before orders (checkout references them); orders before downloads (entitlements come
from paid orders — the downloads themselves are deferred to **v2** with Phase 7); reviews
after orders (eligibility needs purchase history); aggregations after all data writers exist;
AI last among features (needs the product corpus); deployment last but smoke-tested early.

---

## 14. Acceptance / testing checklist (run before submission)

**Functional**

- [ ] Sign-up (password rules: ≥6 chars, 1 upper, 1 lower) → role `buyer`; Google sign-up also `buyer`.
- [ ] Registration/profile payloads cannot set `role`/`status` (try deliberately).
- [ ] Buyer → Become a Seller → admin approves → seller dashboard opens; rejected applicant stays out of seller routes and sees the reason.
- [ ] Seller creates product → `pending` → admin rejects with reason → seller sees reason → edits important field → back to `pending`.
- [ ] Explore: search + category + price + rating + software + all 4 sorts + pagination combined; only approved products returned; empty state data correct.
- [ ] Checkout: totals computed by server (tamper the client payload and confirm no effect) → Stripe test payment → webhook flips order to `paid` → `totalSales` increments.
- [ ] Cover images: client uploads to ImgBB → the product stores the URL; non-https thumbnail → 400. (Downloads: **v2**, §7.6.) Blocked user loses every authenticated route immediately.
- [ ] Reviews: only verified purchasers, one per product, no seller self-review, owner edit/delete, admin remove requires reason.
- [ ] All three dashboards render only real aggregated data (spot-check two numbers by hand against the DB).
- [ ] AI recommendation: loading state, success path, forced provider failure → graceful fallback.
- [ ] Admin: role change, block/unblock, last-admin guard, order/payment search & filters; **no** way to mark an order paid manually.

**Technical**

- [ ] `show collections` → exactly the eight approved: `user, session, account, products, orders, reviews` + Better Auth's `jwks, verification` (nothing beyond).
- [ ] `explain()` spot-checks use indexes for Explore / My Purchases / Seller Sales / admin lists.
- [ ] 401 vs 403 vs 404 vs 409 vs 429 responses use the standard envelope.
- [ ] No secrets in logs, responses, client bundles, or git history (`.env` ignored).
- [ ] Local: `npm run dev` boots, `/api/health` OK, unknown API route → 404 JSON.

**Deployment (assignment-critical)**

- [ ] Live API health check green; no CORS / 404 / 504 from the live frontend.
- [ ] Reloading any private page keeps the logged-in user (JWT refresh works).
- [ ] Production webhook receives and verifies events (Stripe dashboard shows 200s).
- [ ] End-to-end purchase on the live site succeeds.
- [ ] README (name, purpose, live URL, features, packages) pushed; ≥12 descriptive server commits.

---

## 15. Out of scope (explicit)

- Email verification & password reset (forbidden by the assignment until results are out).
- Refunds, payouts/banking, inventory (digital goods, unlimited stock).
- Real bank payout automation (assignment: earnings calculation/reporting only).
- WebSocket/real-time updates, recommendation model training, CDN caching layers.
