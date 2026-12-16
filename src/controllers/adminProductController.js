import { ApiResponse } from '../utils/ApiResponse.js';
import {
  assertObjectId,
  assertPlainObject,
  parseCategoryFilter,
  parseSearchTerm,
  parseStatusFilter,
  requiredString,
} from '../utils/validate.js';
import { parsePagination } from '../utils/pagination.js';
import * as productService from '../services/productService.js';

// Admin product moderation (contract §6.15). Every route is already behind
// verifyToken + verifyAdmin; the service re-checks existence and writes.

/** GET /api/admin/products — all statuses; q/status/category + pagination. */
export async function listProducts(req, res) {
  const status = parseStatusFilter(req.query.status);
  const category = parseCategoryFilter(req.query.category);
  const q = parseSearchTerm(req.query.q);
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });

  const { products, pagination } = await productService.listProductsForAdmin({
    status,
    category,
    q,
    page,
    limit,
    skip,
  });

  return ApiResponse.success(res, 'Products fetched successfully', { products, pagination });
}

/** GET /api/admin/products/:id — full admin projection. */
export async function getProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const product = await productService.getProductForAdmin(id);
  return ApiResponse.success(res, 'Product fetched successfully', { product });
}

/** PATCH /api/admin/products/:id/approve — status → approved. */
export async function approveProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const product = await productService.approveProduct(id, req.user.id);
  return ApiResponse.success(res, 'Product approved', { product });
}

/** PATCH /api/admin/products/:id/reject — reason 5–500 required, shown to seller. */
export async function rejectProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const body = assertPlainObject(req.body);
  const reason = requiredString(body.reason, 'reason', { min: 5, max: 500, trim: true });

  const product = await productService.rejectProduct(id, req.user.id, reason);
  return ApiResponse.success(res, 'Product rejected', { product });
}

/** PATCH /api/admin/products/:id/archive — hidden from the public catalog. */
export async function archiveProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const product = await productService.archiveProduct(id);
  return ApiResponse.success(res, 'Product archived', { product });
}

/** PATCH /api/admin/products/:id/restore — back to pending for re-approval. */
export async function restoreProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const product = await productService.restoreProduct(id);
  return ApiResponse.success(res, 'Product restored', { product });
}

/** DELETE /api/admin/products/:id — hard delete. */
export async function deleteProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const result = await productService.deleteProductByAdmin(id);
  return ApiResponse.success(res, 'Product deleted successfully', result);
}
