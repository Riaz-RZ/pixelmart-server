import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';
import { parseDateBound } from '../utils/validate.js';
import * as dashboardService from '../services/dashboardService.js';

export async function getBuyerStats(req, res) {
  const data = await dashboardService.buyerStats(req.user);
  return ApiResponse.success(res, 'Stats fetched', data);
}

export async function getSellerStats(req, res) {
  const data = await dashboardService.sellerStats(req.user);
  return ApiResponse.success(res, 'Stats fetched', data);
}

export async function getSellerSales(req, res) {
  const from = parseDateBound(req.query.from, 'from');
  const to = parseDateBound(req.query.to, 'to');
  if (from && to && from > to) throw ApiError.badRequest('from must be before to');
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const data = await dashboardService.sellerSales(req.user, { from, to, page, limit });
  return ApiResponse.success(res, 'Sales fetched', data);
}

export async function getSellerEarnings(req, res) {
  const from = parseDateBound(req.query.from, 'from');
  const to = parseDateBound(req.query.to, 'to');
  if (from && to && from > to) throw ApiError.badRequest('from must be before to');
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const data = await dashboardService.sellerEarnings(req.user, { from, to, page, limit });
  return ApiResponse.success(res, 'Earnings fetched', data);
}

export async function getAdminStats(req, res) {
  const data = await dashboardService.adminStats();
  return ApiResponse.success(res, 'Stats fetched', data);
}
