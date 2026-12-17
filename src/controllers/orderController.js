// =============================================================================
// Order Controller — HTTP layer for /api/orders. No DB calls: one service
// function per handler, uniform ApiResponse envelope only (AGENTS.md §3).
// =============================================================================

import { ApiResponse } from '../utils/ApiResponse.js';
import * as orderService from '../services/orderService.js';
import { parsePagination } from '../utils/pagination.js';
import { parseOrderStatus } from '../utils/validate.js';

/** POST /api/orders/checkout — 201 { order, checkout: { url } }. */
export async function checkout(req, res) {
  const data = await orderService.checkout(req.user, req.body);
  return ApiResponse.success(res, 'Checkout session created', data, 201);
}

/** GET /api/orders — own purchases, paginated (default limit 10). */
export async function listMyOrders(req, res) {
  const status = parseOrderStatus(req.query.status);
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });

  const data = await orderService.listOwnOrders(req.user, { status, page, limit });
  return ApiResponse.success(res, 'Orders fetched', data);
}

/** GET /api/orders/:id — path id = _id or orderNo; 404 for someone else's. */
export async function getOrder(req, res) {
  const order = await orderService.getOwnOrder(req.user, req.params.id);
  return ApiResponse.success(res, 'Order fetched', { order });
}
