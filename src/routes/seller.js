import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { verifyToken } from '../middleware/verifyToken.js';
import { verifySeller } from '../middleware/requireRole.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  listMyProducts,
  createMyProduct,
  getMyProduct,
  updateMyProduct,
  deleteMyProduct,
} from '../controllers/sellerProductController.js';
import { listSellerReviews } from '../controllers/reviewController.js';
import {
  getSellerStats,
  getSellerSales,
  getSellerEarnings,
} from '../controllers/dashboardController.js';
import { updateSellerProfile } from '../controllers/userController.js';

const router = Router();

// Seller dashboard (plan §9.5): verifyToken → verifySeller → controller.
// Ownership of the specific product is checked inside the service (403).
// Later phases mount sales/earnings/stats/profile here too.
router.get('/products', ensureDatabase, verifyToken, verifySeller, asyncHandler(listMyProducts));
router.post('/products', ensureDatabase, verifyToken, verifySeller, asyncHandler(createMyProduct));
router.get(
  '/products/:id',
  ensureDatabase,
  verifyToken,
  verifySeller,
  asyncHandler(getMyProduct)
);
router.patch(
  '/products/:id',
  ensureDatabase,
  verifyToken,
  verifySeller,
  asyncHandler(updateMyProduct)
);
router.delete(
  '/products/:id',
  ensureDatabase,
  verifyToken,
  verifySeller,
  asyncHandler(deleteMyProduct)
);

// Reviews on own products — READ-ONLY (contract §6.14: no mutation rights).
router.get('/reviews', ensureDatabase, verifyToken, verifySeller, asyncHandler(listSellerReviews));
router.get('/sales', ensureDatabase, verifyToken, verifySeller, asyncHandler(getSellerSales));
router.get('/earnings', ensureDatabase, verifyToken, verifySeller, asyncHandler(getSellerEarnings));
router.get('/stats', ensureDatabase, verifyToken, verifySeller, asyncHandler(getSellerStats));
router.patch('/profile', ensureDatabase, verifyToken, verifySeller, asyncHandler(updateSellerProfile));

export default router;
