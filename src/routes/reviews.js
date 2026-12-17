import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { verifyToken } from '../middleware/verifyToken.js';
import { verifyBuyer } from '../middleware/requireRole.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  featuredReviews,
  listMyReviews,
  createReview,
  updateReview,
  deleteReview,
} from '../controllers/reviewController.js';

const router = Router();

// Reviews (contract §6.13). The literal routes (/featured, /me) MUST be
// registered before /:id — Express matches in registration order.
// Writes are buyer-only; ownership (author) checks live in the service (403).
router.get('/featured', ensureDatabase, asyncHandler(featuredReviews));
router.get('/me', ensureDatabase, verifyToken, verifyBuyer, asyncHandler(listMyReviews));
router.post('/', ensureDatabase, verifyToken, verifyBuyer, asyncHandler(createReview));
router.patch('/:id', ensureDatabase, verifyToken, verifyBuyer, asyncHandler(updateReview));
router.delete('/:id', ensureDatabase, verifyToken, verifyBuyer, asyncHandler(deleteReview));

export default router;
