import { ApiError } from './ApiError.js';
import {
  CATEGORY_VALUES,
  PRODUCT_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  ROLES,
  USER_STATUS,
  REVIEW_STATUSES,
  SORT_OPTIONS,
  DEFAULT_SORT,
  REVIEW_SORTS,
  DEFAULT_REVIEW_SORT,
} from '../config/constants.js';

// Hand-rolled validation helpers (no schema framework — AGENTS.md §5).
// Every helper throws ApiError.badRequest(...) with a field-specific message.

/** Throws 400 unless the value is a plain JSON object (not null, not an array). */
export function assertPlainObject(value, name = 'Request body') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw ApiError.badRequest(`${name} must be a JSON object`);
  }
  return value;
}

/** Throws 400 unless the value is a 24-hex MongoDB id (checked before any point read). */
export function assertObjectId(value, field = 'id') {
  if (typeof value !== 'string' || !/^[0-9a-f]{24}$/i.test(value)) {
    throw ApiError.badRequest(`Invalid ${field}`);
  }
  return value;
}

/**
 * Optional string field: `undefined` means "absent → leave untouched".
 * Any other value must be a string within [min, max] characters or it's a 400.
 */
export function optionalString(value, field, { min = 0, max, trim = false } = {}) {
  if (value === undefined) return undefined;

  if (typeof value !== 'string') {
    throw ApiError.badRequest(`${field} must be a string`);
  }

  const result = trim ? value.trim() : value;

  if (result.length < min) {
    throw ApiError.badRequest(`${field} must be at least ${min} character(s)`);
  }
  if (max !== undefined && result.length > max) {
    throw ApiError.badRequest(`${field} must be at most ${max} characters`);
  }

  return result;
}

/** Optional http(s) URL; an empty string is allowed and clears the field. */
export function optionalHttpUrl(value, field, { max } = {}) {
  const result = optionalString(value, field, { max, trim: true });
  if (result === undefined || result === '') return result;

  if (!/^https?:\/\/\S+$/i.test(result)) {
    throw ApiError.badRequest(`${field} must be an http(s) URL`);
  }
  return result;
}

/** Required string field: absent/empty is a 400, then normal length rules apply. */
export function requiredString(value, field, { min = 1, max, trim = false } = {}) {
  if (value === undefined) {
    throw ApiError.badRequest(`${field} is required`);
  }
  const result = optionalString(value, field, { min, max, trim });
  if (result === '') {
    throw ApiError.badRequest(`${field} must not be empty`);
  }
  return result;
}

/** Required finite number within optional [min, max] bounds (contract §4.5). */
export function requiredNumber(value, field, { min, max } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw ApiError.badRequest(`${field} must be a number`);
  }
  if (min !== undefined && value < min) {
    throw ApiError.badRequest(`${field} must be at least ${min}`);
  }
  if (max !== undefined && value > max) {
    throw ApiError.badRequest(`${field} must be at most ${max}`);
  }
  return value;
}

/** Optional number: `undefined` means absent → leave untouched. */
export function optionalNumber(value, field, opts = {}) {
  if (value === undefined) return undefined;
  return requiredNumber(value, field, opts);
}

/** Required value from a server-side whitelist — the only enum gate (§4.5). */
export function requiredEnum(value, field, allowed) {
  const result = requiredString(value, field, { trim: true });
  if (!allowed.includes(result)) {
    throw ApiError.badRequest(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return result;
}

/** Required https-only URL — cover images must come from the image host. */
export function requiredHttpsUrl(value, field, { max = 2048 } = {}) {
  const result = requiredString(value, field, { max, trim: true });
  if (!/^https:\/\/\S+$/i.test(result)) {
    throw ApiError.badRequest(`${field} must be a valid https URL`);
  }
  return result;
}

/** Required array of trimmed non-empty strings (tags: 1–10 × ≤30 chars). */
export function requiredStringArray(value, field, { minItems = 1, maxItems, itemMax } = {}) {
  if (!Array.isArray(value)) {
    throw ApiError.badRequest(`${field} must be an array`);
  }
  if (value.length < minItems) {
    throw ApiError.badRequest(`${field} must have at least ${minItems} entr${minItems === 1 ? 'y' : 'ies'}`);
  }
  if (maxItems !== undefined && value.length > maxItems) {
    throw ApiError.badRequest(`${field} must have at most ${maxItems} entries`);
  }
  return value.map((entry, index) =>
    requiredString(entry, `${field}[${index}]`, { min: 1, max: itemMax, trim: true })
  );
}

/** Optional array of https URLs (preview gallery, max 8 entries). */
export function optionalHttpsUrlArray(value, field, { maxItems = 8 } = {}) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw ApiError.badRequest(`${field} must be an array`);
  }
  if (value.length > maxItems) {
    throw ApiError.badRequest(`${field} must have at most ${maxItems} entries`);
  }
  return value.map((entry, index) => requiredHttpsUrl(entry, `${field}[${index}]`));
}

/** Trimmed search term: absent/empty → undefined, otherwise 2–100 chars. */
export function parseSearchTerm(value, field = 'q') {
  if (value === undefined || value === '') return undefined;
  const result = String(value).trim();
  if (result.length < 2 || result.length > 100) {
    throw ApiError.badRequest(`${field} must be between 2 and 100 characters`);
  }
  return result;
}

/** Optional moderation-status filter: absent → undefined, else whitelisted. */
export function parseStatusFilter(value, field = 'status') {
  if (value === undefined || value === '') return undefined;
  if (!PRODUCT_STATUSES.includes(value)) {
    throw ApiError.badRequest(`${field} must be pending, approved, rejected or archived`);
  }
  return value;
}

/** Optional order-status filter: absent → undefined, else whitelisted (§6.10). */
export function parseOrderStatus(value, field = 'status') {
  if (value === undefined || value === '') return undefined;
  if (!ORDER_STATUSES.includes(value)) {
    throw ApiError.badRequest(`${field} must be one of: ${ORDER_STATUSES.join(', ')}`);
  }
  return value;
}

/** Optional review moderation filter: absent → undefined, else whitelisted (§6.16). */
export function parseReviewStatus(value, field = 'status') {
  if (value === undefined || value === '') return undefined;
  if (!REVIEW_STATUSES.includes(value)) {
    throw ApiError.badRequest(`${field} must be one of: ${REVIEW_STATUSES.join(', ')}`);
  }
  return value;
}

/** Optional category filter against the constant list (never a collection). */
export function parseCategoryFilter(value, field = 'category') {
  if (value === undefined || value === '') return undefined;
  if (!CATEGORY_VALUES.includes(value)) {
    throw ApiError.badRequest(`${field} is not a valid category`);
  }
  return value;
}

/** Sort whitelist with default — raw input never reaches Mongo (§4.5). */
export function parseSortOption(value, field = 'sort') {
  if (value === undefined || value === '') return DEFAULT_SORT;
  if (!SORT_OPTIONS.includes(value)) {
    throw ApiError.badRequest(
      `${field} must be one of: ${SORT_OPTIONS.join(', ')}`
    );
  }
  return value;
}

/** Optional price bound: absent → undefined, else a finite number ≥ 0 (§4.5). */
export function parsePriceBound(value, field) {
  if (value === undefined || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw ApiError.badRequest(`${field} must be a number greater than or equal to 0`);
  }
  return n;
}

/** Optional minRating: absent → undefined, else an integer 1–5 (§4.5). */
export function parseMinRating(value, field = 'minRating') {
  if (value === undefined || value === '') return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 5) {
    throw ApiError.badRequest(`${field} must be an integer between 1 and 5`);
  }
  return n;
}

/** Required review rating: an integer 1–5 (contract §6.13). */
export function requiredRating(value, field = 'rating') {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
    throw ApiError.badRequest(`${field} must be an integer between 1 and 5`);
  }
  return value;
}

/** Review list sort whitelist: absent → default, else one of three (§6.13). */
export function parseReviewSort(value, field = 'sort') {
  if (value === undefined || value === '') return DEFAULT_REVIEW_SORT;
  if (!REVIEW_SORTS.includes(value)) {
    throw ApiError.badRequest(`${field} must be one of: ${REVIEW_SORTS.join(', ')}`);
  }
  return value;
}

export function parseRole(value, field = 'role') {
  if (!ROLES.includes(value)) throw ApiError.badRequest(`${field} must be one of: ${ROLES.join(', ')}`);
  return value;
}

export function parseUserStatus(value, field = 'status') {
  if (value !== USER_STATUS.ACTIVE && value !== USER_STATUS.BLOCKED) {
    throw ApiError.badRequest(`${field} must be active or blocked`);
  }
  return value;
}

export function parseOptionalRole(value, field = 'role') {
  if (value === undefined || value === '') return undefined;
  return parseRole(value, field);
}

export function parseOptionalUserStatus(value, field = 'status') {
  if (value === undefined || value === '') return undefined;
  return parseUserStatus(value, field);
}

export function parsePaymentStatus(value, field = 'status') {
  if (value === undefined || value === '') return undefined;
  if (!PAYMENT_STATUSES.includes(value)) {
    throw ApiError.badRequest(`${field} must be one of: ${PAYMENT_STATUSES.join(', ')}`);
  }
  return value;
}

export function parseDateBound(value, field) {
  if (value === undefined || value === '') return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw ApiError.badRequest(`${field} must be a valid ISO date`);
  return date;
}

/** Optional exact-match software filter: trimmed, ≤ 100 chars (contract §6.8). */
export function parseSoftware(value, field = 'software') {
  if (value === undefined || value === '') return undefined;
  const result = String(value).trim();
  if (result === '') return undefined;
  if (result.length > 100) {
    throw ApiError.badRequest(`${field} must be at most 100 characters`);
  }
  return result;
}

/**
 * Comma-separated id list for `by-ids` (contract §6.8): required, 1–3 ids,
 * every entry a 24-hex id — 400 on anything else, before any point read.
 */
export function parseIdsList(value, field = 'ids') {
  if (typeof value !== 'string' || value.trim() === '') {
    throw ApiError.badRequest(`${field} is required (comma-separated product ids)`);
  }
  const parts = value.split(',').map((part) => part.trim());
  if (parts.some((part) => part === '')) {
    throw ApiError.badRequest(`${field} must not contain empty values`);
  }
  if (parts.length > 3) {
    throw ApiError.badRequest(`${field} must contain at most 3 ids`);
  }
  for (const id of parts) assertObjectId(id, field);
  return parts;
}
