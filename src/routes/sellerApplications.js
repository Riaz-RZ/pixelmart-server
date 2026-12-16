import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { verifyToken } from '../middleware/verifyToken.js';
import { verifyBuyer } from '../middleware/requireRole.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { submitApplication, getMyApplication } from '../controllers/applicationController.js';

const router = Router();

// POST: buyers only — sellers/admins get 403; a pending application gives 409.
router.post('/', ensureDatabase, verifyToken, verifyBuyer, asyncHandler(submitApplication));

// GET /me: any authenticated user may read their own status (contract §6.6 = Auth).
router.get('/me', ensureDatabase, verifyToken, asyncHandler(getMyApplication));

export default router;
