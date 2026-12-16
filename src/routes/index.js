import { Router } from 'express';
import healthRoutes from './health.js';
import categoriesRoutes from './categories.js';
import productsRoutes from './products.js';
import usersRoutes from './users.js';
import sellerApplicationsRoutes from './sellerApplications.js';
import sellerRoutes from './seller.js';
import adminRoutes from './admin.js';

// Every API router mounts here, under /api (see app.js).
const apiRouter = Router();

apiRouter.use('/health', healthRoutes);
apiRouter.use('/categories', categoriesRoutes);
apiRouter.use('/products', productsRoutes);
apiRouter.use('/users', usersRoutes);
apiRouter.use('/seller-applications', sellerApplicationsRoutes);
apiRouter.use('/seller', sellerRoutes);
apiRouter.use('/admin', adminRoutes);

// Later phases mount here: sellers, reviews, orders, payments, ai.

export default apiRouter;
