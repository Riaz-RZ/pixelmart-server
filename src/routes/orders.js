import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { verifyToken } from '../middleware/verifyToken.js';
import { verifyBuyer } from '../middleware/requireRole.js';
import { checkoutRateLimit } from '../middleware/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { checkout, listMyOrders, getOrder } from '../controllers/orderController.js';

const router = Router();

// Orders & checkout (contract §6.10): buyer-only. Checkout is rate limited
// (plan §6.3: 20 / 5 min) and recomputes every amount server-side.
// The literal /checkout MUST be registered before /:id (registration order).
router.post('/checkout', ensureDatabase, verifyToken, verifyBuyer, checkoutRateLimit, asyncHandler(checkout));
router.get('/', ensureDatabase, verifyToken, verifyBuyer, asyncHandler(listMyOrders));
router.get('/:id', ensureDatabase, verifyToken, verifyBuyer, asyncHandler(getOrder));

export default router;
