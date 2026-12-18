import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getFeaturedSellers, getPublicSeller } from '../controllers/sellerController.js';

const router = Router();

router.get('/featured', ensureDatabase, asyncHandler(getFeaturedSellers));
router.get('/:id', ensureDatabase, asyncHandler(getPublicSeller));

export default router;
