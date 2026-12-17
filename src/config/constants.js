// The assignment mandates EXACTLY six collections — no seventh, ever.
export const COLLECTIONS = Object.freeze({
  USERS: 'user',
  SESSIONS: 'session',
  ACCOUNTS: 'account',
  PRODUCTS: 'products',
  ORDERS: 'orders',
  REVIEWS: 'reviews',
});

/** Exactly three roles; only the server ever writes them. */
export const ROLES = Object.freeze(['admin', 'seller', 'buyer']);

/** Account status — re-read from DB on every request (blocked = 403 everywhere). */
export const USER_STATUS = Object.freeze({ ACTIVE: 'active', BLOCKED: 'blocked' });

/** Embedded `user.sellerApplication.status` values ("none" = subdocument absent). */
export const APPLICATION_STATUSES = Object.freeze(['pending', 'approved', 'rejected']);

/**
 * Product categories — a CONSTANT list, never a collection (schema §1).
 * Served by GET /api/categories and used to validate `category` writes.
 */
export const CATEGORIES = Object.freeze([
  Object.freeze({ value: 'website-templates', label: 'Website Templates' }),
  Object.freeze({ value: 'ui-kits', label: 'UI Kits' }),
  Object.freeze({ value: 'source-code', label: 'Source Code' }),
  Object.freeze({ value: 'graphics', label: 'Graphics' }),
  Object.freeze({ value: 'illustrations', label: 'Illustrations' }),
  Object.freeze({ value: 'e-books', label: 'E-books' }),
  Object.freeze({ value: 'presentations', label: 'Presentations' }),
  Object.freeze({ value: 'icons', label: 'Icons' }),
  Object.freeze({ value: 'fonts', label: 'Fonts' }),
  Object.freeze({ value: 'photos', label: 'Photos' }),
  Object.freeze({ value: 'other', label: 'Other' }),
]);
export const CATEGORY_VALUES = Object.freeze(CATEGORIES.map((c) => c.value));

/** Product moderation states (schema §6.3 state machine). */
export const PRODUCT_STATUSES = Object.freeze(['pending', 'approved', 'rejected', 'archived']);

/** Order states (schema §7.1): pending → paid | failed | cancelled. */
export const ORDER_STATUSES = Object.freeze(['pending', 'paid', 'failed', 'cancelled']);

/** Embedded `orders.payment.status` values (schema §7.1). */
export const PAYMENT_STATUSES = Object.freeze(['pending', 'paid', 'failed', 'refunded']);

/** Stripe Checkout currency (schema §7.1). */
export const STRIPE_CURRENCY = 'usd';

/** Human-friendly order id prefix, e.g. `PM-7K2Q9F` (schema §7.1). */
export const ORDER_NO_PREFIX = 'PM-';

/** Sort whitelist — raw client input is never passed to Mongo (contract §4.5). */
export const SORT_OPTIONS = Object.freeze([
  'price_asc',
  'price_desc',
  'newest',
  'best_selling',
  'rating',
]);
export const DEFAULT_SORT = 'newest';

/** Review moderation states (schema §8.1): "removed" = admin soft delete. */
export const REVIEW_STATUSES = Object.freeze(['active', 'removed']);

/** Review list sorts (contract §6.13 product reviews). */
export const REVIEW_SORTS = Object.freeze(['newest', 'oldest', 'rating_desc']);
export const DEFAULT_REVIEW_SORT = 'newest';

/** 10% platform commission / 90% seller net on every paid item (plan §7.4). */
export const PLATFORM_COMMISSION_RATE = 0.1;
