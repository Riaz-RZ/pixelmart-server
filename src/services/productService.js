import { ObjectId } from 'mongodb';
import { ApiError } from '../utils/ApiError.js';
import { getCollection } from '../config/db.js';
import { COLLECTIONS } from '../config/constants.js';
import { buildPagination } from '../utils/pagination.js';
import { buildProductQuery, buildSearchFilter, SORT_MAP } from '../utils/queryBuilder.js';
import { toUserId } from './userService.js';

// Every product write goes through this service (seller edits, admin
// moderation; the webhook will bump counters in Phase 6). Ownership checks
// always compare against the caller id that came from the verified JWT —
// never against ids in the request payload (AGENTS.md §1).

/** Fields a seller may write (allowlist — anything else is dropped). */
export const UPDATABLE_PRODUCT_FIELDS = Object.freeze([
  'name',
  'category',
  'software',
  'shortDescription',
  'fullDescription',
  'thumbnail',
  'previewImages',
  'regularPrice',
  'discountPrice',
  'tags',
]);

/** Editing one of these re-opens moderation: status → pending (schema §6.3). */
const IMPORTANT_FIELDS = Object.freeze([
  'name',
  'category',
  'regularPrice',
  'discountPrice',
  'shortDescription',
  'fullDescription',
  'tags',
  'software',
]);

// Whitelisted sort → Mongo sort spec now lives in utils/queryBuilder.js
// (SORT_MAP — single source of truth shared with the public Explore builder).

// One projection for every read; the serializer strips fields per audience
// (public / owner / admin — contract §5.2).
const PRODUCT_PROJECTION = Object.freeze({
  sellerId: 1,
  sellerName: 1,
  name: 1,
  category: 1,
  software: 1,
  shortDescription: 1,
  fullDescription: 1,
  thumbnail: 1,
  previewImages: 1,
  regularPrice: 1,
  discountPrice: 1,
  effectivePrice: 1,
  tags: 1,
  status: 1,
  rejectionReason: 1,
  reviewedAt: 1,
  reviewedBy: 1,
  totalSales: 1,
  rating: 1,
  versions: 1,
  createdAt: 1,
  updatedAt: 1,
});

// List/section reads (Explore, featured, trending, recent, by-ids): the
// summary serializer never emits fullDescription or moderation fields, so we
// never drag the (up to 5000-char) body across the wire for a card list.
const SUMMARY_PROJECTION = Object.freeze({
  sellerId: 1,
  sellerName: 1,
  name: 1,
  category: 1,
  software: 1,
  shortDescription: 1,
  thumbnail: 1,
  previewImages: 1,
  regularPrice: 1,
  discountPrice: 1,
  effectivePrice: 1,
  tags: 1,
  status: 1,
  totalSales: 1,
  rating: 1,
  createdAt: 1,
});

function toProductId(productId) {
  return new ObjectId(productId);
}

/**
 * Response projection by audience (contract §5.2):
 * public  → catalog fields only;
 * owner   → + rejectionReason / reviewedAt / versions[];
 * admin   → + reviewedBy as well.
 */
export function serializeProduct(doc, audience = 'public') {
  const out = {
    _id: doc._id.toString(),
    sellerId: doc.sellerId.toString(),
    sellerName: doc.sellerName,
    name: doc.name,
    category: doc.category,
    software: doc.software ?? null,
    shortDescription: doc.shortDescription,
    fullDescription: doc.fullDescription,
    thumbnail: doc.thumbnail,
    previewImages: doc.previewImages ?? [],
    regularPrice: doc.regularPrice,
    discountPrice: doc.discountPrice ?? null,
    effectivePrice: doc.effectivePrice,
    tags: doc.tags ?? [],
    status: doc.status,
    totalSales: doc.totalSales ?? 0,
    rating: doc.rating ?? { avg: 0, count: 0 },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };

  if (audience !== 'public') {
    out.rejectionReason = doc.rejectionReason ?? null;
    out.reviewedAt = doc.reviewedAt ?? null;
    if (Array.isArray(doc.versions) && doc.versions.length > 0) out.versions = doc.versions;
  }
  if (audience === 'admin') {
    out.reviewedBy = doc.reviewedBy ? doc.reviewedBy.toString() : null;
  }
  return out;
}

/**
 * ProductSummary (contract §5.2 / openapi): the public card projection used
 * by every catalog list — no fullDescription, no moderation fields, no
 * updatedAt (public callers only ever see approved products).
 */
export function serializeProductSummary(doc) {
  return {
    _id: doc._id.toString(),
    sellerId: doc.sellerId.toString(),
    sellerName: doc.sellerName,
    name: doc.name,
    category: doc.category,
    software: doc.software ?? null,
    shortDescription: doc.shortDescription,
    thumbnail: doc.thumbnail,
    previewImages: doc.previewImages ?? [],
    regularPrice: doc.regularPrice,
    discountPrice: doc.discountPrice ?? null,
    effectivePrice: doc.effectivePrice,
    tags: doc.tags ?? [],
    rating: doc.rating ?? { avg: 0, count: 0 },
    totalSales: doc.totalSales ?? 0,
    status: doc.status,
    createdAt: doc.createdAt,
  };
}

function buildOwnerFilter(sellerId, { status, q } = {}) {
  const filter = { sellerId: toUserId(sellerId) };
  if (status) filter.status = status;
  if (q) filter.$or = buildSearchFilter(q, ['name', 'shortDescription', 'tags']);
  return filter;
}

/** Load one product and enforce ownership: missing → 404, not mine → 403. */
async function loadOwnedProduct(sellerId, productId) {
  const doc = await getCollection(COLLECTIONS.PRODUCTS).findOne(
    { _id: toProductId(productId) },
    { projection: PRODUCT_PROJECTION }
  );
  if (!doc) throw ApiError.notFound('Product not found');
  if (doc.sellerId.toString() !== String(sellerId)) {
    throw ApiError.forbidden('You do not own this product');
  }
  return doc;
}

/** Shared price invariant for create + update (business rule → service). */
function assertDiscountBelowRegular(regularPrice, discountPrice) {
  if (discountPrice !== undefined && discountPrice !== null && discountPrice >= regularPrice) {
    throw ApiError.badRequest('discountPrice must be less than regularPrice');
  }
}

/* ============================== Seller CRUD ============================== */

/**
 * POST /api/seller/products — validated payload in, `pending` product out.
 * The cover image URL (ImgBB, uploaded by the browser) is validated, never
 * proxied; effectivePrice and sellerName are denormalized server-side.
 */
export async function createProduct(sellerId, input) {
  assertDiscountBelowRegular(input.regularPrice, input.discountPrice);

  const users = getCollection(COLLECTIONS.USERS);
  const seller = await users.findOne(
    { _id: toUserId(sellerId) },
    { projection: { name: 1, storeName: 1 } }
  );
  if (!seller) throw ApiError.unauthenticated('The user no longer exists');

  const now = new Date();
  const doc = {
    sellerId: toUserId(sellerId),
    sellerName: seller.storeName || seller.name || 'Seller',
    name: input.name,
    category: input.category,
    shortDescription: input.shortDescription,
    fullDescription: input.fullDescription,
    thumbnail: input.thumbnail,
    regularPrice: input.regularPrice,
    effectivePrice: input.discountPrice ?? input.regularPrice,
    tags: input.tags,
    status: 'pending',
    totalSales: 0,
    rating: { avg: 0, count: 0 },
    createdAt: now,
    updatedAt: now,
  };
  if (input.software !== undefined) doc.software = input.software;
  if (input.previewImages !== undefined) doc.previewImages = input.previewImages;
  if (input.discountPrice !== undefined) doc.discountPrice = input.discountPrice;

  const result = await getCollection(COLLECTIONS.PRODUCTS).insertOne(doc);
  return serializeProduct({ ...doc, _id: result.insertedId }, 'owner');
}

/** GET /api/seller/products — own products only, all statuses, paginated. */
export async function listOwnProducts(sellerId, { status, q, sort, page, limit, skip }) {
  const filter = buildOwnerFilter(sellerId, { status, q });
  const sortSpec = SORT_MAP[sort] ?? SORT_MAP.newest;

  const products = getCollection(COLLECTIONS.PRODUCTS);
  // Page query and count run in parallel (AGENTS.md §8.4).
  const [total, docs] = await Promise.all([
    products.countDocuments(filter),
    products
      .find(filter, { projection: PRODUCT_PROJECTION })
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .toArray(),
  ]);

  return {
    products: docs.map((doc) => serializeProduct(doc, 'owner')),
    pagination: buildPagination(total, page, limit),
  };
}

/** GET /api/seller/products/:id — owner projection incl. rejectionReason. */
export async function getOwnProduct(sellerId, productId) {
  const doc = await loadOwnedProduct(sellerId, productId);
  return serializeProduct(doc, 'owner');
}

/**
 * PATCH /api/seller/products/:id — allowlisted subset only. An important-field
 * edit resets status → pending and clears rejectionReason (assignment rule);
 * thumbnail/preview edits keep the current status.
 */
export async function updateProduct(sellerId, productId, patch) {
  const products = getCollection(COLLECTIONS.PRODUCTS);
  const doc = await loadOwnedProduct(sellerId, productId);

  // Cross-field price rule against the MERGED document (patch ?? stored).
  const nextRegular = 'regularPrice' in patch ? patch.regularPrice : doc.regularPrice;
  const nextDiscount = 'discountPrice' in patch ? patch.discountPrice : doc.discountPrice;
  assertDiscountBelowRegular(nextRegular, nextDiscount);

  const now = new Date();
  const $set = { ...patch, updatedAt: now };

  if ('regularPrice' in patch || 'discountPrice' in patch) {
    $set.effectivePrice = nextDiscount ?? nextRegular;
  }

  const importantEdit = IMPORTANT_FIELDS.some((field) => field in patch);
  if (importantEdit) {
    $set.status = 'pending';
    $set.rejectionReason = null;
  }

  await products.updateOne({ _id: doc._id }, { $set });

  // Schema §8.1: review productTitle snapshots follow a rename (single place
  // where a product name can change — admin moderation never edits names).
  if (typeof patch.name === 'string' && patch.name !== doc.name) {
    await getCollection(COLLECTIONS.REVIEWS).updateMany(
      { productId: doc._id },
      { $set: { productTitle: patch.name } }
    );
  }

  const updated = await products.findOne({ _id: doc._id }, { projection: PRODUCT_PROJECTION });
  return serializeProduct(updated, 'owner');
}

/**
 * DELETE /api/seller/products/:id — sold products are archived (history is
 * kept through the order snapshots); never-sold products are hard-deleted.
 * Returns `{ product }` when archived, `{ deleted: true }` when removed.
 */
export async function deleteProduct(sellerId, productId) {
  const products = getCollection(COLLECTIONS.PRODUCTS);
  const doc = await loadOwnedProduct(sellerId, productId);

  if (doc.totalSales > 0) {
    if (doc.status !== 'archived') {
      const now = new Date();
      await products.updateOne(
        { _id: doc._id },
        { $set: { status: 'archived', updatedAt: now } }
      );
      doc.status = 'archived';
      doc.updatedAt = now;
    }
    return { product: serializeProduct(doc, 'owner') };
  }

  await products.deleteOne({ _id: doc._id });
  return { deleted: true };
}

/* ============================== Public read ============================== */

/** GET /api/products/:id — approved only; anything else is a flat 404. */
export async function getPublicProduct(productId) {
  const doc = await getCollection(COLLECTIONS.PRODUCTS).findOne(
    { _id: toProductId(productId), status: 'approved' },
    { projection: PRODUCT_PROJECTION }
  );
  if (!doc) throw ApiError.notFound('Product not found');
  return serializeProduct(doc, 'public');
}

/* ======================= Public catalog (Explore) ======================== */

/**
 * GET /api/products — Challenge-1: search + filters + sort + pagination all
 * merge into ONE filter/sort pair (queryBuilder), and the page query runs in
 * parallel with countDocuments so `total` is always the filtered count
 * (plan §8.1, AGENTS.md §8.4).
 */
export async function searchProducts({ page, limit, skip, ...filters }) {
  const { filter, sort } = buildProductQuery(filters);
  const products = getCollection(COLLECTIONS.PRODUCTS);

  const [total, docs] = await Promise.all([
    products.countDocuments(filter),
    products
      .find(filter, { projection: SUMMARY_PROJECTION })
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .toArray(),
  ]);

  return {
    products: docs.map((doc) => serializeProductSummary(doc)),
    pagination: buildPagination(total, page, limit),
  };
}

/**
 * Shared section query (featured/trending/recent): the same builder, one
 * whitelisted sort and a server-clamped limit — sections return a plain
 * `data: { products }` without pagination (contract §4.2).
 */
async function querySection(sortKey, limit) {
  const { filter, sort } = buildProductQuery({ sort: sortKey });
  const docs = await getCollection(COLLECTIONS.PRODUCTS)
    .find(filter, { projection: SUMMARY_PROJECTION })
    .sort(sort)
    .limit(limit)
    .toArray();

  return { products: docs.map((doc) => serializeProductSummary(doc)) };
}

/** GET /api/products/featured — fixed 6 newest approved (openapi). */
export function getFeaturedProducts() {
  return querySection('newest', 6);
}

/** GET /api/products/trending — by totalSales; limit clamped to 1–20, default 8. */
export function getTrendingProducts(limit) {
  return querySection('best_selling', limit);
}

/** GET /api/products/recent — by createdAt desc; limit clamped, default 8. */
export function getRecentProducts(limit) {
  return querySection('newest', limit);
}

/**
 * GET /api/products/by-ids — ≤3 ids for the comparison widget (contract
 * §6.8). Approved only: missing or non-approved ids are silently omitted
 * while the REQUEST ORDER is preserved.
 */
export async function getProductsByIds(ids) {
  const docs = await getCollection(COLLECTIONS.PRODUCTS)
    .find(
      { _id: { $in: ids.map((id) => toProductId(id)) }, status: 'approved' },
      { projection: SUMMARY_PROJECTION }
    )
    .toArray();

  const found = new Map(docs.map((doc) => [doc._id.toString(), doc]));
  const products = ids
    .map((id) => found.get(id))
    .filter((doc) => doc !== undefined)
    .map((doc) => serializeProductSummary(doc));

  return { products };
}

/* =========================== Admin moderation ============================ */

/** GET /api/admin/products — every status; search/filter/paginate. */
export async function listProductsForAdmin({ status, category, q, page, limit, skip }) {
  const filter = {};
  if (status) filter.status = status;
  if (category) filter.category = category;
  if (q) filter.$or = buildSearchFilter(q, ['name', 'sellerName', 'tags']);

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const [total, docs] = await Promise.all([
    products.countDocuments(filter),
    products
      .find(filter, { projection: PRODUCT_PROJECTION })
      .sort(SORT_MAP.newest)
      .skip(skip)
      .limit(limit)
      .toArray(),
  ]);

  return {
    products: docs.map((doc) => serializeProduct(doc, 'admin')),
    pagination: buildPagination(total, page, limit),
  };
}

/** GET /api/admin/products/:id — full admin projection. */
export async function getProductForAdmin(productId) {
  const doc = await getCollection(COLLECTIONS.PRODUCTS).findOne(
    { _id: toProductId(productId) },
    { projection: PRODUCT_PROJECTION }
  );
  if (!doc) throw ApiError.notFound('Product not found');
  return serializeProduct(doc, 'admin');
}

/**
 * One moderation write: set the fields, then re-read for the response.
 * 404 when the product does not exist; the admin role gate already ran, and
 * sellers can never reach these routes at all (plan §7.1).
 */
async function moderateProduct(productId, fields) {
  const products = getCollection(COLLECTIONS.PRODUCTS);
  const _id = toProductId(productId);

  const result = await products.updateOne(
    { _id },
    { $set: { ...fields, updatedAt: new Date() } }
  );
  if (result.matchedCount === 0) throw ApiError.notFound('Product not found');

  const doc = await products.findOne({ _id }, { projection: PRODUCT_PROJECTION });
  return serializeProduct(doc, 'admin');
}

/** PATCH /api/admin/products/:id/approve — clears rejection fields. */
export function approveProduct(productId, adminId) {
  return moderateProduct(productId, {
    status: 'approved',
    rejectionReason: null,
    reviewedAt: new Date(),
    reviewedBy: toUserId(adminId),
  });
}

/** PATCH /api/admin/products/:id/reject — reason stored, shown to seller. */
export function rejectProduct(productId, adminId, reason) {
  return moderateProduct(productId, {
    status: 'rejected',
    rejectionReason: reason,
    reviewedAt: new Date(),
    reviewedBy: toUserId(adminId),
  });
}

/** PATCH /api/admin/products/:id/archive — hidden from the public catalog. */
export function archiveProduct(productId) {
  return moderateProduct(productId, { status: 'archived' });
}

/** PATCH /api/admin/products/:id/restore — back to pending for re-approval. */
export function restoreProduct(productId) {
  return moderateProduct(productId, { status: 'pending', rejectionReason: null });
}

/** DELETE /api/admin/products/:id — unconditional hard delete (admin override). */
export async function deleteProductByAdmin(productId) {
  const result = await getCollection(COLLECTIONS.PRODUCTS).deleteOne({
    _id: toProductId(productId),
  });
  if (result.deletedCount === 0) throw ApiError.notFound('Product not found');
  return { deleted: true };
}
