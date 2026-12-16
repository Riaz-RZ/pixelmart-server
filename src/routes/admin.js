import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { verifyToken } from '../middleware/verifyToken.js';
import { verifyAdmin } from '../middleware/requireRole.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  listApplications,
  approveApplication,
  rejectApplication,
} from '../controllers/applicationController.js';

const router = Router();

// Every admin route: verifyToken + verifyAdmin (plan §9.6). Later phases
// (users, products, orders, payments, reviews, stats) mount here too.
router.get('/seller-applications', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(listApplications));
router.patch(
  '/seller-applications/:id/approve',
  ensureDatabase,
  verifyToken,
  verifyAdmin,
  asyncHandler(approveApplication)
);
router.patch(
  '/seller-applications/:id/reject',
  ensureDatabase,
  verifyToken,
  verifyAdmin,
  asyncHandler(rejectApplication)
);

export default router;
