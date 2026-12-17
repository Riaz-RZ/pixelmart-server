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
import {
  listProducts,
  getProduct,
  approveProduct,
  rejectProduct,
  archiveProduct,
  restoreProduct,
  deleteProduct,
} from '../controllers/adminProductController.js';
import {
  listAdminReviews,
  removeAdminReview,
  restoreAdminReview,
} from '../controllers/reviewController.js';
import { getAdminStats } from '../controllers/dashboardController.js';
import {
  listAdminUsers,
  getAdminUser,
  changeAdminUserRole,
  changeAdminUserStatus,
  listAdminOrders,
  getAdminOrder,
  listAdminPayments,
} from '../controllers/adminController.js';
import {
  listCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
} from '../controllers/couponController.js';

const router = Router();

// Every admin route: verifyToken + verifyAdmin (plan §9.6). Later phases
// (users, orders, payments, stats) mount here too.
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

// Product moderation — sellers can never reach these routes (plan §7.1).
router.get('/products', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(listProducts));
router.get('/products/:id', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(getProduct));
router.patch(
  '/products/:id/approve',
  ensureDatabase,
  verifyToken,
  verifyAdmin,
  asyncHandler(approveProduct)
);
router.patch(
  '/products/:id/reject',
  ensureDatabase,
  verifyToken,
  verifyAdmin,
  asyncHandler(rejectProduct)
);
router.patch(
  '/products/:id/archive',
  ensureDatabase,
  verifyToken,
  verifyAdmin,
  asyncHandler(archiveProduct)
);
router.patch(
  '/products/:id/restore',
  ensureDatabase,
  verifyToken,
  verifyAdmin,
  asyncHandler(restoreProduct)
);
router.delete(
  '/products/:id',
  ensureDatabase,
  verifyToken,
  verifyAdmin,
  asyncHandler(deleteProduct)
);

// Review moderation (plan §7.7): soft remove with a required reason + restore.
// Admins never edit review content — only status/reason fields change.
router.get('/reviews', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(listAdminReviews));
router.delete('/reviews/:id', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(removeAdminReview));
router.patch('/reviews/:id/restore', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(restoreAdminReview));

router.get('/stats', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(getAdminStats));
router.get('/users', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(listAdminUsers));
router.get('/users/:id', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(getAdminUser));
router.patch('/users/:id/role', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(changeAdminUserRole));
router.patch('/users/:id/status', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(changeAdminUserStatus));
router.get('/orders', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(listAdminOrders));
router.get('/orders/:id', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(getAdminOrder));
router.get('/payments', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(listAdminPayments));
router.get('/coupons', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(listCoupons));
router.post('/coupons', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(createCoupon));
router.patch('/coupons/:id', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(updateCoupon));
router.delete('/coupons/:id', ensureDatabase, verifyToken, verifyAdmin, asyncHandler(deleteCoupon));

export default router;
