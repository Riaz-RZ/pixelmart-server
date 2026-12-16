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

/** 10% platform commission / 90% seller net on every paid item (plan §7.4). */
export const PLATFORM_COMMISSION_RATE = 0.1;
