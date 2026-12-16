import { Router } from 'express';
import healthRoutes from './health.js';

// Every API router mounts here, under /api (see app.js).
const apiRouter = Router();

apiRouter.use('/health', healthRoutes);

// Later phases mount here: categories, products, sellers, reviews, users,
// orders, payments, downloads, seller-applications, seller, admin, ai.

export default apiRouter;
