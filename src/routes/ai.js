import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { aiRateLimit } from '../middleware/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getRecommendations } from '../controllers/aiController.js';

const router = Router();

// AI discovery (contract §6.16): public, no auth — the rate limiter is the
// only gate. 10 requests / 5 min / IP, standard envelope on 429.
router.post(
  '/recommendations',
  aiRateLimit,
  ensureDatabase,
  asyncHandler(getRecommendations)
);

export default router;
