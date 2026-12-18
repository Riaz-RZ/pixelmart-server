import { ApiResponse } from '../utils/ApiResponse.js';
import { assertObjectId } from '../utils/validate.js';
import { parsePagination, parseSectionLimit } from '../utils/pagination.js';
import * as sellerService from '../services/sellerService.js';

export async function getFeaturedSellers(req, res) {
  const limit = parseSectionLimit(req.query, { defaultLimit: 6, maxLimit: 12 });
  const data = await sellerService.getFeaturedSellers(limit);
  return ApiResponse.success(res, 'Featured sellers fetched', data);
}

export async function getPublicSeller(req, res) {
  const id = assertObjectId(req.params.id, 'id');
  const { page, limit } = parsePagination(req.query, { defaultLimit: 12, maxLimit: 50 });
  const data = await sellerService.getPublicSeller(id, { page, limit });
  return ApiResponse.success(res, 'Seller fetched', data);
}
