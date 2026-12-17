// =============================================================================
// Payment Controller — /api/payments/status (poller) + the Stripe webhook.
//
// The webhook body is a Buffer (express.raw mounted before express.json), so
// the exact bytes are passed to signature verification: that is what Stripe
// signed. The webhook responses are NOT envelope-shaped (contract §6.11).
// =============================================================================

import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import * as paymentService from '../services/paymentService.js';
import * as orderService from '../services/orderService.js';

/** GET /api/payments/status?sessionId= — boolean only (contract §6.11). */
export async function paymentStatus(req, res) {
  const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
  if (!sessionId) {
    throw ApiError.badRequest('sessionId is required');
  }
  const data = await orderService.isPaymentRecorded(sessionId);
  return ApiResponse.success(res, 'Payment status fetched', data);
}

/**
 * POST /api/webhooks/stripe — raw JSON, signature verified (plan §7.5).
 *   200 { received: true }          handled AND ignored event types
 *   400 { received: false, error }  bad signature / order not found / amount mismatch
 */
export async function stripeWebhook(req, res) {
  if (!Buffer.isBuffer(req.body)) {
    // express.raw did not run — a JSON-parsed body would break the signature.
    res.status(400).json({ received: false, error: 'Invalid webhook payload' });
    return;
  }

  let event;
  try {
    event = paymentService.verifyWebhookEvent(req.body, req.headers['stripe-signature']);
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 400) {
      res.status(400).json({ received: false, error: 'Invalid webhook signature' });
      return;
    }
    throw error; // missing config (503), anything unexpected (500 envelope)
  }

  const outcome = await paymentService.processWebhookEvent(event);

  if (outcome.ok) {
    res.status(200).json({ received: true });
    return;
  }
  // Business failure (unknown order / amount mismatch): logged in the
  // service; 400 makes Stripe retry/alert (plan §7.5).
  res.status(400).json({ received: false, error: 'Order not found or amount mismatch' });
}
