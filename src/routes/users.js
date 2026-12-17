import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { verifyToken } from '../middleware/verifyToken.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getMe, updateMe } from '../controllers/userController.js';
import { getBuyerStats } from '../controllers/dashboardController.js';
import { verifyBuyer } from '../middleware/requireRole.js';

const router = Router();

// Any authenticated, active user (blocked accounts die in verifyToken with 403).
router.get('/me', ensureDatabase, verifyToken, asyncHandler(getMe));
router.patch('/me', ensureDatabase, verifyToken, asyncHandler(updateMe));
router.get('/me/stats', ensureDatabase, verifyToken, verifyBuyer, asyncHandler(getBuyerStats));

export default router;
