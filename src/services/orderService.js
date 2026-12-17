// =============================================================================
// Order Service — checkout, buyer order lists, payment-status poller.
//
// Money is computed SERVER-SIDE from the products collection in integer CENTS
// end-to-end (unit_amount cents x qty), then stored as dollars, so the webhook
// check `amount_total === round(total * 100)` can never fail on float drift.
// Client-supplied prices are ignored (security rule #1, AGENTS.md).
//
// Checkout sequence (plan §7.4): lazy Stripe client (fail fast BEFORE any
// write) -> load + validate products -> insert order -> create Stripe session
// -> store the sessionId. If the session call fails, the inserted order is
// rolled back so a "pending" order with no session never exists.
// =============================================================================

import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getCollection } from '../config/db.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { buildPagination } from '../utils/pagination.js';
import {
  COLLECTIONS,
  PLATFORM_COMMISSION_RATE,
  ORDER_NO_PREFIX,
  STRIPE_CURRENCY,
} from '../config/constants.js';
import { getStripe, createCheckoutSession } from './paymentService.js';
import { reserveCoupon, rollbackCoupon } from './couponService.js';

// --- Money ------------------------------------------------------------------

/** Dollars -> integer cents (float-safe for money values). */
const toCents = (amount) => Math.round(amount * 100);

/** Integer cents -> dollars (2 decimals). */
const fromCents = (cents) => cents / 100;

// --- Order number ------------------------------------------------------------

/** `PM-` + 6 chars from a no-0/O/1/I alphabet (readable over the phone). */
const ORDER_NO_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateOrderNo() {
  let code = '';
  const bytes = crypto.randomBytes(6);
  for (const byte of bytes) code += ORDER_NO_ALPHABET[byte % ORDER_NO_ALPHABET.length];
  return `${ORDER_NO_PREFIX}${code}`;
}

// --- Validation --------------------------------------------------------------

/**
 * Validates the raw request body against the contract (§6.10): items 1–20,
 * quantity 1–5 (default 1), couponCode optional ≤ 40 chars. Unknown fields
 * (including client prices) are ignored — never mass-assigned.
 */
function parseCheckoutBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw ApiError.badRequest('Body must be a JSON object');
  }
  const { items, couponCode } = body;

  if (!Array.isArray(items) || items.length === 0 || items.length > 20) {
    throw ApiError.badRequest('items must be a non-empty array of up to 20 entries');
  }

  const parsedItems = items.map((item, index) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw ApiError.badRequest(`items[${index}] must be an object`);
    }
    const productId = typeof item.productId === 'string' ? item.productId.trim() : '';
    if (!/^[0-9a-f]{24}$/i.test(productId)) {
      throw ApiError.badRequest(`items[${index}].productId must be a valid id`);
    }
    // quantity defaults to 1 when absent; when present it must be 1–5.
    const quantity = item.quantity === undefined ? 1 : item.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) {
      throw ApiError.badRequest(`items[${index}].quantity must be an integer from 1 to 5`);
    }
    return { productId: productId.toLowerCase(), quantity };
  });

  let parsedCouponCode;
  if (couponCode !== undefined) {
    if (typeof couponCode !== 'string') throw ApiError.badRequest('couponCode must be a string');
    parsedCouponCode = couponCode.trim().toUpperCase();
    if (parsedCouponCode.length < 1 || parsedCouponCode.length > 40) {
      throw ApiError.badRequest('couponCode must be between 1 and 40 characters');
    }
  }

  return { items: parsedItems, couponCode: parsedCouponCode };
}

// --- Serializers ------------------------------------------------------------

function serializeOrderItem(item) {
  return {
    productId: item.productId.toString(),
    title: item.title,
    thumbnail: item.thumbnail ?? null,
    category: item.category ?? null,
    sellerId: item.sellerId.toString(),
    sellerName: item.sellerName ?? null,
    unitPrice: item.unitPrice,
    unitPricePaid: item.unitPricePaid,
    quantity: item.quantity,
    commissionRate: item.commissionRate,
    commissionAmount: item.commissionAmount,
    netAmount: item.netAmount,
  };
}

/** Embedded payment record — safe fields only (openapi `Payment`). */
function serializePayment(payment) {
  if (!payment) return null;
  return {
    gateway: payment.gateway ?? 'stripe',
    status: payment.status ?? 'pending',
    amount: payment.amount,
    currency: payment.currency,
    transactionId: payment.transactionId ?? null,
    validatedAt: payment.validatedAt ?? null,
    failureReason: payment.failureReason ?? '',
  };
}

/** Full order — matches the openapi `Order` schema (`_id`, not `id`). */
function serializeOrder(order) {
  return {
    _id: order._id.toString(),
    orderNo: order.orderNo,
    buyerId: order.buyerId.toString(),
    buyerName: order.buyerName ?? null,
    buyerEmail: order.buyerEmail ?? null,
    items: (order.items ?? []).map(serializeOrderItem),
    subtotal: order.subtotal,
    discountTotal: order.discountTotal,
    total: order.total,
    ...(order.coupon ? { coupon: order.coupon } : {}),
    currency: order.currency,
    status: order.status,
    payment: serializePayment(order.payment),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

// --- Services ---------------------------------------------------------------

/**
 * POST /api/orders/checkout — order + Stripe Checkout Session.
 * Body: { items: [{ productId, quantity? }], couponCode? }
 * Client prices are ignored; everything is recomputed from `products`.
 */
export async function checkout(user, body) {
  const { items, couponCode } = parseCheckoutBody(body);

  // 1. Stripe client first: a missing STRIPE_SECRET_KEY fails BEFORE any write
  //    (contract §6.10: 500 on Stripe init).
  getStripe();

  const orders = getCollection(COLLECTIONS.ORDERS);
  const products = getCollection(COLLECTIONS.PRODUCTS);

  // 2. Load every product (approved only) and compute money in cents.
  const ids = [...new Set(items.map((i) => i.productId))].map((id) => new ObjectId(id));
  const docs = await products
    .find(
      { _id: { $in: ids }, status: 'approved' },
      {
        projection: {
          name: 1,
          category: 1,
          thumbnail: 1,
          sellerId: 1,
          sellerName: 1,
          regularPrice: 1,
          discountPrice: 1,
          effectivePrice: 1,
        },
      }
    )
    .toArray();

  const byId = new Map(docs.map((doc) => [doc._id.toString(), doc]));

  let subtotalCents = 0;
  const lineItems = []; // Stripe line items (cents) — same order as orderItems
  const orderItems = items.map(({ productId, quantity }) => {
    const product = byId.get(productId);
    if (!product) {
      throw ApiError.badRequest(`Product not available: ${productId}`);
    }

    const unitPrice = Number(product.regularPrice);
    const unitPricePaid = Number(product.effectivePrice ?? product.discountPrice ?? product.regularPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(unitPricePaid) || unitPricePaid < 0) {
      throw ApiError.badRequest('Product has an invalid price');
    }

    const paidCents = toCents(unitPricePaid);
    const lineCents = paidCents * quantity;
    const commissionCents = Math.round(paidCents * PLATFORM_COMMISSION_RATE * quantity);

    subtotalCents += lineCents;

    lineItems.push({
      price_data: {
        currency: STRIPE_CURRENCY,
        unit_amount: paidCents,
        product_data: { name: product.name, ...(product.thumbnail ? { images: [product.thumbnail] } : {}) },
      },
      quantity,
    });

    return {
      productId: product._id,
      title: product.name,
      thumbnail: product.thumbnail ?? null,
      category: product.category ?? null,
      sellerId: product.sellerId,
      sellerName: product.sellerName ?? null,
      unitPrice,
      unitPricePaid,
      quantity,
      commissionRate: PLATFORM_COMMISSION_RATE,
      commissionAmount: fromCents(commissionCents),
      netAmount: fromCents(lineCents - commissionCents),
    };
  });

  const subtotal = fromCents(subtotalCents);
  const couponReservation = await reserveCoupon(couponCode, user.id, subtotalCents);
  // Apply the coupon discount to Stripe line amounts so Stripe's amount_total
  // matches the server-computed order total. Quantity means each adjusted
  // unit amount must remain divisible as cents.
  let remainingDiscountCents = couponReservation?.discountCents ?? 0;
  for (const line of lineItems) {
    if (remainingDiscountCents <= 0) break;
    const lineCents = line.price_data.unit_amount * line.quantity;
    const reduction = Math.min(lineCents, remainingDiscountCents);
    const remainingLineCents = lineCents - reduction;
    if (remainingLineCents > 0) {
      line.price_data.unit_amount = Math.floor(remainingLineCents / line.quantity);
    } else {
      line.quantity = 0;
    }
    const actualReduction = remainingLineCents > 0
      ? lineCents - line.price_data.unit_amount * line.quantity
      : lineCents;
    remainingDiscountCents -= actualReduction;
  }
  const discountedLineItems = lineItems.filter((line) => line.quantity > 0);
  const appliedDiscountCents = (couponReservation?.discountCents ?? 0) - Math.max(remainingDiscountCents, 0);
  if (couponReservation) couponReservation.snapshot.amount = fromCents(appliedDiscountCents);
  const discountTotal = couponReservation ? couponReservation.snapshot.amount : 0;
  const total = fromCents(subtotalCents - appliedDiscountCents);

  // 3. Insert the order (status "pending", payment "pending").
  //    NOTE: payment.sessionId is deliberately ABSENT here — its index is
  //    unique+sparse, so a null placeholder would collide across orders.
  const now = new Date();
  let order;
  for (let attempt = 1; ; attempt++) {
    const orderNo = generateOrderNo();
    order = {
      orderNo,
      buyerId: new ObjectId(user.id),
      buyerName: user.name || null,
      buyerEmail: user.email,
      items: orderItems,
      subtotal,
      discountTotal,
      total,
      ...(couponReservation ? { coupon: couponReservation.snapshot } : {}),
      currency: STRIPE_CURRENCY,
      status: 'pending',
      payment: {
        gateway: 'stripe',
        amount: total,
        currency: STRIPE_CURRENCY,
        status: 'pending',
        validatedAt: null,
        failureReason: '',
      },
      createdAt: now,
      updatedAt: now,
    };
    try {
      const result = await orders.insertOne(order);
      order._id = result.insertedId;
      break;
    } catch (error) {
      // Duplicate orderNo (~1 in 6536) — regenerate a few times, then rethrow.
      if (error?.code === 11000 && attempt < 3) continue;
      await rollbackCoupon(couponCode, user.id);
      throw error;
    }
  }

  // 4. Create the Checkout Session; roll the order back if Stripe fails.
  let session;
  try {
    session = await createCheckoutSession({
      lineItems: discountedLineItems,
      orderId: order._id.toString(),
      orderNo: order.orderNo,
      buyerEmail: user.email,
      clientUrl: env.clientUrl,
    });
  } catch (error) {
    await orders.deleteOne({ _id: order._id }).catch(() => {});
    await rollbackCoupon(couponCode, user.id);
    throw error;
  }

  // 5. payment.sessionId is written by the WEBHOOK only (plan §7.5): the
  //    success-page poller must stay `recorded: false` until the webhook
  //    lands, and the unique sparse index then makes retries race-safe.

  return { order: serializeOrder(order), checkout: { url: session.url } };
}

/**
 * GET /api/orders — the signed-in buyer's orders, newest first.
 * `status` optional; `page`/`limit` already parsed+clamped by the controller.
 */
export async function listOwnOrders(user, { status, page, limit }) {
  const filter = { buyerId: new ObjectId(user.id) };
  if (status) filter.status = status;

  const orders = getCollection(COLLECTIONS.ORDERS);
  const [docs, total] = await Promise.all([
    orders
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    orders.countDocuments(filter),
  ]);

  return {
    orders: docs.map(serializeOrder),
    pagination: buildPagination(total, page, limit),
  };
}

/**
 * GET /api/orders/:id — one of the buyer's orders. The path `id` accepts the
 * Mongo `_id` or the readable `orderNo` (`PM-…`). Someone else's order is a
 * 404, never a 403 (orders must not be enumerable, contract §3.4/§6.10).
 */
export async function getOwnOrder(user, id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw ApiError.notFound('Order not found');
  }
  const trimmed = id.trim();
  const filter = { buyerId: new ObjectId(user.id) };
  if (/^[0-9a-f]{24}$/i.test(trimmed)) filter._id = new ObjectId(trimmed);
  else filter.orderNo = trimmed;

  const order = await getCollection(COLLECTIONS.ORDERS).findOne(filter);
  if (!order) throw ApiError.notFound('Order not found');
  return serializeOrder(order);
}

/**
 * GET /api/payments/status — polled by the success page after redirect.
 * Boolean only: whether the webhook stored the payment for this session
 * (never order details, never a write — contract §6.11).
 */
export async function isPaymentRecorded(sessionId) {
  const payment = await getCollection(COLLECTIONS.ORDERS).findOne(
    { 'payment.sessionId': sessionId },
    { projection: { _id: 1 } }
  );
  return { recorded: !!payment };
}
