import { ObjectId } from 'mongodb';
import Stripe from 'stripe';
import { ApiError } from '../utils/ApiError.js';
import { requireEnv } from '../config/env.js';
import { getCollection } from '../config/db.js';
import { COLLECTIONS } from '../config/constants.js';
import { logger } from '../utils/logger.js';

// Stripe is the payment source of truth (plan §7.5): this service owns the
// lazy client, the raw-body signature check, and the ONLY transition in the
// entire API that may set payment.status = "paid". No endpoint — not even
// an admin one — can mark an order paid (AGENTS.md §1).

let stripeClient = null;

/** Lazy init (plan §11): the client is built on first use, never at boot. */
export function getStripe() {
  if (!stripeClient) {
    stripeClient = new Stripe(requireEnv('STRIPE_SECRET_KEY'));
  }
  return stripeClient;
}

/* ============================ Checkout session ============================ */

/**
 * Create the hosted Stripe Checkout Session from SERVER-computed line items
 * (plan §7.4 step 5). The order document already exists so its id can ride
 * along in `metadata.orderId` — that is how the webhook finds it later.
 */
export async function createCheckoutSession({ lineItems, orderId, orderNo, buyerEmail, clientUrl }) {
  const stripe = getStripe();
  return stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: line_items(lineItems),
    customer_email: buyerEmail,
    metadata: { orderId, orderNo },
    // The success page polls GET /api/payments/status with this id.
    success_url: `${clientUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientUrl}/checkout/cancel`,
  });
}

// Stripe's option is spelled `line_items`; kept as a tiny helper so the
// call site above reads as a plain spec.
function line_items(lineItems) {
  return lineItems;
}

/* ============================== Webhook ============================== */

/**
 * Verify the `stripe-signature` header against the EXACT raw bytes.
 * Config problems surface as ApiError (→ envelope); a bad signature is an
 * ApiError(400) that the controller turns into the contract's raw
 * non-envelope 400. Only Stripe can pass this (AGENTS.md §1.3).
 */
export function verifyWebhookEvent(rawBody, signatureHeader) {
  let stripe;
  let secret;
  try {
    stripe = getStripe();
    secret = requireEnv('STRIPE_WEBHOOK_SECRET');
  } catch {
    throw ApiError.serviceUnavailable('Payment service is not configured');
  }

  try {
    return stripe.webhooks.constructEvent(rawBody, signatureHeader ?? '', secret);
  } catch {
    throw ApiError.badRequest('Invalid webhook signature');
  }
}

/**
 * Apply one verified event. Returns `{ ok: true }` (→ HTTP 200) or
 * `{ ok: false, error }` (→ HTTP 400 so Stripe retries/alerts, plan §7.5).
 * Business failures are logged and returned — only unexpected faults throw.
 */
export async function processWebhookEvent(event) {
  // Only checkout.session.completed can transition an order; expired and
  // every other event type are acknowledged and ignored (contract §6.11).
  if (event.type !== 'checkout.session.completed') {
    logger.info(`Stripe webhook ignored: ${event.type}`);
    return { ok: true };
  }

  const session = event.data?.object;
  if (!session || session.payment_status !== 'paid') {
    logger.info('Stripe webhook: completed session not paid yet — ignored');
    return { ok: true };
  }

  return markOrderPaid(session);
}

/**
 * The single paid transition (plan §7.5):
 *   load order → verify amount/currency → atomic conditional update
 *   ({ _id, payment.status ≠ paid } — duplicates match nothing = no-op)
 *   → bump product.totalSales ONLY when this call won the transition.
 */
async function markOrderPaid(session) {
  const orders = getCollection(COLLECTIONS.ORDERS);

  const orderId = session.metadata?.orderId;
  if (typeof orderId !== 'string' || !/^[0-9a-f]{24}$/i.test(orderId)) {
    logger.error(`Stripe webhook: session ${session.id} carries no valid orderId metadata`);
    return { ok: false, error: 'Unknown order' };
  }

  const order = await orders.findOne({ _id: new ObjectId(orderId) });
  if (!order) {
    logger.error(`Stripe webhook: order ${orderId} not found`);
    return { ok: false, error: 'Unknown order' };
  }

  // Client tampering / wrong currency → never mark paid (risk R7).
  const expectedCents = Math.round(order.total * 100);
  if (session.amount_total !== expectedCents || session.currency !== order.currency) {
    logger.error(
      `Stripe webhook: amount mismatch for ${order.orderNo} — expected ${expectedCents} ${order.currency}, got ${session.amount_total} ${session.currency}`
    );
    return { ok: false, error: 'Amount mismatch' };
  }

  const now = new Date();
  const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : null;

  const $set = {
    status: 'paid',
    'payment.gateway': 'stripe',
    'payment.sessionId': session.id,
    'payment.amount': session.amount_total / 100,
    'payment.currency': session.currency,
    'payment.status': 'paid',
    'payment.validatedAt': now,
    'payment.failureReason': '',
    updatedAt: now,
  };
  if (paymentIntentId) {
    $set['payment.paymentIntentId'] = paymentIntentId;
    $set['payment.transactionId'] = paymentIntentId;
  }

  let result;
  try {
    result = await orders.updateOne(
      { _id: order._id, 'payment.status': { $ne: 'paid' } },
      { $set }
    );
  } catch (err) {
    if (err.code === 11000) {
      // Unique payment.sessionId raced with a concurrent delivery (risk R6).
      logger.warn(`Stripe webhook: duplicate delivery for session ${session.id} ignored`);
      return { ok: true };
    }
    throw err;
  }

  if (result.matchedCount === 0) {
    logger.info(`Stripe webhook: order ${order.orderNo} already paid — no-op`);
    return { ok: true };
  }

  // Single writer per counter (risk R10): totalSales moves only here, and
  // only for the delivery that actually performed the transition.
  const bulkOps = order.items
    .filter((item) => Number.isInteger(item.quantity) && item.quantity > 0)
    .map((item) => ({
      updateOne: {
        filter: { _id: item.productId },
        update: { $inc: { totalSales: item.quantity } },
      },
    }));
  if (bulkOps.length > 0) {
    await getCollection(COLLECTIONS.PRODUCTS).bulkWrite(bulkOps, { ordered: false });
  }

  logger.info(`Stripe webhook: order ${order.orderNo} marked paid (${order.total} ${order.currency})`);
  return { ok: true };
}
