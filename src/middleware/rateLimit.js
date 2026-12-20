import { rateLimit as expressRateLimit } from 'express-rate-limit';

// Per-route limiters (plan §6.3): applied to POST /api/orders/checkout and
// webhook abuse protection. Returns the standard error envelope with a
// Retry-After header (contract §4.3 / AGENTS.md §6).
//
// In-memory store: perfect for one Node process. On Vercel each instance
// keeps its own counter — still a useful brake at assignment scale.

export function rateLimit(name, { windowMs, max }) {
  return expressRateLimit({
    windowMs,
    max,
    standardHeaders: true, // draft-6 RateLimit-* headers
    legacyHeaders: false,
    handler: (req, res) => {
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({
        success: false,
        message: 'Too many requests. Please try again later.',
        code: 'RATE_LIMITED',
      });
    },
  });
}

/** Buyer checkout (contract §4.2: 20 requests / 5 min / user). */
export const checkoutRateLimit = rateLimit('checkout', {
  windowMs: 5 * 60 * 1000,
  max: 20,
});

/** Stripe retries deliveries; the signature check is the real gate. */
export const webhookRateLimit = rateLimit('stripe-webhook', {
  windowMs: 60 * 1000,
  max: 120,
});

/** AI discovery (contract §4.2: 10 requests / 5 min / IP). */
export const aiRateLimit = rateLimit('ai-recommendations', {
  windowMs: 5 * 60 * 1000,
  max: 10,
});
