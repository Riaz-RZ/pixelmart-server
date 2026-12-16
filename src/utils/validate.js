import { ObjectId } from 'mongodb';
import { ApiError } from './ApiError.js';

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
