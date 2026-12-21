# 🛍️ PixelMart Server

### Backend API for the PixelMart Digital Product Marketplace

PixelMart Server is the backend of **PixelMart**, a multi-vendor digital product
marketplace (Assignment-10, CAT_0006). Sellers list digital goods (templates, UI kits,
source code, graphics, e-books and more), admins moderate the catalog, and buyers
purchase through Stripe — with every price, role and payment status decided by the
server, never the client.

Built with **Node.js, Express 5 and MongoDB**, the API verifies Better Auth JWTs,
runs server-side search/aggregation, and integrates **AI product recommendations**
(Gemini) entirely through the backend.

---

## 🌐 Project Links

| Resource | Link |
|---|---|
| Live Frontend | [PixelMart](https://pixelmart-client-brown.vercel.app) |
| Live Backend API | [PixelMart Server](https://pixelmart-server-beta.vercel.app) |
| Frontend Repository | [pixelmart-client](https://github.com/Riaz-RZ/pixelmart-client) |
| Backend Repository | [pixelmart-server](https://github.com/Riaz-RZ/pixelmart-server) |

---

## ✨ Key Features

- **Three roles, server-enforced:** buyer → seller (via admin-approved applications) →
  admin. Roles are only ever written by the server; registration always forces `buyer`.
- **Product management & moderation:** sellers CRUD products; admins approve, reject
  (with a reason), archive and restore. Editing a moderated field re-opens moderation.
- **Server-side Explore:** search + category + price + rating + software filters, four
  sort modes and pagination — one merged query, index-backed, `total` always correct.
- **Stripe checkout initiated and verified by Express:** prices recomputed from the
  database, webhook verifies the signature, marks orders paid idempotently, bumps
  `totalSales` exactly once. There is **no** manual "mark paid" endpoint.
  Verified end-to-end in production: test card → hosted checkout → signed webhook →
  order `paid`, counters +1 exactly once.
- **AI recommendations (`POST /api/ai/recommendations`):** the backend sends the query
  plus a ≤30-product candidate set to Gemini, validates the model's answer against real
  ids, and degrades to keyword fallback products with a friendly 502 when the provider
  fails. The API key never leaves the server.
- **Verified-purchase reviews:** one review per purchase, no self-reviews, owner
  edit/delete, admin removal with a required reason.
- **Real aggregated dashboards:** admin / seller / buyer stats come from MongoDB
  aggregation pipelines — no hardcoded numbers.
- **Optional features:** wishlist, product comparison, and platform coupons (all
  embedded — the six application collections stay untouched).
- **Blocked means blocked:** account status is re-read from the database on every
  request, so a blocked user loses every authenticated action immediately.
- **Security first:** JWT verified offline against Better Auth's JWKS, exact-origin
  CORS, per-route rate limits, allowlisted profile updates, escaped search input,
  standard `{ success, message, code }` envelopes, no secrets in responses or logs.

---

## 🛠️ Technology Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js ≥ 18 |
| Framework | Express **5** (ES modules) |
| Database | MongoDB (Atlas) via the native `mongodb` driver |
| Authentication | Better Auth JWTs verified with `jose` (JWKS / EdDSA) |
| Payments | Stripe Checkout + signed webhooks |
| AI | Google Gemini via built-in `fetch` (no SDK) |
| Rate limiting | `express-rate-limit` |
| Deployment | Vercel (single serverless Express function) |

---

## 📡 API Endpoints

Base URL:

```text
https://pixelmart-server-beta.vercel.app
```

Every response uses the envelope `{ success, message, data }` on success and
`{ success, message, code }` on error. Full machine-readable spec:
[`docs/openapi.yaml`](./docs/openapi.yaml) (76 operations). The 7 `/api/auth/*`
operations are served by the Next.js auth server, not this API.

### General

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET | `/api/health` | Liveness + database status | Public |

### Catalog (public)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/products` | Search + filter + sort + pagination |
| GET | `/api/products/featured` · `/trending` · `/recent` · `/by-ids` | Curated sections |
| GET | `/api/products/:id` | Product detail (approved only) |
| GET | `/api/products/:id/reviews` | Reviews for a product |
| GET | `/api/categories` · `/api/reviews/featured` · `/api/sellers/featured` · `/api/sellers/:id` | Supporting public reads |

### Identity & buyer

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET/PATCH | `/api/users/me` | Profile (strict field allowlist) | Auth |
| GET | `/api/users/me/stats` | Buyer dashboard numbers | Buyer |
| GET/PUT/DELETE | `/api/users/me/wishlist[/:productId]` | Wishlist | Buyer |
| POST | `/api/orders/checkout` | Create Stripe session (server-priced) | Buyer |
| GET | `/api/orders` · `/api/orders/:id` | Own orders (404 for others) | Buyer |
| GET | `/api/payments/status?sessionId=` | Checkout status poller | Buyer |
| GET/POST/PUT/DELETE | `/api/reviews…` | Own reviews (verified purchase) | Buyer |

### Seller

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET/POST | `/api/seller-applications` · `/me` | Apply / status (auto-promotes to seller) | Buyer |
| GET/POST/PUT/DELETE | `/api/seller/products[/:id]` | Product CRUD (re-moderation on edit) | Seller |
| GET | `/api/seller/stats` · `/sales` · `/earnings` · `/reviews` · `/profile` | Seller dashboard | Seller |

### Admin

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET | `/api/admin/stats` | Aggregated platform stats | Admin |
| GET/PATCH | `/api/admin/users[/:id][/role\|/status]` | User management (last-admin guard) | Admin |
| GET/PATCH | `/api/admin/seller-applications/:id/(approve\|reject)` | Application review | Admin |
| GET/PATCH/DELETE | `/api/admin/products…` | Moderation (approve/reject/archive/restore/delete) | Admin |
| GET | `/api/admin/orders` · `/payments` · `/reviews…` | Order/payment/review management | Admin |
| GET/POST/PATCH/DELETE | `/api/admin/coupons[/:id]` | Platform coupons | Admin |

### Payments & AI

| Method | Endpoint | Description | Access |
|---|---|---|---|
| POST | `/api/webhooks/stripe` | Signed webhook (raw-body verified, idempotent) | Stripe |
| POST | `/api/ai/recommendations` | AI-ranked products + explanation | Public (rate-limited 10/5min) |

---

## ⚙️ Installation & Setup

### Prerequisites

- [Node.js](https://nodejs.org/) ≥ 18
- [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) (or a local MongoDB)
- [Stripe](https://stripe.com) test keys + [Stripe CLI](https://stripe.com/docs/stripe-cli) (local webhooks)
- A [Gemini](https://aistudio.google.com/) API key (free tier works)
- The PixelMart frontend running locally (it hosts Better Auth + JWKS)

### 1. Clone & install

```bash
git clone https://github.com/Riaz-RZ/pixelmart-server.git
cd pixelmart-server
npm install
```

### 2. Configure environment

Copy `.env.example` to `.env` and fill in the values:

| Variable | Purpose |
|---|---|
| `PORT` | Local dev port (default 5000) |
| `DB_URI` | MongoDB Atlas connection string (**secret**) |
| `DB_NAME` | Database name (`pixelmart`) |
| `CLIENT_URL` | Exact frontend origin for CORS (no wildcards) |
| `BETTER_AUTH_URL` | Auth server base URL (JWKS is fetched from here) |
| `BETTER_AUTH_SECRET` | HS256 fallback secret (optional if JWKS works) |
| `STRIPE_SECRET_KEY` | Stripe secret key (**secret**) |
| `STRIPE_WEBHOOK_SECRET` | Webhook signing secret (**secret**) |
| `AI_API_KEY` | Gemini API key — backend only, never echoed (**secret**) |
| `AI_MODEL` | e.g. `gemini-3.1-flash-lite` |
| `AI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/models` |
| `ADMIN_EMAIL` | Target of the one-time `promote-admin` script |

Never commit `.env` — it is gitignored, and secrets are never logged or returned.

### 3. Run

```bash
npm run dev     # nodemon, http://localhost:5000
```

```bash
# one-time admin seeding (after signing up with ADMIN_EMAIL):
npm run promote-admin
```

Local payment testing needs a second terminal:

```bash
stripe listen --forward-to localhost:5000/api/webhooks/stripe \
  --events checkout.session.completed,checkout.session.expired
# copy the printed whsec_… into .env as STRIPE_WEBHOOK_SECRET
```

---

## 📁 Project Structure

```text
pixelmart-server/
├── index.js              # Vercel entry (exports app, no listen)
├── vercel.json           # Vercel deployment configuration
├── scripts/              # promote-admin (one-time seeding)
├── docs/                 # implementation plan, schema, API contract, openapi
└── src/
    ├── app.js            # CORS, raw webhook body, json, routes, 404, errors
    ├── server.js         # local dev listen
    ├── config/           # env validation, db connection + index guard, constants
    ├── routes/           # method + path + middleware only (no logic)
    ├── controllers/      # validate input, call ONE service, return ApiResponse
    ├── services/         # all MongoDB/Stripe/AI work + ownership checks
    ├── middleware/       # verifyToken, requireRole, rate limits, 404, errors
    └── utils/            # ApiError, ApiResponse, validate, sanitize, pagination…
```

Strict layering: **routes → controllers → services → config/middleware/utils.**

---

## 🔐 Authentication

- Better Auth runs in the Next.js app (`admin()` + `jwt()` plugins, MongoDB adapter).
- This API never sees a password: it receives `Authorization: Bearer <JWT>` and
  verifies it **offline** against `GET {BETTER_AUTH_URL}/api/auth/jwks` (EdDSA), with
  an optional HS256 shared-secret fallback.
- The user is then **re-loaded from the database on every request** — blocked status
  or role changes apply immediately, and the DB role always wins over the token claim.

---

## 🧪 Quality Checks

There is no test framework in the dependency list — verification is manual and
checklist-driven (plan §14): envelope consistency for every status code, security
probes (role escalation, price tampering, cross-user ids, blocked users, duplicate
webhooks), `explain("executionStats")` IXSCAN spot-checks, exactly-eight collections,
and a live §14 deployment pass. The deployment pass is complete on the production
app: health/CORS/session-reload smoke tests, a full Stripe E2E (test card → hosted
checkout → webhook → order `paid` with `totalSales` +1 exactly once, redelivery-safe),
and AI recommendations exercised live with the key held server-side.

---

## 🚀 Deployment

The backend deploys on **Vercel** as a single Express function (`index.js` +
`vercel.json`), keeping the webhook path stable.

1. Import this repo in Vercel (framework preset: **Other**).
2. Set the environment variables above (use the production `CLIENT_URL` /
   `BETTER_AUTH_URL` = live frontend origin).
3. Confirm `GET https://<api-domain>/api/health` → `{"status":"OK"}`.
4. Stripe Dashboard → Developers → Webhooks → add
   `https://<api-domain>/api/webhooks/stripe` for events
   `checkout.session.completed` + `checkout.session.expired`, then put its signing
   secret into `STRIPE_WEBHOOK_SECRET`.

---

## 🔗 Related Project

**PixelMart frontend** (Next.js + Better Auth):

[**PixelMart Client – GitHub Repository**](https://github.com/Riaz-RZ/pixelmart-client)

---

## 👨‍💻 Developer

**Riazul Islam**

Full Stack Developer in Learning

- GitHub: [@Riaz-RZ](https://github.com/Riaz-RZ)
- LinkedIn: [Riazul Islam](https://www.linkedin.com/in/riazul-islam89)

---

⭐ If you find this project interesting, feel free to explore the repository and share your feedback!

**Built with ❤️ for Digital Creators.**
