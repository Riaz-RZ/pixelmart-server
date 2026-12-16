import { ApiResponse } from '../utils/ApiResponse.js';

/**
 * GET /api/health — liveness only. Reports no DB state, no env, no secrets
 * (contract §6.1: data is exactly { "status": "OK" }).
 */
export function getHealth(req, res) {
  return ApiResponse.success(res, 'Server is healthy', { status: 'OK' });
}
