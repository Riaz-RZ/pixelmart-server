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

/** Sort whitelist — raw client input is never passed to Mongo (contract §4.5). */
export const SORT_OPTIONS = Object.freeze([
  'price_asc',
  'price_desc',
  'newest',
  'best_selling',
  'rating',
]);
export const DEFAULT_SORT = 'newest';

/** 10% platform commission / 90% seller net on every paid item (plan §7.4). */
export const PLATFORM_COMMISSION_RATE = 0.1;
