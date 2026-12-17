// =============================================================================
// Review Service — verified-purchase reviews, moderation, rating recompute.
//
// Rules (plan §7.7 / schema §8.1):
//   1. One ACTIVE review per (product, buyer) — the partial unique index in
//      db.js is the race backstop (E11000 → 409).
//   2. Buyer must own a PAID order containing the product (verified server-side).
//   3. A seller may not review their own product.
//   4. Buyers update/delete only their own reviews (403 otherwise).
//   5. Admins soft-remove with a required reason but never edit content.
//
// products.rating {avg,count} is a denormalized counter with a SINGLE writer:
// this service recomputes it from the product's ACTIVE reviews after every
// create/update/delete/removal/restore (schema §9).
// =============================================================================

import { ObjectId } from 'mongodb';
import { getCollection } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { COLLECTIONS } from '../config/constants.js';
import { buildPagination } from '../utils/pagination.js';

// --- Validation (shape — business rules live below) --------------------------

function toObjectId(value, field) {
  if (typeof value !== 'string' || !/^[0-9a-f]{24}$/i.test(value)) {
    throw ApiError.badRequest(`Invalid ${field}`);
  }
  return new ObjectId(value.toLowerCase());
}

/** POST /api/reviews body: { productId, rating 1–5, comment 2–1000 }. */
function parseCreateBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw ApiError.badRequest('Body must be a JSON object');
  }
  const { productId, rating, comment } = body;

  const parsedProductId = toObjectId(productId, 'productId');

  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw ApiError.badRequest('rating must be an integer between 1 and 5');
  }
  if (typeof comment !== 'string') {
    throw ApiError.badRequest('comment must be a string');
  }
  const trimmedComment = comment.trim();
  if (trimmedComment.length < 2 || trimmedComment.length > 1000) {
    throw ApiError.badRequest('comment must be between 2 and 1000 characters');
  }

  return { productId: parsedProductId, rating, comment: trimmedComment };
}

/** PATCH /api/reviews/:id body: at least one of rating / comment (contract §6.13). */
function parseUpdateBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw ApiError.badRequest('Body must be a JSON object');
  }
  const { rating, comment } = body;
  const $set = {};

  if (rating !== undefined) {
    if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw ApiError.badRequest('rating must be an integer between 1 and 5');
    }
    $set.rating = rating;
  }
  if (comment !== undefined) {
    if (typeof comment !== 'string') {
      throw ApiError.badRequest('comment must be a string');
    }
    const trimmed = comment.trim();
    if (trimmed.length < 2 || trimmed.length > 1000) {
      throw ApiError.badRequest('comment must be between 2 and 1000 characters');
    }
    $set.comment = trimmed;
  }

  if (Object.keys($set).length === 0) {
    throw ApiError.badRequest('Provide at least one of: rating, comment');
  }
  return $set;
}

/** Admin removal reason: required, 5–500 chars (AGENTS §5). */
function parseReason(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw ApiError.badRequest('Body must be a JSON object');
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 5 || reason.length > 500) {
    throw ApiError.badRequest('reason must be between 5 and 500 characters');
  }
  return reason;
}

// --- Serializers -------------------------------------------------------------

/**
 * Audience-aware projection (openapi `Review`):
 *   public  → no buyerId / orderId (featured + product detail)
 *   seller  → + buyerId (their customers), still no orderId
 *   author  → + buyerId + orderId (my-reviews dashboard)
 *   admin   → + buyerId + orderId + moderation fields
 */
export function serializeReview(doc, audience = 'public') {
  const out = {
    _id: doc._id.toString(),
    productId: doc.productId.toString(),
    productTitle: doc.productTitle,
    buyerName: doc.buyerName ?? null,
    buyerImage: doc.buyerImage ?? null,
    rating: doc.rating,
    comment: doc.comment,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };

  if (audience !== 'public') out.buyerId = doc.buyerId.toString();
  if (audience === 'author' || audience === 'admin') out.orderId = doc.orderId.toString();
  if (audience === 'admin') {
    out.removalReason = doc.removalReason ?? null;
    out.removedAt = doc.removalAt ?? null;
    out.removedBy = doc.removedBy ? doc.removedBy.toString() : null;
  }
  return out;
}

// --- Rating recompute (single writer, schema §9) -----------------------------

async function recomputeProductRating(productId) {
  const [row] = await getCollection(COLLECTIONS.REVIEWS)
    .aggregate([
      { $match: { productId, status: 'active' } },
      { $group: { _id: '$productId', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
    ])
    .toArray();

  const rating = row
    ? { avg: Math.round(row.avg * 100) / 100, count: row.count }
    : { avg: 0, count: 0 };

  await getCollection(COLLECTIONS.PRODUCTS).updateOne({ _id: productId }, { $set: { rating } });
  return rating;
}

// --- Shared helpers ----------------------------------------------------------

const PRODUCT_PROJECTION = { name: 1, sellerId: 1, status: 1 };

/** Public product gate: missing OR not approved → 404 (no status leak, AGENTS §4). */
async function loadApprovedProduct(productId) {
  const product = await getCollection(COLLECTIONS.PRODUCTS).findOne(
    { _id: productId, status: 'approved' },
    { projection: PRODUCT_PROJECTION }
  );
  if (!product) throw ApiError.notFound('Product not found');
  return product;
}

const REVIEW_SORT_MAP = Object.freeze({
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  rating_desc: { rating: -1, createdAt: -1 },
});

// --- Services ----------------------------------------------------------------

/**
 * POST /api/reviews — eligibility chain (plan §7.7, in order):
 * (a) product approved → 404, (b) own product → 403, (c) paid order → 403,
 * (d) no active review yet → 409 (index backstop on race).
 */
export async function createReview(user, body) {
  const { productId, rating, comment } = parseCreateBody(body);

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const orders = getCollection(COLLECTIONS.ORDERS);
  const reviews = getCollection(COLLECTIONS.REVIEWS);

  // (a)
  const product = await loadApprovedProduct(productId);

  // (b) sellers can never review their own product
  if (product.sellerId.toString() === user.id) {
    throw ApiError.forbidden('You cannot review your own product');
  }

  // (c) verified purchase: a PAID order of this buyer contains the product
  const paidOrder = await orders.findOne(
    { buyerId: new ObjectId(user.id), 'payment.status': 'paid', 'items.productId': productId },
    { projection: { _id: 1 } }
  );
  if (!paidOrder) {
    throw ApiError.forbidden('A verified purchase is required to review this product');
  }

  // Reviewer display: req.user has no image, so one targeted read (schema §8.1).
  const author = await getCollection(COLLECTIONS.USERS).findOne(
    { _id: new ObjectId(user.id) },
    { projection: { image: 1 } }
  );

  const now = new Date();
  const doc = {
    productId,
    productTitle: product.name,
    buyerId: new ObjectId(user.id),
    buyerName: user.name || null,
    buyerImage: author?.image ?? null,
    orderId: paidOrder._id,
    rating,
    comment,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };

  let inserted;
  try {
    const result = await reviews.insertOne(doc);
    inserted = { ...doc, _id: result.insertedId };
  } catch (error) {
    // (d) partial unique index race → the backstop, 409 (plan §7.7)
    if (error?.code === 11000) {
      throw ApiError.conflict('You have already reviewed this product');
    }
    throw error;
  }

  const productRating = await recomputeProductRating(productId);
  return { review: serializeReview(inserted, 'author'), productRating };
}

/** PATCH /api/reviews/:id — author only (403), recomputes the product rating. */
export async function updateReview(user, id, body) {
  const reviewId = toObjectId(id, 'id');
  const $set = parseUpdateBody(body);

  const reviews = getCollection(COLLECTIONS.REVIEWS);
  const doc = await reviews.findOne({ _id: reviewId });
  if (!doc) throw ApiError.notFound('Review not found');
  if (doc.buyerId.toString() !== user.id) {
    throw ApiError.forbidden('You can only edit your own review');
  }

  $set.updatedAt = new Date();
  await reviews.updateOne({ _id: reviewId }, { $set });

  const updated = await reviews.findOne({ _id: reviewId });
  await recomputeProductRating(doc.productId);
  // Contract §6.13: PATCH responds with { review } only (POST adds productRating).
  return { review: serializeReview(updated, 'author') };
}

/** DELETE /api/reviews/:id — author only; the rating is recomputed (schema §9). */
export async function deleteReview(user, id) {
  const reviewId = toObjectId(id, 'id');

  const reviews = getCollection(COLLECTIONS.REVIEWS);
  const doc = await reviews.findOne({ _id: reviewId });
  if (!doc) throw ApiError.notFound('Review not found');
  if (doc.buyerId.toString() !== user.id) {
    throw ApiError.forbidden('You can only delete your own review');
  }

  await reviews.deleteOne({ _id: reviewId });
  await recomputeProductRating(doc.productId);
  return { deleted: true };
}

/** GET /api/products/:id/reviews — public, active only, paginated (§6.8). */
export async function listProductReviews(productId, { sort, page, limit }) {
  const id = toObjectId(productId, 'id');
  await loadApprovedProduct(id); // 404 for missing OR not-approved

  const filter = { productId: id, status: 'active' };
  const reviews = getCollection(COLLECTIONS.REVIEWS);
  const [docs, total] = await Promise.all([
    reviews
      .find(filter)
      .sort(REVIEW_SORT_MAP[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    reviews.countDocuments(filter),
  ]);

  return {
    reviews: docs.map((doc) => serializeReview(doc, 'public')),
    pagination: buildPagination(total, page, limit),
  };
}

/** GET /api/reviews/featured — home section: active, newest, clamped limit. */
export async function featuredReviews(limit) {
  const docs = await getCollection(COLLECTIONS.REVIEWS)
    .find({ status: 'active' })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();

  return { reviews: docs.map((doc) => serializeReview(doc, 'public')) };
}

/** GET /api/reviews/me — own reviews (author projection incl. orderId). */
export async function listMyReviews(user, { page, limit }) {
  const filter = { buyerId: new ObjectId(user.id) };
  const reviews = getCollection(COLLECTIONS.REVIEWS);
  const [docs, total] = await Promise.all([
    reviews
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    reviews.countDocuments(filter),
  ]);

  return {
    reviews: docs.map((doc) => serializeReview(doc, 'author')),
    pagination: buildPagination(total, page, limit),
  };
}

/**
 * GET /api/seller/reviews — read-only view of reviews on the seller's own
 * products (contract §6.14). No mutation rights: sellers never edit/delete.
 */
export async function listSellerReviews(user, { productId, rating, page, limit }) {
  const products = getCollection(COLLECTIONS.PRODUCTS);
  const filter = {};

  if (productId) {
    const id = toObjectId(productId, 'productId');
    const owned = await products.findOne(
      { _id: id, sellerId: new ObjectId(user.id) },
      { projection: { _id: 1 } }
    );
    if (!owned) throw ApiError.notFound('Product not found');
    filter.productId = id;
  } else {
    const ownIds = await products
      .find({ sellerId: new ObjectId(user.id) }, { projection: { _id: 1 } })
      .toArray();
    filter.productId = { $in: ownIds.map((p) => p._id) };
  }
  if (rating !== undefined) filter.rating = rating;

  const reviews = getCollection(COLLECTIONS.REVIEWS);
  const [docs, total] = await Promise.all([
    reviews
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    reviews.countDocuments(filter),
  ]);

  return {
    reviews: docs.map((doc) => serializeReview(doc, 'seller')),
    pagination: buildPagination(total, page, limit),
  };
}

/** GET /api/admin/reviews — moderation list, admin projection (§6.16). */
export async function listAdminReviews({ status, productId, rating, page, limit }) {
  const filter = {};
  if (status) filter.status = status;
  if (productId) filter.productId = toObjectId(productId, 'productId');
  if (rating !== undefined) filter.rating = rating;

  const reviews = getCollection(COLLECTIONS.REVIEWS);
  const [docs, total] = await Promise.all([
    reviews
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    reviews.countDocuments(filter),
  ]);

  return {
    reviews: docs.map((doc) => serializeReview(doc, 'admin')),
    pagination: buildPagination(total, page, limit),
  };
}

/**
 * DELETE /api/admin/reviews/:id — SOFT remove with a required reason.
 * Admins never edit review content (plan §7.7); the rating is recomputed
 * so a removed review stops counting.
 */
export async function removeAdminReview(id, body, adminId) {
  const reviewId = toObjectId(id, 'id');
  const reason = parseReason(body);

  const reviews = getCollection(COLLECTIONS.REVIEWS);
  const doc = await reviews.findOne({ _id: reviewId });
  if (!doc) throw ApiError.notFound('Review not found');

  const now = new Date();
  await reviews.updateOne(
    { _id: reviewId },
    { $set: { status: 'removed', removalReason: reason, removedBy: new ObjectId(adminId), removalAt: now, updatedAt: now } }
  );

  await recomputeProductRating(doc.productId);
  const updated = await reviews.findOne({ _id: reviewId });
  return { review: serializeReview(updated, 'admin') };
}

/**
 * PATCH /api/admin/reviews/:id/restore — back to active; the moderation
 * fields are cleared and the rating recomputed. If the buyer already
 * re-reviewed while removed, the partial unique index rejects the restore
 * (E11000 → 409) instead of creating a duplicate.
 */
export async function restoreAdminReview(id) {
  const reviewId = toObjectId(id, 'id');

  const reviews = getCollection(COLLECTIONS.REVIEWS);
  const doc = await reviews.findOne({ _id: reviewId });
  if (!doc) throw ApiError.notFound('Review not found');

  try {
    await reviews.updateOne(
      { _id: reviewId },
      { $set: { status: 'active', removalReason: null, removedBy: null, removalAt: null, updatedAt: new Date() } }
    );
  } catch (error) {
    if (error?.code === 11000) {
      throw ApiError.conflict('The buyer has already posted a new review for this product');
    }
    throw error;
  }

  await recomputeProductRating(doc.productId);
  const updated = await reviews.findOne({ _id: reviewId });
  return { review: serializeReview(updated, 'admin') };
}
