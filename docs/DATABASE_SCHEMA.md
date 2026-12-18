# PixelMart — MongoDB Database Schema

> Backend design document for the PixelMart assignment (Assignment-10, CAT_0006).
> Companion document: [`docs/IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).
> Stack: **MongoDB** (native driver) + **Better Auth MongoDB adapter** + **Express.js 5 (ES modules)**.

---

## 1. The collection rule (six application collections + approved exception)

The assignment mandates an **exactly six-collection design** ("The mandatory six-collection
design must remain unchanged"). PixelMart uses **exactly these six application collections**:

| # | Collection | Owner / writer | Purpose |
|---|------------|----------------|---------|
| 1 | `user` | Better Auth adapter + Express services | All people: buyers, sellers, admins. Profile, role, account status, seller application, wishlist (embedded). |
| 2 | `session` | Better Auth adapter only | Better Auth login sessions (cookie sessions for the Next.js auth server). |
| 3 | `account` | Better Auth adapter only | Credentials: password hash (credential provider) and Google OAuth linkage. |
| 4 | `products` | Express services | Digital product catalogue + moderation state + denormalized sales/rating counters. |
| 5 | `orders` | Express services | Purchases, order items, earnings split, **and embedded payment records**. |
| 6 | `reviews` | Express services | Product reviews, one per buyer per product, with moderation state. |

**Approved exception (user decision, Dec 2026 — 8 collections total):** two collections
owned entirely by Better Auth are tolerated, and `getCollection()` still refuses them
(application code can never touch them):

| # | Collection | Owner / writer | Purpose |
|---|------------|----------------|---------|
| 7 | `jwks` | Better Auth adapter only | Signing keys for the client's plain `jwt()` plugin; public part served by `GET /api/auth/jwks`. |
| 8 | `verification` | Better Auth adapter only | **OAuth state only** — email verification and password reset stay disabled (assignment forbids them). |

Earlier workarounds meant to keep these two out of the database (static signing
keyring, in-memory `secondaryStorage`) broke login — sessions must persist to
MongoDB — and are not to be reintroduced (AGENTS §2).

### 1.1 Why these six — entity-to-collection justification

Every entity named anywhere in the assignment lives either in one of the six collections or is
deliberately **not** a collection:

| Assignment entity | Where it fits | Justification |
|---|---|---|
| Buyer / Seller / Admin accounts | `user` (`role` field) | Assignment requires exactly three roles on one user population. |
| Profile (name, photo, phone, bio) | `user` | Better Auth base fields (`name`, `email`, `image`) + Express-managed `phone`, `bio`. |
| **Seller application** (store name, description, status Pending/Approved/Rejected) | `user.sellerApplication` (embedded subdocument) | One application per user → natural1:1 embed. Keeps the count at six. Approval writes `user.role = "seller"` in the same document (atomic, no cross-collection transaction needed). |
| Wishlist (Optional 1) | `user.wishlist` (embedded array) | The assignment explicitly allows "an embedded user field" for the wishlist while the six-collection design stays unchanged. |
| Cart | **Not stored** (client-side) | No requirement for a server cart; checkout recomputes all money server-side (see plan §7.4). Alternative: `user.cart` if persistence is wanted — still no new collection. |
| Categories | **Not a collection** (constant list in `src/config/constants.js`, served by `GET /api/categories`) | A `categories` collection would break the six-collection rule. The assignment says "dropdown populated from active categories"; a curated constant list satisfies this and is also used for validation. Fallback: `$group` distinct over approved products. |
| Coupons (Optional 3) | `user.platform.coupons` embedded on the designated admin user document | The assignment explicitly says coupon data "may be embedded in an appropriate existing document". Platform-level config rides on the platform admin's user document. |
| Seller verification (Optional 4) | `user.sellerVerification` (embedded) | 1:1 with the seller; embedded keeps the count at six. |
| Product update notifications (Optional 5) | `products.versions[]` + purchase date on `orders.items[]` | Buyer sees version notes newer than their purchase date; no notification collection needed. |
| **Payment / transaction records** | `orders.payment` (embedded subdocument) | Every payment belongs to exactly one order (1:1). Admin "Payment Management" reads (Transaction ID, Order ID, Buyer, Gateway, Amount, Status, Validation Date) straight from `orders` via projection/aggregation. A separate `payments` collection would be the 7th collection. |
| Download entitlement + download log *(v2)* | `orders.items[].downloads` | Entitlement = "buyer has a paid order containing this product". The log (`count`, `lastAt`) rides on the same item. **Not written in this version** — no downloads until file storage lands (plan §7.6). |
| Commission (10% platform / 90% seller) | `orders.items[]` snapshot fields | Money split frozen at purchase time so later rate changes never rewrite history. |
| Better Auth email verification / password reset | **Not implemented** | The assignment explicitly forbids email verification and forgot-password ("Don't implement email verification or the forget password method"). They stay disabled — the `verification` collection exists only for **OAuth state** (approved exception, table above). |
| Platform stats (revenue, charts) | Aggregations over `orders`, `products`, `user`, `reviews` | Challenge 3 requires aggregation pipelines, not pre-computed stat documents. |

### 1.2 Verification of the count

After the first registration + login, the database must contain **exactly** the eight
approved names (six application + two Better Auth-owned):

```
user, session, account, products, orders, reviews, jwks, verification
```

`src/config/db.js` logs `db.listCollections()` names at boot as a guard; anything
**beyond these eight** fails boot. If a `verification` collection ever holds data
other than OAuth state (or grows extra collections), email-verification/reset was
enabled somewhere and must be disabled.

---

## 2. Entity relationship overview

```
Better Auth (client app)                      Express API services
───────────────────────                       ────────────────────
user 1 ──── * session                        user 1 ── * products   (sellerId)
user 1 ──── * account                        user 1 ── * orders     (buyerId)
user 1 ──────── sellerApplication (embed)     orders 1 ── * order items ──> products (productId)
user 1 ──────── wishlist[]    (embed)         orders 1 ──────── payment (embed, 1:1)
user 1 ──────── platform.coupons (embed,      product 1 ── * reviews (productId, buyerId)
                admin user only)              reviews carry orderId (eligibility proof)
```

- **Denormalized read fields** (sellerName, buyerEmail, rating, totalSales, commission) are
  documented per collection below with their consistency rules.

---

## 3. Collection: `user`

Written by: **Better Auth adapter** (sign-up/sign-in/session fields) and **Express services**
(profile edits, application review, role/status changes, wishlist, admin actions).
The Better Auth instance lives in the Next.js app (same pattern as `mentorlagbe-client`).

### 3.1 Fields

| Field | Type | Required | Written by | Description |
|---|---|---|---|---|
| `_id` | ObjectId | auto | Better Auth | Primary key. |
| `name` | string | yes | Better Auth (sign-up) / Express (profile) | Display name. |
| `email` | string (unique) | yes | Better Auth | Login identity, lowercased by Better Auth. |
| `emailVerified` | boolean | yes | Better Auth | Always `false` — verification is intentionally not implemented. |
| `image` | string (URL) | no | Better Auth / Express | Profile photo (imgbb or direct link, per assignment). |
| `role` | `"buyer" \| "seller" \| "admin"` | yes | server only | **The RBAC role.** Default `"buyer"` on every sign-up (email/password and Google). Only the admin role-change endpoint may write it. Declared server-managed (`input: false` semantics) so clients can never set it. |
| `status` | `"active" \| "blocked"` | yes | server only | Account status. Default `"active"`. Admin block/unblock toggles it; blocked users fail `verifyToken`'s status check on every protected request. Never user-editable. |
| `blockReason` | string \| null | no | server only (admin) | Why the admin blocked the account (5–500 chars), set with `status: "blocked"` and cleared to `null` on unblock. Returned only by admin endpoints. |
| `phone` | string | no | Express | Profile field (buyer/seller profile pages). |
| `bio` | string | no | Express | Profile field. |
| `storeName` | string | no | Express (application approval) | Public seller store name. |
| `storeDescription` | string | no | Express (application approval) | Public store description. |
| `sellerApplication` | subdocument (below) | no | Express | The Become-a-Seller application lifecycle. |
| `wishlist` | ObjectId[] | no | Express | Approved product ids only; deduped with `$addToSet` (Optional 1). |
| `platform` | subdocument (below) | no | Express (admin) | Optional 3: coupon definitions, present only on the designated admin user. |
| `sellerVerification` | subdocument | no | Express (admin) | Optional 4: seller verification request + decision. |
| `createdAt` / `updatedAt` | Date | yes | Better Auth | Registration date (admin table, registration chart). |

#### `user.sellerApplication` (embedded)

| Field | Type | Description |
|---|---|---|
| `status` | `"none" \| "pending" \| "approved" \| "rejected"` | Current state (`none` = never applied). |
| `storeName`, `storeDescription` | string | Submitted by the buyer. |
| `website`, `motivation` | string | Optional application fields. |
| `submittedAt` | Date | Submission timestamp. |
| `reviewedAt`, `reviewedBy` | Date, ObjectId | Admin decision metadata. |
| `rejectionReason` | string | Required when rejected; shown to the applicant. |

**State machine:** `none → pending → approved | rejected`; a rejected user may re-apply
(`rejected → pending`, replacing the subdocument). On `approved`, Express sets
`user.role = "seller"` and copies `storeName`/`storeDescription` to the top-level seller
profile fields in the same `updateOne` — one atomic write, no transactions needed.

#### `user.platform` (embedded, admin user only — Optional 3)

| Field | Type | Description |
|---|---|---|
| `coupons[]` | array | `{ code (upper, unique), type: "percent" \| "fixed", value, expiresAt, usageLimit, usedCount, active }` |

### 3.2 Example document

```json
{
  "_id": { "$oid": "675f0c..." },
  "name": "Rafi Ahmed",
  "email": "rafi@example.com",
  "emailVerified": false,
  "image": "https://i.ibb.co/xxxx/avatar.png",
  "role": "seller",
  "status": "active",
  "phone": "+8801700000000",
  "bio": "UI kit author.",
  "storeName": "Rafi Designs",
  "storeDescription": "Pixel-perfect UI kits and templates.",
  "sellerApplication": {
    "status": "approved",
    "storeName": "Rafi Designs",
    "storeDescription": "Pixel-perfect UI kits and templates.",
    "submittedAt": { "$date": "2026-11-02T09:15:00Z" },
    "reviewedAt": { "$date": "2026-11-03T12:00:00Z" },
    "reviewedBy": { "$oid": "675f0a..." },
    "rejectionReason": ""
  },
  "wishlist": [{ "$oid": "675f11..." }],
  "createdAt": { "$date": "2026-11-01T08:00:00Z" },
  "updatedAt": { "$date": "2026-11-03T12:00:00Z" }
}
```

### 3.3 Indexes

| Index | Serves |
|---|---|
| `{ email: 1 }` unique | Better Auth sign-in / sign-up (created by adapter). |
| `{ role: 1, status: 1 }` | Admin user table filters + role/status counts on the overview. |
| `{ createdAt: -1 }` | Admin user table sort + monthly registration chart. |
| `{ "sellerApplication.status": 1, "sellerApplication.submittedAt": -1 }` | Admin seller-application queue (filter Pending, newest first). |

---

## 4. Collection: `session` (Better Auth)

Adapter-managed; the Express API **never writes** it. Existence of this collection is required
by the Better Auth MongoDB adapter (cookie sessions for the Next.js auth server).

| Field (typical) | Description |
|---|---|
| `_id` | ObjectId. |
| `token` | Session token (unique) — cookie value. |
| `userId` | References `user._id`. |
| `expiresAt`, `createdAt`, `updatedAt` | Session lifetime (7 days, cookie cache enabled). |
| `ipAddress`, `userAgent` | Client info captured by Better Auth. |

**Indexes (adapter-created):** `{ token: 1 }` unique, `{ userId: 1 }`, `{ expiresAt: 1 }` (TTL optional).

> The Express API does **not** read sessions: it verifies the stateless **JWT** issued by
> Better Auth's `jwt()` plugin (see plan §6). Sessions exist for the auth server itself.

---

## 5. Collection: `account` (Better Auth)

Adapter-managed. Holds what proves a login:

| Field | Description |
|---|---|
| `_id` | ObjectId. |
| `providerId` | `"credential"` (email/password) or `"google"`. |
| `accountId` | Provider subject (email for credentials, Google sub for OAuth). |
| `userId` | References `user._id`. |
| `password` | Hashed password (credential provider only) — never leaves the server. |
| `accessToken` / `refreshToken` / `expiresAt` | Google OAuth tokens (when Google login is enabled). |

**Indexes (adapter-created):** `{ providerId: 1, accountId: 1 }` unique, `{ userId: 1 }`.

> No password data ever appears in API responses. Password policy (≥6 chars, 1 uppercase,
> 1 lowercase) is enforced at sign-up by Better Auth config/hooks (plan §6.4).

---

## 6. Collection: `products`

Written by: Express services only (seller creates/edits, admin moderates, webhook bumps
counters). Digital goods catalogue with moderation workflow.

### 6.1 Fields

| Field | Type | Required | Description |
|---|---|---|---|
| `_id` | ObjectId | auto | Product id. |
| `sellerId` | ObjectId | yes | `user._id` of the seller (ownership checks). |
| `sellerName` | string | yes | **Denormalized** store name for search/cards/aggregations; refreshed when the seller edits `storeName`. |
| `name` | string | yes | Product name (search target). |
| `category` | string enum | yes | One of the constants from `config/constants.js` (Website Templates, UI Kits, Source Code, Graphics, Illustrations, E-books, Presentations, Icons, Fonts, Photos, Other). |
| `software` | string | no | Optional: tool the asset is made for (Figma, Photoshop, React…). Search target for the hero search ("software"). |
| `shortDescription` | string | yes | Search target. |
| `fullDescription` | string (HTML/markdown) | yes | Detail page body. |
| `thumbnail` | string (URL) | yes | **Cover image** — uploaded by the browser directly to ImgBB; only the returned `https` URL is stored. *(v2: adds the `file` subdocument, §6.2.)* |
| `previewImages` | string[] | no | Public preview gallery (ImgBB URLs). |
| `regularPrice` | number (USD) | yes | ≥ 0. |
| `discountPrice` | number \| null | no | Optional; must be `< regularPrice` when present. |
| `effectivePrice` | number | yes | **Denormalized** = `discountPrice ?? regularPrice`. Single field for price filtering/sorting (the UI shows regular + discount separately). |
| `tags` | string[] | yes (≥1) | Free-form tags; search + tag filter target. |
| `status` | enum | yes | Moderation state, default `"pending"` (see 6.3). |
| `rejectionReason` | string | no | Required when `status = "rejected"`; shown to the seller. |
| `reviewedAt`, `reviewedBy` | Date, ObjectId | no | Admin moderation metadata. |
| `totalSales` | integer | yes | **Denormalized** paid-unit counter; bumped idempotently by the Stripe webhook; powers "Trending" / "Best Selling". |
| `rating` | `{ avg: number, count: number }` | yes | **Denormalized** average; rewritten by the review service on create/update/delete; powers rating filter and card display. |
| `versions` | array | no | Optional 5: `{ version, note, at }` meaningful-update notes; buyers compare against their purchase date. |
| `createdAt` / `updatedAt` | Date | yes | "Recently Added" sort + submission date column. |

### 6.2 Private file storage subdocument — **v2 (not written in this version)**

> No `file` subdocument exists yet: products store a client-uploaded ImgBB cover-image URL
> in `thumbnail` instead. This section is the design for the future storage phase (plan
> §7.6); `products.file` returns together with `upload-url`, HEAD verification and
> downloads.

| Field | Description |
|---|---|
| `file.storage` | `"r2"` (or `"s3"`) — storage provider key. |
| `file.key` | Object key, e.g. `products/<sellerId>/<productId>/<uuid>.zip`. **This is the "storage key or identifier in MongoDB" the assignment requires.** |
| `file.mimeType`, `file.sizeBytes` | Verified server-side against the uploaded object (HEAD check) — a seller cannot lie about size/type. |
| `file.originalName` | Original filename (for `Content-Disposition` on download). |

The bucket is **private**; no public URL is ever stored or returned. Downloads go through the
entitlement endpoint which mints a short-lived presigned URL (plan §7.6).

### 6.3 Status state machine

```
             ┌──────────── admin approve ───────────► approved ◄──── seller edits "important" fields
 (new) ──► pending ──┴── admin reject (reason) ──► rejected ──┘ (returns to pending for re-approval)
              │                                        │
              └────────────── admin/seller archive ◄───┴──► archived (hidden from public; restorable)
```

- Sellers create directly in `pending`; **sellers can never approve** (approve/reject routes
  are admin-only middleware).
- Editing an *important* field (name, category, price, descriptions, tags, software)
  resets `status → pending` and clears `rejectionReason`; non-important edits (thumbnail swap,
  preview images) keep the status. *(v2 adds `file`, `fileType`.)*
- Public queries always include `status: "approved"`.

### 6.4 Example document (abridged)

```json
{
  "_id": { "$oid": "675f11..." },
  "sellerId": { "$oid": "675f0c..." },
  "sellerName": "Rafi Designs",
  "name": "Nebula Dashboard UI Kit",
  "category": "UI Kits",
  "software": "Figma",
  "shortDescription": "60+ dark-mode dashboard screens.",
  "fullDescription": "...",
  "thumbnail": "https://i.ibb.co/xxxx/thumb.png",
  "previewImages": ["https://i.ibb.co/xxxx/p1.png"],
  "regularPrice": 29,
  "discountPrice": 19,
  "effectivePrice": 19,
  "tags": ["dashboard", "figma", "dark mode", "saas"],
  "status": "approved",
  "rejectionReason": "",
  "totalSales": 47,
  "rating": { "avg": 4.7, "count": 12 },
  "createdAt": { "$date": "2026-11-05T10:00:00Z" },
  "updatedAt": { "$date": "2026-11-20T14:30:00Z" }
}
```

### 6.5 Indexes

Queries always start from `status`, so compound indexes lead with it.

| Index | Serves |
|---|---|
| `{ status: 1, createdAt: -1 }` | Explore default sort, "Recently Added", featured (limit 6), admin list. |
| `{ status: 1, effectivePrice: 1 }` | Price range filter + "Price low→high / high→low" sort. |
| `{ status: 1, totalSales: -1 }` | Trending / "Best Selling" sections and sort. |
| `{ status: 1, "rating.avg": -1 }` | "Rating ≥ n" filter and rating sort. |
| `{ status: 1, category: 1 }` | Category dropdown filtering. |
| `{ sellerId: 1, status: 1, createdAt: -1 }` | My-Products table, public seller listings, featured-creators `$group`. |
| `{ tags: 1 }` (multikey) | Tag equality filter. |
| *(scale-out option)* `{ name: "text", tags: "text", shortDescription: "text", sellerName: "text" }` text index | Alternative to case-insensitive regex search if the catalogue grows large (plan §8.2 discusses the trade-off). |

---

## 7. Collection: `orders`

Written by: Express services only (checkout creates; Stripe webhook / payment service
transitions; nobody else). One document = one checkout = potentially **multiple sellers'**
items (a cart can mix sellers; each item carries its own `sellerId` for seller-side views).

### 7.1 Fields

| Field | Type | Description |
|---|---|---|
| `_id` | ObjectId | Primary key. |
| `orderNo` | string (unique) | Human-friendly id for UI/admin search, e.g. `PM-7K2Q9F`. |
| `buyerId` | ObjectId | `user._id`. |
| `buyerName` | string | **Denormalized** for admin tables (no lookup). |
| `buyerEmail` | string (lowercase) | **Denormalized** — assignment requires admin search by buyer email. |
| `items[]` | array | Order line items (below). |
| `subtotal` | number | Sum of item effective prices. |
| `discountTotal` | number | Sum of item discounts (+ coupon discount if Optional 3 enabled). |
| `total` | number | `subtotal - discountTotal`, in USD. **Server-computed only** — the client's prices are never trusted. |
| `currency` | `"usd"` | Stripe currency. |
| `status` | enum | `"pending" → "paid" \| "failed" \| "cancelled"` (digital goods: no shipping state). |
| `payment` | subdocument | Embedded payment record (below). |
| `coupon` | subdocument | Optional 3: `{ code, type, value, amount }` snapshot. |
| `createdAt` / `updatedAt` | Date | Purchase date (buyer table), order date (admin), monthly revenue charts. |

#### `orders.items[]`

| Field | Description |
|---|---|
| `productId`, `title`, `thumbnail`, `category` | Snapshot for stable display even if the product changes later. |
| `sellerId`, `sellerName` | Owner of this line (seller sales/earnings queries). |
| `unitPrice` | `regularPrice` at purchase time. |
| `unitPricePaid` | Effective price actually charged (`discountPrice ?? regularPrice`). |
| `quantity` | Always `1` for digital goods (kept for future-proofing and the sales table). |
| `commissionRate` | Snapshot `0.10` (constant `PLATFORM_COMMISSION_RATE`). |
| `commissionAmount` | `unitPricePaid × 0.10`. |
| `netAmount` | `unitPricePaid × 0.90` — the seller's earning for this line. |
| `downloads` *(v2)* | `{ count: number, lastAt: Date \| null }` — download log powering "recently accessed downloads". **Not written in this version** (no downloads until plan §7.6 lands). |

#### `orders.payment` (embedded — the payment record)

| Field | Description |
|---|---|
| `gateway` | `"stripe"` (assignment allows Stripe or SSLCommerz). |
| `sessionId` | Stripe Checkout Session id — **unique sparse index**, the idempotency key for webhook retries. |
| `paymentIntentId`, `transactionId` | Stripe payment intent / transaction id — admin "search by Transaction ID". |
| `amount`, `currency` | Amount **verified against `order.total`** before marking paid. |
| `status` | `"pending" → "paid" \| "failed" \| "refunded"`. Only the webhook/server-side Stripe verification may set `paid` (assignment: admins must never manually mark unverified orders as paid — no such endpoint exists). |
| `validatedAt` | When gateway validation succeeded (admin "Validation Date"). |
| `failureReason` | Short gateway reason (never card data). |

> **No card numbers, CVV, or raw gateway payloads are stored** (assignment: "Never expose
> sensitive payment information").

### 7.2 Example document (abridged)

```json
{
  "_id": { "$oid": "675f20..." },
  "orderNo": "PM-7K2Q9F",
  "buyerId": { "$oid": "675f01..." },
  "buyerName": "Nusrat Jahan",
  "buyerEmail": "nusrat@example.com",
  "items": [
    {
      "productId": { "$oid": "675f11..." },
      "title": "Nebula Dashboard UI Kit",
      "thumbnail": "https://i.ibb.co/xxxx/thumb.png",
      "category": "UI Kits",
      "sellerId": { "$oid": "675f0c..." },
      "sellerName": "Rafi Designs",
      "unitPrice": 29,
      "unitPricePaid": 19,
      "quantity": 1,
      "commissionRate": 0.1,
      "commissionAmount": 1.9,
      "netAmount": 17.1
    }
  ],
  "subtotal": 19,
  "discountTotal": 0,
  "total": 19,
  "currency": "usd",
  "status": "paid",
  "payment": {
    "gateway": "stripe",
    "sessionId": "cs_test_a1b2c3",
    "paymentIntentId": "pi_1Qxyz",
    "transactionId": "pi_1Qxyz",
    "amount": 19,
    "currency": "usd",
    "status": "paid",
    "validatedAt": { "$date": "2026-11-21T07:05:00Z" },
    "failureReason": ""
  },
  "createdAt": { "$date": "2026-11-21T07:04:00Z" },
  "updatedAt": { "$date": "2026-11-21T07:05:00Z" }
}
```

### 7.3 Indexes

| Index | Serves |
|---|---|
| `{ orderNo: 1 }` unique | Order lookup, admin search by Order ID (also accept a 24-hex `_id` search). |
| `{ buyerId: 1, createdAt: -1 }` | Buyer "My Purchases" list + buyer overview stats. |
| `{ "payment.sessionId": 1 }` **unique sparse** | Webhook idempotency (duplicate deliveries become no-ops). |
| `{ "payment.transactionId": 1 }` sparse | Admin payment search by Transaction ID. |
| `{ buyerEmail: 1 }` | Admin order/payment search by buyer email. |
| `{ status: 1, createdAt: -1 }` | Admin order filter + monthly revenue aggregation. |
| `{ "items.sellerId": 1, createdAt: -1 }` | Seller Sales / Earnings / Best-sellers aggregations. |

---

## 8. Collection: `reviews`

Written by: Express services (buyer creates/edits/deletes; admin moderates).

### 8.1 Fields

| Field | Type | Description |
|---|---|---|
| `_id` | ObjectId | Primary key. |
| `productId` | ObjectId | Reviewed product. |
| `productTitle` | string | **Denormalized** for admin/home lists (refreshed if the product is renamed). |
| `buyerId` | ObjectId | Author — must have a **paid order containing `productId`** (eligibility, verified server-side). |
| `buyerName`, `buyerImage` | string | **Denormalized** reviewer display for the home "Customer Reviews" section without lookups. |
| `orderId` | ObjectId | The purchase that granted eligibility (audit trail). |
| `rating` | integer 1–5 | Required. |
| `comment` | string | Required, length-validated. |
| `status` | `"active" \| "removed"` | `"removed"` = admin moderation with reason. |
| `removalReason`, `removedBy`, `removalAt` | string, ObjectId, Date | Set only by admin review management. |
| `createdAt` / `updatedAt` | Date | Review date column. |

**Rules enforced in `reviewService` (not schema, but they shape it):**

1. Exactly **one review per buyer per product** — partial unique index below.
2. Buyer must own a paid order containing the product (lookup against `orders`).
3. A seller may **not** review their own product (`product.sellerId !== req.user.id`).
4. Buyers may update/delete **only their own** reviews.
5. Admins may remove (with a required reason) but never edit content.

### 8.2 Indexes

| Index | Serves |
|---|---|
| `{ productId: 1, buyerId: 1 }` **unique, partial** (`status: "active"`) | One-active-review-per-buyer invariant; partial allows re-submitting after an admin removal. |
| `{ productId: 1, status: 1, createdAt: -1 }` | Product detail review list (newest first). |
| `{ buyerId: 1, createdAt: -1 }` | Buyer "My Reviews". |
| `{ status: 1, createdAt: -1 }` | Admin moderation queue + home featured reviews (`limit 8`, client shows ≥4). |

### 8.3 Example document

```json
{
  "_id": { "$oid": "675f30..." },
  "productId": { "$oid": "675f11..." },
  "productTitle": "Nebula Dashboard UI Kit",
  "buyerId": { "$oid": "675f01..." },
  "buyerName": "Nusrat Jahan",
  "buyerImage": "https://i.ibb.co/xxxx/u.png",
  "orderId": { "$oid": "675f20..." },
  "rating": 5,
  "comment": "Clean components, exactly as described.",
  "status": "active",
  "createdAt": { "$date": "2026-11-22T09:00:00Z" },
  "updatedAt": { "$date": "2026-11-22T09:00:00Z" }
}
```

---

## 9. Denormalization & consistency rules

| Data | Stored on | Consistency rule |
|---|---|---|
| `sellerName` | `products`, `reviews` | Updated by `userService` when `storeName` changes (`updateMany` on the seller's products; reviews keep their historical snapshot — reviewer/product display only). |
| `buyerName`, `buyerEmail` | `orders` | Snapshot at checkout; buyers cannot change email after sign-up in this assignment scope. |
| `rating.avg/count` | `products` | Recomputed by `reviewService` in the same request after any create/update/delete/removal: `$group` over the product's active reviews → `$set` on product. Writes are cheap (one product), reads stay index-friendly for the rating filter. |
| `totalSales` | `products` | `$inc` by the Stripe webhook only, guarded by the unique `payment.sessionId` index so retries can't double-count. |
| `commissionAmount/netAmount` | `orders.items[]` | Frozen at checkout from `PLATFORM_COMMISSION_RATE`; later rate changes don't alter history. |
| `effectivePrice` | `products` | Recomputed on every product create/update. |

---

## 10. Aggregation cookbook (Challenge 3)

All dashboard numbers are computed with **aggregation pipelines** — never by fetching whole
collections. Pipeline sketches (stage lists, not code):

| Dashboard | Pipeline outline |
|---|---|
| **Admin overview** | `user`: `$group` by `role` (+ `status`) → totals; `products`: `$group` by `status` → pending approvals; `orders`: `$match {payment.status:"paid"}` → `$group` totals → verified gross revenue. |
| **Admin monthly sales/revenue** | `orders` `$match {payment.status:"paid", createdAt: {$gte: 12 months ago}}` → `$group {_id: {$dateTrunc: {unit:"month"}}, orders: {$sum:1}, revenue: {$sum:"$total"}}` → `$sort _id`. |
| **Admin registrations by month** | `user` `$group` on `createdAt` month → `$sort`. |
| **Admin category distribution** | `products` `$group {_id: "$category", count: {$sum: 1}}`. |
| **Seller overview** | `products` `$match {sellerId}` `$group` by `status` + `avg rating` + `$sort totalSales` (best sellers); `orders` `$match {"items.sellerId": sellerId, payment.status:"paid"}` → `$unwind items` → `$match items.sellerId` → `$group` gross/commission/net + monthly series. |
| **Seller sales table** | `orders` `$match {"items.sellerId": …, payment.status:"paid"}` → `$unwind $items` → `$match items.sellerId` → `$project` orderNo, item fields, `createdAt`, commission/net → `$sort createdAt desc` → skip/limit. |
| **Buyer overview** | `orders` `$match {buyerId}` → `$group` purchases, spent, distinct-products-purchased count (`$size` of distinct productIds), plus `reviews` `$match {buyerId}` count; recent purchases via sort/limit. |
| **Featured creators (home)** | `products` `$match {status:"approved"}` → `$group {_id: "$sellerId", productCount: {$sum:1}}` → `$sort productCount desc` → `$limit 6` → `$lookup user` (name, image) → `$project`. |
| **Product detail aggregates** | Reviews list via index; rating from the denormalized `products.rating` (no pipeline needed on read). |
| **Admin payments list** | `orders` `$match` (status/transaction filter) → `$project` payment subdocument + buyer fields → `$sort "payment.validatedAt" desc` → skip/limit. |

---

## 11. What is intentionally absent (and why)

| Not a collection | Reason |
|---|---|
| `categories` | Six-collection cap → constant list in `config/constants.js`. |
| `carts` | Client-side cart; server recomputes money at checkout. |
| `coupons` | Optional 3 → embedded in the admin user's `platform` subdocument (assignment explicitly permits embedding). |
| `notifications` | Optional 5 → derived from `products.versions` vs purchase date. |
| `payments` | 1:1 with orders → embedded `orders.payment`. |
| `verification` | Email verification / forgot-password are forbidden by the assignment → Better Auth never creates it. |
| `downloads` | Entitlement + log will be embedded in `orders.items[]` (v2 — plan §7.6); no download data exists in this version. |
| `stats` / `metrics` | Computed live by aggregation (Challenge 3 forbids pre-aggregated dummy data). |

---

## 12. Index creation & verification

- All application indexes are created idempotently during `connectToMongoDB()` in
  `src/config/db.js` (same pattern as `mentorlagbe-server`), each wrapped in `.catch()` so a
  duplicate creation never crashes startup. Better Auth creates its own adapter indexes.
- At boot, log `db.listCollections()` — the guard for the exactly-six rule (§1.2).
- During implementation, every hot query is checked with `.explain("executionStats")`:
  index-backed scans (`IXSCAN`) for Explore, My Purchases, Seller Sales, and admin lists;
  `totalDocsExamined` should stay close to `nReturned` (+ `countDocuments` result).
- `countDocuments(filter)` runs in parallel with the page query so pagination meta
  (`total`, `page`, `limit`, `totalPages`) costs one indexed count, not a collection scan.
