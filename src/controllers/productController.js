import { ApiResponse } from '../utils/ApiResponse.js';
import { assertObjectId } from '../utils/validate.js';
import * as productService from '../services/productService.js';

/** GET /api/products/:id — public detail, approved products only (contract §6.8). */
export async function getProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const product = await productService.getPublicProduct(id);
  return ApiResponse.success(res, 'Product fetched successfully', { product });
}
