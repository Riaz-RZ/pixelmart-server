import { Router } from 'express';
import { getHealth } from '../controllers/healthController.js';

const router = Router();

// GET /api/health — public liveness probe (contract §6.1).
router.get('/', getHealth);

export default router;
