import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { listCategories } from '../controllers/categoryController.js';

const router = Router();

// Static constant list — no DB access and no auth (contract §6.7).
router.get('/', asyncHandler(listCategories));

export default router;
