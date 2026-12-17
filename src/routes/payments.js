import { Router } from 'express';
import { ensureDatabase } from '../middleware/ensureDatabase.js';
import { webhookRateLimit } from '../middleware/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { paymentStatus, stripeWebhook } from '../controllers/paymentController.js';

// Two routers from one file — they share the payment domain (plan §7.5).

// GET /api/payments/status — public success-page poller, boolean only.
const paymentsRouter = Router();
paymentsRouter.get('/status', ensureDatabase, asyncHandler(paymentStatus));

// POST /api/webhooks/stripe — no auth: Stripe authenticates via the
// `stripe-signature` header over the raw body. app.js mounts express.raw
// for this exact path BEFORE express.json(); the rate limit is a brake on
// abuse, the signature check is the real gate.
const webhookRouter = Router();
webhookRouter.post('/stripe', ensureDatabase, webhookRateLimit, asyncHandler(stripeWebhook));

export default paymentsRouter;
export { webhookRouter };
