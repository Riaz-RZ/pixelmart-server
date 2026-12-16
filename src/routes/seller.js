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

const router = Router();

// Seller dashboard (plan §9.5): verifyToken → verifySeller → controller.
// Ownership of the specific product is checked inside the service (403).
// Later phases mount sales/earnings/stats/reviews/profile here too.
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

export default router;
