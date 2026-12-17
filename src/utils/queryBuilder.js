import { escapeRegex } from './sanitize.js';
import { DEFAULT_SORT } from '../config/constants.js';

/**
 * Whitelisted sort option → Mongo sort spec (plan §8.1 — the single source
 * of truth for every product list). Raw client input never reaches Mongo.
 *
 * No `_id` tie-breakers on purpose: each spec exactly matches the leading
 * keys of its documented compound index (schema §6.5), so Mongo serves the
 * sort with an index scan instead of a blocking in-memory sort — required
 * by the `explain()` criterion in schema §12 (docsExamined ≈ nReturned).
 */
export const SORT_MAP = Object.freeze({
  newest: { createdAt: -1 },
  price_asc: { effectivePrice: 1 },
  price_desc: { effectivePrice: -1 },
  best_selling: { totalSales: -1 },
  rating: { 'rating.avg': -1 },
});

/** Fields covered by the case-insensitive `q` search (contract §6.8). */
const SEARCH_FIELDS = Object.freeze([
  'name',
  'shortDescription',
  'tags',
  'sellerName',
  'software',
]);

/**
 * Escaped, case-insensitive `$or` over the given fields. Regex metacharacters
 * are escaped so a search for "c++" is a LITERAL pattern, never a quantifier.
 */
export function buildSearchFilter(q, fields = SEARCH_FIELDS) {
  const rx = { $regex: escapeRegex(q), $options: 'i' };
  return fields.map((field) => ({ [field]: rx }));
}

/**
 * The public Explore builder (plan §8.1): every parsed filter merges into
 * ONE filter + ONE sort, so search + filters + sorting + pagination compose
 * into a single query with a correct `total`.
 *
 * `status: "approved"` is ALWAYS forced — a public caller can never widen it;
 * admin/seller lists use their own scoped builders in productService.
 */
export function buildProductQuery({
  q,
  category,
  minPrice,
  maxPrice,
  minRating,
  software,
  sort = DEFAULT_SORT,
} = {}) {
  const filter = { status: 'approved' };

  if (category) filter.category = category;
  if (software) filter.software = software;

  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.effectivePrice = {};
    if (minPrice !== undefined) filter.effectivePrice.$gte = minPrice;
    if (maxPrice !== undefined) filter.effectivePrice.$lte = maxPrice;
  }

  if (minRating !== undefined) filter['rating.avg'] = { $gte: minRating };
  if (q) filter.$or = buildSearchFilter(q);

  return { filter, sort: SORT_MAP[sort] ?? SORT_MAP.newest };
}
