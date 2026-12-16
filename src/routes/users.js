import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { verifyToken } from '../middleware/verifyToken.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getMe, updateMe } from '../controllers/userController.js';

const router = Router();

// Any authenticated, active user (blocked accounts die in verifyToken with 403).
router.get('/me', ensureDatabase, verifyToken, asyncHandler(getMe));
router.patch('/me', ensureDatabase, verifyToken, asyncHandler(updateMe));

export default router;
