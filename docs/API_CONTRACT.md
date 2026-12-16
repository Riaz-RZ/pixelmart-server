# PixelMart — REST API Contract

> Complete REST API contract for the **PixelMart** backend (`pixelmart-server`), derived from
> the approved [`docs/IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) and
> [`docs/DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md).
> Machine-readable version: [`docs/openapi.yaml`](./openapi.yaml) (OpenAPI 3.0.3).
> **Status: design contract only — no endpoints are implemented yet.**

---

## 1. Conventions

### 1.1 Base URLs

| Service | Base URL | Owner |
|---|---|---|
| PixelMart API (this contract) | `https://<api-domain>` — all routes under `/api` | `pixelmart-server` (Express 5, Vercel) |
| Auth server (Better Auth) | `https://<client-domain>` — routes under `/api/auth` | `pixelMart-client` (Next.js) |
| Stripe webhook receiver | `POST https://<api-domain>/api/webhooks/stripe` | `pixelmart-server` |

### 1.2 Envelopes

Every Express endpoint (except the raw Stripe webhook) returns exactly this **success** shape:

```json
{ "success": true, "message": "Products fetched successfully", "data": { } }
```

and this **error** shape:

```json
{ "success": false, "message": "Invalid or expired token", "code": "UNAUTHENTICATED" }
```

| Field | Type | Rules |
|---|---|---|
| `success` | boolean | Always present. |
| `message` | string | Human-readable, safe to display (toast). |
| `data` | any \| omitted | Present on success. On errors only where explicitly documented (AI fallback carries `data`). |
| `code` | string | Machine-readable error code (§4.3). Present on all error responses. |

Better Auth endpoints (`/api/auth/*`) return **Better Auth's native shapes**, not this
envelope — see §6.2.

### 1.3 General rules

- **Methods:** JSON bodies on `POST`/`PATCH`/`PUT` (`Content-Type: application/json`).
- **IDs:** 24-hex Mongo `_id` strings unless noted (the one exception: `GET /api/orders/:id`
  and admin order search also accept `orderNo`, e.g. `PM-7K2Q9F`).
- **Dates:** ISO-8601 UTC strings (`2026-11-21T07:04:00.000Z`).
- **Money:** numbers in USD with 2-decimal precision (`19`, `17.1`). `currency` is `usd`.
- **Auth header:** `Authorization: Bearer <JWT>` (§2).
- **CORS:** single origin from `CLIENT_URL`; credentials not required (Bearer-token API).
- **Unknown fields** in request bodies are ignored (never mass-assigned).

---

## 2. Authentication & verification

### 2.1 Token lifecycle (Better Auth → Express)

1. Client registers/signs in through **Better Auth** on the Next.js app
   (email/password with rule **≥6 chars, 1 uppercase, 1 lowercase**; Google social sign-in;
   email verification & password reset intentionally **not implemented**).
   New users are created with `role: "buyer"`, `status: "active"` (server-forced).
2. Client fetches a JWT: `GET /api/auth/token` → `{ "token": "<jwt>" }` (jwt() plugin),
   caches it with its `exp`, refreshes before expiry.
3. Client calls the PixelMart API with `Authorization: Bearer <jwt>`.
4. **Express verifies** (`verifyToken` middleware), in order:
   1. Missing/malformed header → `401 UNAUTHENTICATED`.
   2. Signature verified **offline** against Better Auth's JWKS
      (`GET {BETTER_AUTH_URL}/api/auth/jwks`, `jose.createRemoteJWKSet`, `algorithms: ["EdDSA"]`),
      cached in memory; `exp` checked by `jwtVerify`.
      *Fallback:* symmetric `HS256` verification with the shared `BETTER_AUTH_SECRET`
      if the auth server does not expose JWKS.
   3. Claims validated: `sub` (user id), `email` (string), `role ∈ {buyer, seller, admin}`.
      Missing/unknown role claim → `401`.
   4. **Freshness load:** the `user` document is read by `_id` —
      - user missing → `401` (deleted account);
      - `status === "blocked"` → `403 ACCOUNT_BLOCKED` (effective immediately, even with a
        still-valid token);
      - **DB `role` overrides the JWT role claim** (role changes / approvals apply on the
        next request).
   5. `req.user = { id, email, name, role, status }` — identity never comes from the client.
5. JWKS unreachable → `503 SERVICE_UNAVAILABLE` (auth infrastructure down, not client's fault).

### 2.2 Status code semantics for auth failures

| Situation | Status | `code` |
|---|---|---|
| No `Authorization` header / malformed | 401 | `UNAUTHENTICATED` |
| Bad signature, expired token, unknown role claim | 401 | `UNAUTHENTICATED` |
| Valid token, user deleted | 401 | `UNAUTHENTICATED` |
| Valid token, account blocked | 403 | `ACCOUNT_BLOCKED` |
| Valid token, insufficient role | 403 | `FORBIDDEN` |
| JWKS / DB unreachable | 503 | `SERVICE_UNAVAILABLE` |

Clients respond to any `401` by clearing the cached token, refetching it, and retrying once
(expired-session handling); `403 ACCOUNT_BLOCKED` surfaces a "contact support" message.

### 2.3 Better Auth endpoints (integration reference — external to this service)

| Method | Path | Request body / notes | Response |
|---|---|---|---|
| POST | `/api/auth/sign-up/email` | `{ name, email, password }` (password rule §2.1) | Better Auth native (`{ token?, user }`); role forced to `buyer` |
| POST | `/api/auth/sign-in/email` | `{ email, password }` | Better Auth native |
| POST | `/api/auth/sign-in/social` | `{ provider: "google", callbackURL? }` | Better Auth native; role forced to `buyer` |
| POST | `/api/auth/sign-out` | session cookie | Better Auth native |
| GET | `/api/auth/token` | session cookie | `{ token: string }` (JWT used by this API) |
| GET | `/api/auth/get-session` | session cookie | session object or `null` |
| GET | `/api/auth/jwks` | — | JWKS document consumed by `verifyToken` |

---

## 3. Authorization model & ownership rules

### 3.1 Roles

| Role | Granted by | Can |
|---|---|---|
| `buyer` | Registration (default, all providers) | Browse/purchase/download/review, submit seller application, manage own profile/wishlist |
| `seller` | Admin approval of a seller application (role flips atomically) | Everything buyer can **plus** manage own products, sales/earnings/reviews-of-own-products |
| `admin` | One-time `promote-admin` script (never self-service) | Full platform management; **cannot** mark orders paid manually |

Middleware order on protected routes: `verifyToken → requireRole(...) → controller →
service ownership check`.

### 3.2 Global invariants (enforced server-side, all roles)

- `role`, `status`, `email` are never writable by the authenticated user (profile allowlist:
  `name, phone, bio, image`).
- Blocked users fail `verifyToken` on **every** protected request immediately.
- The last active admin cannot be demoted or blocked (`409 CONFLICT`).
- Sellers can never approve products or applications (those routes are `admin`-only).
- Order payment status can only be set by Stripe webhook/server verification — no endpoint
  exists to mark an order paid.

### 3.3 Ownership rules

| Resource | Owner field | Read | Update | Delete |
|---|---|---|---|---|
| Product | `sellerId` | Public when `approved`; owner & admin always | Owner (allowlist; important edits → `pending`) or admin (moderation) | Owner (archive/delete rules) or admin |
| Order | `buyerId` | Owner or admin | — (status only via webhook) | — |
| Review | `buyerId` (author) | Public when `active`; author/admin/seller(product) | Author only | Author (hard) / admin (soft remove + reason) |
| Seller application | `user._id` | Submitter (own) or admin | Admin (approve/reject) | — |
| Profile / wishlist / cart | `user._id` | Own only | Own only (allowlist) | Own only |
| Digital file | product's seller for upload; **paid buyers** for download | — | — | — |

### 3.4 Denial status decision table

| Situation | Status |
|---|---|
| Unauthenticated / invalid / expired token | 401 |
| Blocked account | 403 `ACCOUNT_BLOCKED` |
| Right role missing | 403 `FORBIDDEN` |
| Wrong owner of a **publicly known** resource (product, review) | 403 `FORBIDDEN` |
| Wrong owner of a **private** resource (someone else's order) | 404 `NOT_FOUND` (prevents id enumeration) |
| Resource missing, or not visible to this caller (e.g. non-approved product to public) | 404 `NOT_FOUND` |
| Business-rule conflict (duplicate review, pending application, last admin) | 409 `CONFLICT` |

---

## 4. Common components

### 4.1 Pagination

**Query parameters (all list endpoints):**

| Param | Type | Default | Bounds |
|---|---|---|---|
| `page` | integer | `1` | ≥ 1 |
| `limit` | integer | `12` | 1–50 (section endpoints use their own defaults) |

**Response (inside `data`):**

```json
"pagination": { "total": 128, "page": 2, "limit": 12, "totalPages": 11 }
```

`totalPages = ceil(total / limit)` (0 when `total = 0`). Pagination composes with search,
filters and sorting — `total` always reflects the filtered count.

### 4.2 List responses

A paginated list returns its **entity-named array** plus `pagination`:

```json
{ "success": true, "message": "…", "data": { "products": [ ], "pagination": { } } }
```

Entity keys by endpoint family: `products`, `orders`, `users`, `reviews`, `payments`,
`applications`, `sales`, `history`, `coupons`, `sellers`, `categories`.
Fixed-size section endpoints (featured/trending/recent/by-ids/wishlist) return
`data: { "<entity>": [ ] }` **without** `pagination`.

### 4.3 Error catalog

| Status | `code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Missing/invalid field, bad enum, wrong type, price/rating bounds, oversized body, invalid regex-bearing `q` after sanitization check |
| 401 | `UNAUTHENTICATED` | Missing/invalid/expired token, deleted user (§2.2) |
| 403 | `FORBIDDEN` | Insufficient role or ownership (§3.4) |
| 403 | `ACCOUNT_BLOCKED` | `user.status = "blocked"` |
| 404 | `NOT_FOUND` | Resource missing or invisible to caller |
| 409 | `CONFLICT` | Duplicate active review; application already `pending`; last-admin guard; already-purchased review edge cases |
| 429 | `RATE_LIMITED` | Rate limiter tripped (§4.4); includes `Retry-After` header |
| 500 | `INTERNAL_ERROR` | Unexpected server fault (message never leaks internals) |
| 502 | `AI_UPSTREAM_ERROR` | AI provider failure — **carries fallback `data`** (§6.16) |
| 503 | `SERVICE_UNAVAILABLE` | DB or JWKS unreachable |

### 4.4 Rate limits

| Scope | Limit | Applies to |
|---|---|---|
| AI recommendations | 10 requests / 5 min / IP | `POST /api/ai/recommendations` |
| Checkout | 20 requests / 5 min / user | `POST /api/orders/checkout` |
| General API | 300 requests / 15 min / IP | everything else (soft protection) |
| Stripe webhook | none (signature-gated) | `POST /api/webhooks/stripe` |

### 4.5 Shared validation rules

| Field | Rule |
|---|---|
| `q` (search) | trimmed, 2–100 chars, regex metacharacters escaped server-side |
| `category` | one of: `website-templates, ui-kits, source-code, graphics, illustrations, e-books, presentations, icons, fonts, photos, other` |
| `fileType` | one of: `zip, pdf, psd, ai, fig, sketch, svg, epub, pptx, docx, mp4, other` |
| `sort` | one of: `price_asc, price_desc, newest, best_selling, rating` (default `newest`) |
| `rating` / `minRating` | integer 1–5 |
| `regularPrice` | number 0–9999 |
| `discountPrice` | number, must be `< regularPrice` when present |
| `tags` | 1–10 entries, each 1–30 chars |
| `password` | ≥6 chars, ≥1 uppercase, ≥1 lowercase (auth server) |
| `reason` (reject/moderation) | required, 5–500 chars |
| `couponCode` | 1–40 chars, uppercased before lookup |

---

## 5. Resource schemas (shapes referenced by §6)

> All examples show the **response projection**; fields marked *admin-only* are stripped for
> other roles. `file.key`, password hashes, session/JWT material and raw gateway payloads are
> **never** returned by any endpoint.

### 5.1 `User`

```json
{
  "_id": "675f0c1a2b3c4d5e6f7a8b9c",
  "name": "Rafi Ahmed",
  "email": "rafi@example.com",
  "role": "seller",
  "status": "active",
  "image": "https://i.ibb.co/xxxx/avatar.png",
  "phone": "+8801700000000",
  "bio": "UI kit author.",
  "storeName": "Rafi Designs",
  "storeDescription": "Pixel-perfect UI kits.",
  "createdAt": "2026-11-01T08:00:00.000Z",
  "updatedAt": "2026-11-03T12:00:00.000Z"
}
```

### 5.2 `Product`

```json
{
  "_id": "675f11aa2b3c4d5e6f7a8b9c",
  "sellerId": "675f0c1a2b3c4d5e6f7a8b9c",
  "sellerName": "Rafi Designs",
  "name": "Nebula Dashboard UI Kit",
  "category": "ui-kits",
  "software": "Figma",
  "shortDescription": "60+ dark-mode dashboard screens.",
  "fullDescription": "Complete Figma source…",
  "thumbnail": "https://i.ibb.co/xxxx/thumb.png",
  "previewImages": ["https://i.ibb.co/xxxx/p1.png"],
  "regularPrice": 29,
  "discountPrice": 19,
  "effectivePrice": 19,
  "fileType": "zip",
  "fileSize": "24.5 MB",
  "tags": ["dashboard", "figma", "dark mode"],
  "rating": { "avg": 4.7, "count": 12 },
  "totalSales": 47,
  "status": "approved",
  "createdAt": "2026-11-05T10:00:00.000Z",
  "updatedAt": "2026-11-20T14:30:00.000Z"
}
```

Additional fields by audience:

| Audience | Extra fields |
|---|---|
| Owner (seller) / admin | `rejectionReason`, `reviewedAt`, `file: { mimeType, sizeBytes, originalName }` (never `file.key`), `versions[]` |
| Admin | `rejectionReason`, `reviewedBy` |

### 5.3 `Order`

```json
{
  "_id": "675f20bb2b3c4d5e6f7a8b9c",
  "orderNo": "PM-7K2Q9F",
  "buyerId": "675f01aa2b3c4d5e6f7a8b9c",
  "buyerName": "Nusrat Jahan",
  "buyerEmail": "nusrat@example.com",
  "items": [
    {
      "productId": "675f11aa2b3c4d5e6f7a8b9c",
      "title": "Nebula Dashboard UI Kit",
      "thumbnail": "https://i.ibb.co/xxxx/thumb.png",
      "category": "ui-kits",
      "fileType": "zip",
      "sellerId": "675f0c1a2b3c4d5e6f7a8b9c",
      "sellerName": "Rafi Designs",
      "unitPrice": 29,
      "unitPricePaid": 19,
      "quantity": 1,
      "commissionAmount": 1.9,
      "netAmount": 17.1,
      "downloads": { "count": 2, "lastAt": "2026-11-21T07:10:00.000Z" }
    }
  ],
  "subtotal": 19,
  "discountTotal": 0,
  "total": 19,
  "currency": "usd",
  "status": "paid",
  "payment": {
    "gateway": "stripe",
    "status": "paid",
    "amount": 19,
    "currency": "usd",
    "transactionId": "pi_1Qxyz",
    "validatedAt": "2026-11-21T07:05:00.000Z",
    "failureReason": ""
  },
  "createdAt": "2026-11-21T07:04:00.000Z",
  "updatedAt": "2026-11-21T07:05:00.000Z"
}
```

| Audience | Extra / notes |
|---|---|
| Buyer | Own order only; `buyerId/buyerName/buyerEmail` present (own data) |
| Admin | Any order; buyer fields included |
| Seller | Only via `/api/seller/sales` projection (item-level, no buyer PII beyond orderNo/date) |

`status`: `pending → paid | failed | cancelled`.
`payment.status`: `pending → paid | failed | refunded` (only webhook/server verification
writes `paid`).

### 5.4 `Review`

```json
{
  "_id": "675f30cc2b3c4d5e6f7a8b9c",
  "productId": "675f11aa2b3c4d5e6f7a8b9c",
  "productTitle": "Nebula Dashboard UI Kit",
  "buyerId": "675f01aa2b3c4d5e6f7a8b9c",
  "buyerName": "Nusrat Jahan",
  "buyerImage": "https://i.ibb.co/xxxx/u.png",
  "orderId": "675f20bb2b3c4d5e6f7a8b9c",
  "rating": 5,
  "comment": "Clean components, exactly as described.",
  "status": "active",
  "createdAt": "2026-11-22T09:00:00.000Z",
  "updatedAt": "2026-11-22T09:00:00.000Z"
}
```

| Audience | Extra / notes |
|---|---|
| Public | `buyerId`, `orderId` stripped |
| Author | own `orderId` included |
| Admin | + `removalReason`, `removedAt`, `buyerId`, `orderId` |
| Seller (own products) | + `buyerId` for support; **no** edit/delete rights |

### 5.5 `SellerApplication`

```json
{
  "userId": "675f01aa2b3c4d5e6f7a8b9c",
  "user": { "name": "Rafi Ahmed", "email": "rafi@example.com", "image": "…" },
  "status": "pending",
  "storeName": "Rafi Designs",
  "storeDescription": "Pixel-perfect UI kits.",
  "website": "https://rafidesigns.example",
  "motivation": "I sell templates already…",
  "submittedAt": "2026-11-02T09:15:00.000Z",
  "reviewedAt": null,
  "rejectionReason": null
}
```

`user` object is included for admin views; submitter view omits it (it is themselves).

### 5.6 `Category`

```json
{ "value": "ui-kits", "label": "UI Kits" }
```

### 5.7 `CartItem` (cart representation)

```json
{ "productId": "675f11aa2b3c4d5e6f7a8b9c", "quantity": 1 }
```

The cart is **client-held by default** (localStorage) — see §6.5. Server never trusts
`price`/`title` fields on cart items; everything is re-read from `products` at checkout.

### 5.8 Dashboard statistics blocks

```json
{
  "overview": { "totalPurchases": 5, "totalSpent": 84.5, "downloadableProducts": 5, "totalReviews": 3 },
  "recentPurchases": [ { "orderNo": "PM-7K2Q9F", "createdAt": "…", "total": 19, "paymentStatus": "paid", "orderStatus": "paid", "itemCount": 1 } ],
  "recentDownloads": [ { "productId": "…", "title": "…", "thumbnail": "…", "lastAt": "…" } ]
}
```

```json
{
  "overview": { "totalProducts": 12, "approved": 8, "pending": 3, "rejected": 1, "totalSales": 47, "grossEarnings": 893, "commission": 89.3, "netEarnings": 803.7, "averageRating": 4.7 },
  "monthlySales": [ { "month": "2026-11", "units": 12, "gross": 228, "net": 205.2 } ],
  "bestSellers": [ { "productId": "…", "title": "…", "thumbnail": "…", "totalSales": 30 } ]
}
```

```json
{
  "totals": { "users": 120, "sellers": 30, "buyers": 89, "admins": 1, "products": 210, "pendingApprovals": 7, "orders": 340, "verifiedRevenue": 4210.5 },
  "monthlySales": [ { "month": "2026-11", "orders": 42, "revenue": 610.25 } ],
  "monthlyRegistrations": [ { "month": "2026-11", "count": 18 } ],
  "categoryDistribution": [ { "category": "ui-kits", "count": 45 } ]
}
```

All values are computed live via aggregation pipelines (no hardcoded/dummy data).

---

## 6. Endpoint reference

Legend — **Access:** `Public` · `Auth` (any active user) · `Buyer` / `Seller` / `Admin`
(`verifyToken` + `requireRole`); “+owner” adds a per-resource ownership check (§3.3).

### 6.1 Health

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/health` | Public | Liveness probe |

- **Query:** none
- **Body:** none
- **Response `data`:** `{ "status": "OK" }` (no DB/secret details)
- **Errors:** none (503 not used here; DB state is checked by `ensureDatabase` on data routes)

### 6.2 Authentication (served by the Next.js auth server — external)

See §2.3 for the full table. Contract notes:

- `POST /api/auth/sign-up/email` — **Body:** `{ name, email, password }` (password rule §4.5).
  Response: Better Auth native; server forces `role=buyer`, `status=active`.
- `POST /api/auth/sign-in/email` — **Body:** `{ email, password }`.
- `POST /api/auth/sign-in/social` — **Body:** `{ provider: "google", callbackURL? }`.
- `POST /api/auth/sign-out` — invalidates the session cookie.
- `GET /api/auth/token` — **Response:** `{ "token": "<jwt>" }`; `401` when no valid session.
- `GET /api/auth/get-session` — session object or `null`.
- `GET /api/auth/jwks` — JWKS consumed by `verifyToken` (§2.1).

### 6.3 Users & profile

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/users/me` | Auth | Current user profile |
| `PATCH /api/users/me` | Auth | Update allowlisted profile fields |
| `GET /api/users/me/stats` | Buyer | Buyer dashboard overview (§5.8a) |

**`GET /api/users/me`**
- **Query/Body:** none
- **Response `data`:** `{ "user": User }`
- **Errors:** 401

**`PATCH /api/users/me`**
- **Body (all optional):** `{ name?: string(1–120), phone?: string(0–30), bio?: string(0–500), image?: string(url, ≤500) }`
  — `role`, `status`, `email`, `storeName`… are silently dropped if sent.
- **Response `data`:** `{ "user": User }`
- **Errors:** 400, 401

**`GET /api/users/me/stats`**
- **Response `data`:** buyer stats block (§5.8)
- **Errors:** 401, 403 (`ACCOUNT_BLOCKED`), 503

### 6.4 Wishlist (optional feature, embedded in `user`)

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/users/me/wishlist` | Buyer | List wished approved products |
| `POST /api/users/me/wishlist` | Buyer | Add product (idempotent) |
| `DELETE /api/users/me/wishlist/{productId}` | Buyer | Remove product |

- **Body (POST):** `{ productId: id }` — 404 if product missing/not approved; `$addToSet`
  semantics → duplicates are a no-op success.
- **Response:** `data: { "products": ProductSummary[] }` (GET) ·
  `data: { "productIds": id[] }` (POST/DELETE)
- **Errors:** 400, 401, 403, 404

### 6.5 Cart

The baseline design keeps the **cart client-side** (localStorage): the API contract for a
cart is the `CartItem` schema (§5.7) plus the checkout submission (§6.10) — the server
recomputes all prices from `products` and never accepts client totals.

Optional persisted-cart endpoints (available if the client opts into server-side cart; data
embedded in `user.cart`, **no extra collection**):

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/users/me/cart` | Auth | Current cart |
| `PUT /api/users/me/cart` | Auth | Replace entire cart (1–20 items) |
| `DELETE /api/users/me/cart/{productId}` | Auth | Remove one item |

- **Body (PUT):** `{ items: CartItem[] }` — `productId` validated against approved products,
  quantity clamped 1–5; server stores only `{ productId, quantity, addedAt }`.
- **Response:** `data: { "items": CartItem[], "updatedAt": ISODate }`
- **Errors:** 400, 401, 403, 404 (unknown product)

### 6.6 Seller applications

| Endpoint | Access | Purpose |
|---|---|---|
| `POST /api/seller-applications` | Buyer | Submit / re-submit application |
| `GET /api/seller-applications/me` | Auth | Own application status |

**`POST /api/seller-applications`**
- **Body:** `{ storeName: string(3–80), storeDescription: string(10–1000), website?: string(url), motivation?: string(0–1000) }`
- **Response `data`:** `{ "application": SellerApplication }` (`status: "pending"`)
- **Errors:** 400, 401, 403 (role not buyer), **409** (application already `pending`;
  sellers may not re-apply)

**`GET /api/seller-applications/me`**
- **Response `data`:** `{ "application": SellerApplication | { "status": "none" } }`
- **Errors:** 401

### 6.7 Categories

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/categories` | Public | Category dropdown/filter source |

- **Response `data`:** `{ "categories": Category[] }` (constant list from server config;
  values match the §4.5 enum)
- **Errors:** none (static)

### 6.8 Products (public catalog)

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/products` | Public | Search / filter / sort / paginate |
| `GET /api/products/featured` | Public | Home featured section (fixed 6) |
| `GET /api/products/trending` | Public | By `totalSales` |
| `GET /api/products/recent` | Public | By `createdAt` |
| `GET /api/products/by-ids` | Public | Product comparison (≤3 ids) |
| `GET /api/products/{id}` | Public | Product detail (approved only) |
| `GET /api/products/{id}/reviews` | Public | Reviews for detail page |

**`GET /api/products`** — the Challenge-1 endpoint; all params compose in one query.

| Query | Type | Notes |
|---|---|---|
| `q` | string | 2–100; matches name, shortDescription, tags, sellerName, software (case-insensitive, escaped) |
| `category` | enum | §4.5 |
| `minPrice`, `maxPrice` | number ≥ 0 | applied to `effectivePrice` |
| `minRating` | int 1–5 | applied to `rating.avg` |
| `fileType` | enum | §4.5 |
| `software` | string | exact match |
| `sort` | enum | `price_asc \| price_desc \| newest \| best_selling \| rating` (default `newest`) |
| `page`, `limit` | int | §4.1 |

- **Response `data`:** `{ "products": ProductSummary[], "pagination": Pagination }` —
  only `status: "approved"` products
- **Errors:** 400 (invalid enum/param), 503

**`GET /api/products/featured`** — no params; `data: { "products": ProductSummary[] }`
(6 approved, newest first).

**`GET /api/products/trending`**, **`GET /api/products/recent`**
- **Query:** `limit` (int, default 8, max 20)
- **Response:** `data: { "products": ProductSummary[] }`

**`GET /api/products/by-ids`**
- **Query:** `ids` — comma-separated, 1–3 valid ids
- **Response:** `data: { "products": ProductSummary[] }` (approved only, request order kept)
- **Errors:** 400 (0 or >3 ids), 404 not used (missing ids silently omitted)

**`GET /api/products/{id}`**
- **Path:** `id` (24-hex)
- **Response `data`:** `{ "product": Product }` (full public projection)
- **Errors:** 404 (missing **or not approved**)

**`GET /api/products/{id}/reviews`**
- **Query:** `page`, `limit` (default 10), `sort` ∈ `newest | oldest | rating_desc` (default `newest`)
- **Response `data`:** `{ "reviews": Review[] (public projection), "pagination": Pagination }`
- **Errors:** 404 (product not approved/missing)

### 6.9 Sellers (public)

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/sellers/{id}` | Public | Store profile + approved listings |
| `GET /api/sellers/featured` | Public | Featured creators (home) |

**`GET /api/sellers/{id}`**
- **Query:** `page`, `limit` (default 12) for the product list
- **Response `data`:** `{ "seller": { "_id", "name", "storeName", "storeDescription", "image", "bio", "productCount", "averageRating" }, "products": ProductSummary[], "pagination": Pagination }`
- **Errors:** 404 (missing user or not a seller)

**`GET /api/sellers/featured`**
- **Query:** `limit` (default 6, max 12)
- **Response `data`:** `{ "sellers": [ { "_id", "name", "storeName", "image", "productCount" } ] }`

### 6.10 Orders & checkout

| Endpoint | Access | Purpose |
|---|---|---|
| `POST /api/orders/checkout` | Buyer | Create order + Stripe Checkout Session |
| `GET /api/orders` | Buyer | Own purchases (paginated) |
| `GET /api/orders/{id}` | Buyer + owner | Order detail / transaction info |

**`POST /api/orders/checkout`** — all money computed server-side.

- **Body:**
  ```json
  {
    "items": [ { "productId": "…", "quantity": 1 } ],
    "couponCode": "SAVE10"
  }
  ```
  `items` 1–20; `quantity` 1–5 (default 1); `couponCode` optional (validated only when the
  optional coupon feature is enabled).
- **Server behavior:** load each product (must exist and be `approved`), compute
  `unitPricePaid = effectivePrice`, apply 10%/90% commission split, sum
  `subtotal/discountTotal/total`, insert order (`status: pending`, `payment.status: pending`),
  create Stripe Checkout Session with `metadata.orderId` and server-computed line items.
- **Response `data`:**
  ```json
  {
    "order": { "_id": "…", "orderNo": "PM-7K2Q9F", "status": "pending", "subtotal": 19, "discountTotal": 0, "total": 19, "currency": "usd", "createdAt": "…" },
    "checkout": { "url": "https://checkout.stripe.com/c/pay/cs_…" }
  }
  ```
- **Errors:** 400 (empty cart, unknown/unapproved product, bad price data), 401, 403,
  429, 500 (Stripe init), 503

**`GET /api/orders`**
- **Query:** `page`, `limit` (default 10), `status` ∈ `pending | paid | failed | cancelled`
- **Response `data`:** `{ "orders": Order[], "pagination": Pagination }` (own only)
- **Errors:** 401, 403

**`GET /api/orders/{id}`**
- **Path:** `id` = `_id` **or** `orderNo` (`PM-…`)
- **Response `data`:** `{ "order": Order }`
- **Errors:** 401, **404** when the order belongs to someone else (§3.4), 404 missing

### 6.11 Payments & webhook

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/payments/status` | Public | Success-page poller (read-only) |
| `POST /api/webhooks/stripe` | Public (signature) | Payment source of truth |

**`GET /api/payments/status`**
- **Query:** `sessionId` (required, Stripe `cs_…`)
- **Response `data`:** `{ "recorded": boolean }` — `true` once the webhook stored the payment.
  Deliberately returns a boolean only (no order details, no writes).
- **Errors:** 400 (missing param)

**`POST /api/webhooks/stripe`** — *not envelope-shaped* (raw JSON expected by Stripe).
- **Headers:** `stripe-signature` (required)
- **Body:** raw Stripe event (`checkout.session.completed`, `checkout.session.expired`, …)
- **Verification:** `stripe.webhooks.constructEvent(rawBody, signature, STRIPE_WEBHOOK_SECRET)`
  on the **unparsed** body (`express.raw` mounted before `express.json`).
- **Behavior:** only `checkout.session.completed` with `payment_status: "paid"` transitions
  the order — amount/currency verified against `order.total`, then atomic idempotent update
  (unique `payment.sessionId`); duplicates/no-ops still return 200.
- **Response:** `200 { "received": true }` (handled *and* ignored event types);
  `400 { "received": false, "error": "Invalid webhook signature" }` on bad signature.
- **Retries:** Stripe retries non-2xx; every write path is idempotent.

### 6.12 Downloads

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/downloads/{productId}` | Buyer + purchased | Mint short-lived file URL |

- **Path:** `productId` (24-hex)
- **Server checks:** active user → paid order (`status=paid`, `payment.status=paid`)
  containing the product → product still has `file.key`.
- **Response `data`:**
  ```json
  { "url": "https://storage…/products/…?X-Amz-Expires=300&…", "expiresAt": "2026-11-21T08:00:00.000Z", "fileName": "nebula-ui-kit.zip", "fileSize": "24.5 MB" }
  ```
  URL TTL ≤ 5 minutes; response includes `Content-Disposition` via signed params;
  `items[].downloads` counter updated (`count`, `lastAt`).
- **Errors:** 401, **403** (not purchased / not paid), 404 (product or file gone), 503
- **Never returned:** `file.key` or any permanent/public URL.

### 6.13 Reviews

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/reviews/featured` | Public | Home customer-reviews section |
| `GET /api/reviews/me` | Buyer | Own reviews (dashboard) |
| `POST /api/reviews` | Buyer | Submit review (verified purchase) |
| `PATCH /api/reviews/{id}` | Buyer + author | Update own review |
| `DELETE /api/reviews/{id}` | Buyer + author | Delete own review |

**`GET /api/reviews/featured`**
- **Query:** `limit` (default 8, min 4) — client renders ≥4
- **Response `data`:** `{ "reviews": Review[] (public projection) }`

**`GET /api/reviews/me`**
- **Query:** `page`, `limit` (default 10)
- **Response `data`:** `{ "reviews": Review[], "pagination": Pagination }`

**`POST /api/reviews`**
- **Body:** `{ productId: id, rating: int 1–5, comment: string(2–1000) }`
- **Eligibility (all server-side):** product `approved`; requester ≠ product owner
  (sellers can't review own products); a paid order for requester contains the product;
  no existing **active** review for (product, buyer).
- **Side effects:** insert review → recompute `products.rating {avg,count}`.
- **Response `data`:** `{ "review": Review, "productRating": { "avg": 4.7, "count": 13 } }`
- **Errors:** 400, 401, **403** (not purchased / own product / not buyer), **409** (already
  reviewed), 404 (product)

**`PATCH /api/reviews/{id}`** — **Body:** `{ rating?: 1–5, comment?: 2–1000 }` (≥1 field);
recomputes product rating. **Response:** `data: { "review": Review }`.
**Errors:** 400, 401, **403** (not author), 404.

**`DELETE /api/reviews/{id}`** — **Response:** `data: { "deleted": true }` (recomputes rating).
**Errors:** 401, 403, 404.

### 6.14 Seller dashboard

| Endpoint | Access | Purpose |
|---|---|---|
| `POST /api/seller/products/upload-url` | Seller | Presigned direct upload (private file) |
| `GET /api/seller/products` | Seller | Own products (all statuses) |
| `POST /api/seller/products` | Seller | Create product (`pending`) |
| `GET /api/seller/products/{id}` | Seller + owner | Own product detail |
| `PATCH /api/seller/products/{id}` | Seller + owner | Update (important edits → `pending`) |
| `DELETE /api/seller/products/{id}` | Seller + owner | Archive (if sold) or delete |
| `PATCH /api/seller/products/{id}/versions` | Seller + owner | Publish update note (optional) |
| `GET /api/seller/sales` | Seller | Sales table (own items, paid orders) |
| `GET /api/seller/earnings` | Seller | Gross / commission / net + history |
| `GET /api/seller/stats` | Seller | Dashboard overview (§5.8b) |
| `GET /api/seller/reviews` | Seller | Reviews on own products (read-only) |
| `PATCH /api/seller/profile` | Seller | Store/profile settings |

**`POST /api/seller/products/upload-url`**
- **Body:** `{ fileName: string(1–200, no path segments), mimeType: string, sizeBytes: int 1–MAX_FILE_SIZE (524288000) }`
- **Response `data`:**
  ```json
  { "key": "products/<sellerId>/<newProductId>/<uuid>.zip", "method": "PUT", "uploadUrl": "https://storage…/…?X-Amz-Expires=600…", "expiresAt": "…", "headers": { "Content-Type": "application/zip" } }
  ```
  Conditions: content-length range + content-type; bucket private.
- **Errors:** 400 (type/size not allowed), 401, 403, 429, 500 (storage config)

**`GET /api/seller/products`**
- **Query:** `status` ∈ `pending | approved | rejected | archived`, `q` (own products only),
  `sort` ∈ `newest | price_asc | price_desc | best_selling | rating` (default `newest`),
  `page`, `limit` (default 10)
- **Response `data`:** `{ "products": Product[] (owner projection incl. status, rejectionReason, sales, rating), "pagination": Pagination }`
- **Errors:** 401, 403, 503

**`POST /api/seller/products`**
- **Body:**
  ```json
  {
    "name": "…(3–120)",
    "category": "ui-kits",
    "software": "Figma",
    "shortDescription": "…(10–300)",
    "fullDescription": "…(20–5000)",
    "thumbnail": "https://…",
    "previewImages": ["https://…"],
    "file": { "key": "products/…/….zip", "mimeType": "application/zip", "sizeBytes": 25697412, "originalName": "nebula.zip" },
    "fileType": "zip",
    "fileSize": "24.5 MB",
    "regularPrice": 29,
    "discountPrice": 19,
    "tags": ["dashboard", "figma"],
    "fileType": "zip"
  }
  ```
  Server HEAD-verifies the object at `file.key` (exists, size, mime match) before saving;
  computes `effectivePrice`; denormalizes `sellerName`; forces `status: "pending"`.
- **Response `data`:** `{ "product": Product }`
- **Errors:** 400 (validation / file missing or mismatched), 401, 403, 404 (key object not found → 400)

**`PATCH /api/seller/products/{id}`**
- **Body:** any subset of the create body **except** `file` re-attach rules; allowlisted
  fields only. Important fields (`name, category, regularPrice, discountPrice,
  shortDescription, fullDescription, tags, fileType, file, software`) → `status` resets to
  `pending` and `rejectionReason` clears (response reflects new status).
- **Response `data`:** `{ "product": Product }` (owner projection)
- **Errors:** 400, 401, **403** (not owner), 404

**`DELETE /api/seller/products/{id}`**
- **Behavior:** `totalSales > 0` → archive (`status: "archived"`, history preserved);
  `totalSales = 0` → hard delete.
- **Response `data`:** `{ "product": Product }` when archived · `{ "deleted": true }` when removed
- **Errors:** 401, 403, 404

**`PATCH /api/seller/products/{id}/versions`** (optional feature)
- **Body:** `{ note: string(10–500) }` → appends `{ version: n+1, note, at }`
- **Response `data`:** `{ "product": Product }` · Errors: 400, 401, 403, 404

**`GET /api/seller/sales`**
- **Query:** `page`, `limit` (default 10), `from`, `to` (ISO dates, optional)
- **Response `data`:**
  ```json
  { "sales": [ { "orderNo": "PM-7K2Q9F", "productId": "…", "title": "…", "thumbnail": "…", "purchasedAt": "…", "quantity": 1, "gross": 19, "commission": 1.9, "net": 17.1 } ], "pagination": { } }
  ```
  Only `payment.status: "paid"` orders; only the caller's `items[]`.
- **Errors:** 400 (bad dates), 401, 403, 503

**`GET /api/seller/earnings`**
- **Query:** `page`, `limit` (default 10), `from`, `to`
- **Response `data`:**
  ```json
  { "summary": { "grossSales": 893, "commission": 89.3, "netEarnings": 803.7, "currency": "usd", "paidItems": 47 }, "history": [ { "orderNo": "…", "date": "…", "productId": "…", "title": "…", "gross": 19, "commission": 1.9, "net": 17.1 } ], "pagination": { } }
  ```
  Commission = 10%, net = 90% (constants; snapshots already stored per item).
- **Errors:** 401, 403, 503

**`GET /api/seller/stats`** — **Response `data`:** seller stats block (§5.8b).
**Errors:** 401, 403, 503.

**`GET /api/seller/reviews`**
- **Query:** `productId` (own products only), `rating` (1–5), `page`, `limit` (default 10)
- **Response `data`:** `{ "reviews": Review[], "pagination": Pagination }` — read-only;
  no mutation rights.
- **Errors:** 400, 401, 403, 404 (product not owned)

**`PATCH /api/seller/profile`**
- **Body (all optional):** `{ storeName?: 3–80, storeDescription?: 10–1000, phone?, bio?, image? }`
- **Side effects:** `storeName` change backfills `sellerName` on the seller's products.
- **Response `data`:** `{ "user": User }` · Errors: 400, 401, 403

### 6.15 Admin dashboard & management

Every endpoint below: `verifyToken + requireRole('admin')` (`verifyAdmin`).

**Statistics**

| Endpoint | Query | Response `data` |
|---|---|---|
| `GET /api/admin/stats` | — | admin stats block (§5.8c) |

Errors: 401, 403, 503.

**Users** — `/api/admin/users`

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /api/admin/users` | Query: `q` (name/email), `role`, `status`, `page`, `limit` (default 10) | `{ "users": User[] (list projection: _id, name, email, role, status, image, createdAt), "pagination" }` |
| `GET /api/admin/users/{id}` | — | `{ "user": User }` (incl. application info) |
| `PATCH /api/admin/users/{id}/role` | Body: `{ role: "buyer" \| "seller" \| "admin" }` | `{ "user": User }` |
| `PATCH /api/admin/users/{id}/status` | Body: `{ status: "active" \| "blocked" }` | `{ "user": User }` |

Errors: 400 (bad enum), 401, 403, 404, **409** (last active admin demote/block).

**Seller applications** — `/api/admin/seller-applications`

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /api/admin/seller-applications` | Query: `status` ∈ `pending \| approved \| rejected`, `page`, `limit` | `{ "applications": SellerApplication[], "pagination" }` |
| `PATCH /api/admin/seller-applications/{id}/approve` | Path `id` = user id | `{ "user": User }` (role → `seller`, store fields copied) |
| `PATCH /api/admin/seller-applications/{id}/reject` | Body: `{ reason: 5–500 }` **required** | `{ "user": User }` (application `rejected`, role stays `buyer`) |

Errors: 400 (missing reason), 401, 403, 404 (no application), 409 (already decided).

**Products** — `/api/admin/products`

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /api/admin/products` | Query: `q`, `status` ∈ `pending \| approved \| rejected \| archived`, `category`, `page`, `limit` (default 10) | `{ "products": Product[] (admin projection), "pagination" }` |
| `GET /api/admin/products/{id}` | — | `{ "product": Product }` |
| `PATCH /api/admin/products/{id}/approve` | — | `{ "product": Product }` (`status: approved`, clears rejection fields) |
| `PATCH /api/admin/products/{id}/reject` | Body: `{ reason: 5–500 }` **required** | `{ "product": Product }` (reason shown to seller) |
| `PATCH /api/admin/products/{id}/archive` | — | `{ "product": Product }` |
| `PATCH /api/admin/products/{id}/restore` | — | `{ "product": Product }` (→ `pending` for re-approval) |
| `DELETE /api/admin/products/{id}` | — | `{ "deleted": true }` |

Errors: 400, 401, 403, 404. Sellers can never reach these (role gate).

**Orders** — `/api/admin/orders`

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /api/admin/orders` | Query: `q` (orderNo **or** 24-hex `_id` **or** buyer email substring), `status`, `page`, `limit` (default 10) | `{ "orders": Order[] (admin projection), "pagination" }` |
| `GET /api/admin/orders/{id}` | Path `id` = `_id` or `orderNo` | `{ "order": Order }` |

- **No endpoint exists to change payment/order status** (assignment rule) — status changes
  come only from the Stripe webhook.
- Errors: 400, 401, 403, 404.

**Payments** — `/api/admin/payments`

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /api/admin/payments` | Query: `q` (transaction id), `status` ∈ `pending \| paid \| failed \| refunded`, `page`, `limit` (default 10) | `{ "payments": PaymentSummary[], "pagination" }` |

`PaymentSummary`: `{ transactionId, orderNo, buyer: { name, email }, gateway, amount,
currency, status, validatedAt }` — **no card data, no raw gateway payloads, no session secrets.**
Errors: 400, 401, 403, 503.

**Reviews** — `/api/admin/reviews`

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /api/admin/reviews` | Query: `status` ∈ `active \| removed`, `productId`, `rating`, `page`, `limit` | `{ "reviews": Review[] (admin projection incl. product & buyer), "pagination" }` |
| `DELETE /api/admin/reviews/{id}` | **Body:** `{ reason: 5–500 }` **required** (soft remove) | `{ "review": Review }` (`status: removed`, `removalReason` set) |
| `PATCH /api/admin/reviews/{id}/restore` | — | `{ "review": Review }` (`status: active`) |

Errors: 400 (missing reason), 401, 403, 404.

**Coupons (optional feature — embedded in `user.platform`, admin user document)**

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /api/admin/coupons` | — | `{ "coupons": Coupon[] }` |
| `POST /api/admin/coupons` | Body: `{ code: 2–40 (unique, uppercased), type: "percent" \| "fixed", value: number > 0, expiresAt: ISODate, usageLimit: int ≥ 1, active?: boolean }` | `{ "coupon": Coupon }` |
| `PATCH /api/admin/coupons/{id}` | Body: partial of the above | `{ "coupon": Coupon }` |
| `DELETE /api/admin/coupons/{id}` | — | `{ "deleted": true }` |

Coupons are validated **server-side during checkout** (`couponCode` in §6.10): expiry,
usage limit, per-buyer reuse prevention; invalid codes → `400 VALIDATION_ERROR`.
Errors: 400, 401, 403, 404, 409 (duplicate code).

### 6.16 AI recommendations

| Endpoint | Access | Purpose |
|---|---|---|
| `POST /api/ai/recommendations` | Public (rate-limited 10/5min/IP) | AI product discovery |

- **Body:** `{ query: string(2–300), limit?: int 1–12 (default 6) }`
- **Server flow:** sanitize query → candidate set (search results, else top approved by
  rating/sales, ≤30) → prompt with lean product data (`id, name, category, price, rating,
  tags, shortDescription`) → provider call (`AbortSignal.timeout(10000)`) → parse JSON id
  list → **intersect with candidate ids** (model output never trusted) → load products.
- **Success Response `data`:**
  ```json
  { "source": "ai", "products": [ ProductSummary ], "explanation": "Because you asked for…" }
  ```
  (`explanation` optional, provider-generated, plain text.)
- **Provider failure Response (HTTP 502 — carries fallback data):**
  ```json
  { "success": false, "message": "AI recommendations are temporarily unavailable. Showing keyword results instead.", "code": "AI_UPSTREAM_ERROR", "data": { "source": "fallback", "products": [ ProductSummary ] } }
  ```
- **Errors:** 400 (query too short/long), 429, 502 (with fallback `data`), 503 (config missing)
- **Security:** `AI_API_KEY` stays server-side; never logged or echoed; prompt context capped.

---

## 7. Request/response coverage matrix

| Area | Endpoints | § |
|---|---|---|
| Health | 1 | 6.1 |
| Authentication (external) | 7 | 6.2 |
| Users & profile | 3 | 6.3 |
| Wishlist | 3 | 6.4 |
| Cart | 3 (optional persistence) + checkout contract | 6.5 |
| Seller applications | 2 | 6.6 |
| Categories | 1 | 6.7 |
| Products (public) | 7 | 6.8 |
| Sellers (public) | 2 | 6.9 |
| Orders & checkout | 3 | 6.10 |
| Payments & webhook | 2 | 6.11 |
| Downloads | 1 | 6.12 |
| Reviews | 5 | 6.13 |
| Seller dashboard | 12 | 6.14 |
| Admin dashboard & management | 25 | 6.15 |
| AI recommendations | 1 | 6.16 |
| **Total** | **78** | — |

---

## 8. Design rules summary (quick reference for implementers)

1. **One envelope** for everything except the Stripe webhook (§1.2).
2. **Identity only from the verified token + DB** (§2.1) — never from bodies/queries.
3. **Role gate → ownership check** in that order; denial status per §3.4.
4. **Money only from the server** — checkout recomputes, webhook verifies (§6.10/6.11).
5. **Private files** — key never leaves the server; downloads are entitlement + presigned
   short-TTL URLs (§6.12).
6. **Pagination meta always present** on lists; `total` reflects active filters (§4.1/4.2).
7. **Enums are whitelisted** server-side (`category`, `fileType`, `sort`, statuses) (§4.5).
8. **Admin mutating actions require `reason`** where the assignment says so (product reject,
   review removal); conflicts → 409; last-admin → 409.
9. **Only the webhook writes `paid`** — there is deliberately no manual "mark paid" route.
10. **No sensitive data in any response**: password hashes, `file.key`, session/JWT material,
    card data, raw gateway payloads.

---

## 9. Related documents

- [`docs/IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) — architecture, middleware,
  phases, risks, deployment.
- [`docs/DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md) — the six collections, fields, indexes.
- [`docs/openapi.yaml`](./openapi.yaml) — machine-readable OpenAPI 3.0.3 for this contract
  (import into Postman/Swagger UI; the auth paths are marked external to this service).
