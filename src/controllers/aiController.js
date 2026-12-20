import { ApiResponse } from '../utils/ApiResponse.js';
import {
  assertPlainObject,
  optionalNumber,
  requiredString,
} from '../utils/validate.js';
import * as aiService from '../services/aiService.js';

/**
 * POST /api/ai/recommendations (contract §6.16) — public, rate-limited.
 * Shape-only validation lives here (AGENTS §3: controllers validate, services
 * do the work); ranking and the provider call belong to aiService.
 */
export async function getRecommendations(req, res) {
  const body = assertPlainObject(req.body);
  const query = requiredString(body.query, 'query', { min: 2, max: 300, trim: true });
  const limit = optionalNumber(body.limit, 'limit', { min: 1, max: 12 }) ?? 6;

  const data = await aiService.recommend(query, limit);
  return ApiResponse.success(res, 'Recommendations fetched', data);
}
