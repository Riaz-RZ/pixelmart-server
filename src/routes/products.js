import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getProduct } from '../controllers/productController.js';

const router = Router();

// Public product reads. Phase 5 adds the literal section routes
// (featured / trending / recent / by-ids) ABOVE `/:id` — Express matches
// routes in registration order, so a param route must never shadow them.
router.get('/:id', ensureDatabase, asyncHandler(getProduct));

export default router;
