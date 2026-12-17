// =============================================================================
// Review Controller — HTTP layer for reviews. One service call per handler,
// ApiResponse envelope only (AGENTS §3).
// =============================================================================

import { ApiResponse } from '../utils/ApiResponse.js';
import * as reviewService from '../services/reviewService.js';
import { parsePagination } from '../utils/pagination.js';
import { parseReviewSort, parseMinRating, parseReviewStatus } from '../utils/validate.js';

/** GET /api/products/:id/reviews — public list for the detail page. */
export async function listProductReviews(req, res) {
  const sort = parseReviewSort(req.query.sort);
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });

  const data = await reviewService.listProductReviews(req.params.id, { sort, page, limit });
  return ApiResponse.success(res, 'Reviews fetched', data);
}

/** GET /api/reviews/featured — home section; limit clamped to 4–20 (§6.13). */
export async function featuredReviews(req, res) {
  const raw = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(raw) ? Math.min(Math.max(raw, 4), 20) : 8;

  const data = await reviewService.featuredReviews(limit);
  return ApiResponse.success(res, 'Reviews fetched', data);
}

/** GET /api/reviews/me — own reviews (buyer dashboard). */
export async function listMyReviews(req, res) {
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });

  const data = await reviewService.listMyReviews(req.user, { page, limit });
  return ApiResponse.success(res, 'Reviews fetched', data);
}

/** POST /api/reviews — verified-purchase submit; 201 { review, productRating }. */
export async function createReview(req, res) {
  const data = await reviewService.createReview(req.user, req.body);
  return ApiResponse.success(res, 'Review submitted', data, 201);
}

/** PATCH /api/reviews/:id — author edit; recomputes the product rating. */
export async function updateReview(req, res) {
  const data = await reviewService.updateReview(req.user, req.params.id, req.body);
  return ApiResponse.success(res, 'Review updated', data);
}

/** DELETE /api/reviews/:id — author delete; recomputes the product rating. */
export async function deleteReview(req, res) {
  const data = await reviewService.deleteReview(req.user, req.params.id);
  return ApiResponse.success(res, 'Review deleted', data);
}

/** GET /api/seller/reviews — read-only reviews on own products. */
export async function listSellerReviews(req, res) {
  const rating = parseMinRating(req.query.rating, 'rating');
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const productId = typeof req.query.productId === 'string' && req.query.productId.trim()
    ? req.query.productId.trim()
    : undefined;

  const data = await reviewService.listSellerReviews(req.user, { productId, rating, page, limit });
  return ApiResponse.success(res, 'Reviews fetched', data);
}

/** GET /api/admin/reviews — moderation list. */
export async function listAdminReviews(req, res) {
  const status = parseReviewStatus(req.query.status);
  const productId = typeof req.query.productId === 'string' && req.query.productId.trim()
    ? req.query.productId.trim()
    : undefined;
  const rating = parseMinRating(req.query.rating, 'rating');
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });

  const data = await reviewService.listAdminReviews({ status, productId, rating, page, limit });
  return ApiResponse.success(res, 'Reviews fetched', data);
}

/** DELETE /api/admin/reviews/:id — soft remove, reason required (5–500). */
export async function removeAdminReview(req, res) {
  const data = await reviewService.removeAdminReview(req.params.id, req.body, req.user.id);
  return ApiResponse.success(res, 'Review removed', data);
}

/** PATCH /api/admin/reviews/:id/restore — back to active. */
export async function restoreAdminReview(req, res) {
  const data = await reviewService.restoreAdminReview(req.params.id);
  return ApiResponse.success(res, 'Review restored', data);
}
