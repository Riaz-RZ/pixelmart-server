import { ApiResponse } from '../utils/ApiResponse.js';
import { CATEGORIES } from '../config/constants.js';

/**
 * GET /api/categories — the constant category list (contract §6.7).
 * There is deliberately no categories collection: the six-collection rule
 * keeps categories in config, and this endpoint only mirrors it.
 */
export async function listCategories(req, res) {
  return ApiResponse.success(res, 'Categories fetched successfully', {
    categories: CATEGORIES,
  });
}
