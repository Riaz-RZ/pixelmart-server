import { Router } from 'express';
import healthRoutes from './health.js';
import usersRoutes from './users.js';

// Every API router mounts here, under /api (see app.js).
const apiRouter = Router();

apiRouter.use('/health', healthRoutes);
apiRouter.use('/users', usersRoutes);

// Later phases mount here: categories, products, sellers, reviews,
// orders, payments, downloads, seller-applications, seller, admin, ai.

export default apiRouter;
