import { Router } from 'express';
import healthRoutes from './health.js';
import categoriesRoutes from './categories.js';
import productsRoutes from './products.js';
import usersRoutes from './users.js';
import sellerApplicationsRoutes from './sellerApplications.js';
import sellerRoutes from './seller.js';
import adminRoutes from './admin.js';
import ordersRoutes from './orders.js';
import paymentsRoutes, { webhookRouter } from './payments.js';
import reviewsRoutes from './reviews.js';
import sellersRoutes from './sellers.js';
import aiRoutes from './ai.js';

// Every API router mounts here, under /api (see app.js).
const apiRouter = Router();

apiRouter.use('/health', healthRoutes);
apiRouter.use('/categories', categoriesRoutes);
apiRouter.use('/products', productsRoutes);
apiRouter.use('/users', usersRoutes);
apiRouter.use('/seller-applications', sellerApplicationsRoutes);
apiRouter.use('/seller', sellerRoutes);
apiRouter.use('/admin', adminRoutes);
apiRouter.use('/orders', ordersRoutes);
apiRouter.use('/payments', paymentsRoutes);
apiRouter.use('/reviews', reviewsRoutes);
apiRouter.use('/sellers', sellersRoutes);
apiRouter.use('/ai', aiRoutes);

// Stripe webhook: signature is verified over the exact raw bytes, so app.js
// mounts express.raw for '/api/webhooks/stripe' BEFORE express.json().
apiRouter.use('/webhooks', webhookRouter);

export default apiRouter;
