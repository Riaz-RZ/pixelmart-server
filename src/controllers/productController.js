import { ApiResponse } from '../utils/ApiResponse.js';
import {
  assertObjectId,
  parseCategoryFilter,
  parseIdsList,
  parseMinRating,
  parsePriceBound,
  parseSearchTerm,
  parseSoftware,
  parseSortOption,
} from '../utils/validate.js';
import { parsePagination, parseSectionLimit } from '../utils/pagination.js';
import * as productService from '../services/productService.js';

// Public catalog reads (contract §6.8). Every param is parsed/validated
// here (shape), then ONE service call builds the composed Mongo query.

/**
 * GET /api/products — the Challenge-1 endpoint: q + category + price range +
 * minRating + software + sort + page/limit compose into a single query whose
 * `pagination.total` reflects the filtered count.
 */
export async function listProducts(req, res) {
  const filters = {
    q: parseSearchTerm(req.query.q),
    category: parseCategoryFilter(req.query.category),
    minPrice: parsePriceBound(req.query.minPrice, 'minPrice'),
    maxPrice: parsePriceBound(req.query.maxPrice, 'maxPrice'),
    minRating: parseMinRating(req.query.minRating),
    software: parseSoftware(req.query.software),
    sort: parseSortOption(req.query.sort),
  };
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 12, maxLimit: 50 });

  const { products, pagination } = await productService.searchProducts({
    ...filters,
    page,
    limit,
    skip,
  });

  return ApiResponse.success(res, 'Products fetched successfully', { products, pagination });
}

/** GET /api/products/featured — fixed 6, no params, no pagination. */
export async function getFeaturedProducts(req, res) {
  const { products } = await productService.getFeaturedProducts();
  return ApiResponse.success(res, 'Featured products fetched successfully', { products });
}

/** GET /api/products/trending — by totalSales; limit clamped to 1–20 (default 8). */
export async function getTrendingProducts(req, res) {
  const limit = parseSectionLimit(req.query);
  const { products } = await productService.getTrendingProducts(limit);
  return ApiResponse.success(res, 'Trending products fetched successfully', { products });
}

/** GET /api/products/recent — newest first; limit clamped (default 8). */
export async function getRecentProducts(req, res) {
  const limit = parseSectionLimit(req.query);
  const { products } = await productService.getRecentProducts(limit);
  return ApiResponse.success(res, 'Recent products fetched successfully', { products });
}

/** GET /api/products/by-ids?ids= — 1–3 ids, request order kept (comparison). */
export async function getProductsByIds(req, res) {
  const ids = parseIdsList(req.query.ids);
  const { products } = await productService.getProductsByIds(ids);
  return ApiResponse.success(res, 'Products fetched successfully', { products });
}

/** GET /api/products/:id — public detail, approved products only (contract §6.8). */
export async function getProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const product = await productService.getPublicProduct(id);
  return ApiResponse.success(res, 'Product fetched successfully', { product });
}
