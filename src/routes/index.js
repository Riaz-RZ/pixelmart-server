import { Router } from 'express';
import healthRoutes from './health.js';
import usersRoutes from './users.js';
import sellerApplicationsRoutes from './sellerApplications.js';
import adminRoutes from './admin.js';

// Every API router mounts here, under /api (see app.js).
const apiRouter = Router();

apiRouter.use('/health', healthRoutes);
apiRouter.use('/users', usersRoutes);
apiRouter.use('/seller-applications', sellerApplicationsRoutes);
apiRouter.use('/admin', adminRoutes);

// Later phases mount here: categories, products, sellers, reviews,
// orders, payments, downloads, seller (dashboard), ai.

export default apiRouter;
