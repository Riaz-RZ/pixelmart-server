import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  listProducts,
  getFeaturedProducts,
  getTrendingProducts,
  getRecentProducts,
  getProductsByIds,
  getProduct,
} from '../controllers/productController.js';
import { listProductReviews } from '../controllers/reviewController.js';

const router = Router();

// Public product reads (contract §6.8). The literal section routes MUST be
// registered BEFORE `/:id` — Express matches in registration order, so a
// param route would otherwise swallow /featured, /trending, /recent, /by-ids.
router.get('/', ensureDatabase, asyncHandler(listProducts));
router.get('/featured', ensureDatabase, asyncHandler(getFeaturedProducts));
router.get('/trending', ensureDatabase, asyncHandler(getTrendingProducts));
router.get('/recent', ensureDatabase, asyncHandler(getRecentProducts));
router.get('/by-ids', ensureDatabase, asyncHandler(getProductsByIds));
router.get('/:id/reviews', ensureDatabase, asyncHandler(listProductReviews));
router.get('/:id', ensureDatabase, asyncHandler(getProduct));

export default router;
