/**
 * Pagination parsing + meta builder (contract §4).
 * Server clamps everything: page >= 1, limit within [1, maxLimit].
 * Never pass raw client input to Mongo — only the returned numbers.
 */
export function parsePagination(query = {}, { defaultLimit = 12, maxLimit = 50 } = {}) {
  const rawPage = Number.parseInt(query.page, 10);
  const page = Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1;

  const rawLimit = Number.parseInt(query.limit, 10);
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;

  return { page, limit, skip: (page - 1) * limit };
}

/** Meta required by Challenge 2: { total, page, limit, totalPages }. */
export function buildPagination(total, page, limit) {
  return { total, page, limit, totalPages: Math.ceil(total / limit) };
}

/**
 * Section endpoints (trending / recent): own default 8, clamped to max 20.
 * A missing, invalid or out-of-range limit falls back / clamps server-side
 * instead of erroring (contract §4.1 — sections are not paginated lists).
 */
export function parseSectionLimit(query = {}, { defaultLimit = 8, maxLimit = 20 } = {}) {
  const raw = Number.parseInt(query.limit, 10);
  if (!Number.isInteger(raw) || raw < 1) return defaultLimit;
  return Math.min(raw, maxLimit);
}
