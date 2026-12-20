import { getCollection } from '../config/db.js';
import { COLLECTIONS } from '../config/constants.js';
import { requireEnv } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import { buildSearchFilter, SORT_MAP } from '../utils/queryBuilder.js';
import { serializeProductSummary } from './productService.js';

// Phase 10 — AI product recommendations (plan §7.8 / contract §6.16).
//
// The model only RANKS ids we already trust: candidates come from Mongo
// (approved products), and its output is intersected with that set before
// anything is loaded — model output is never used as a query (AGENTS §1).
// The key is read lazily from env and never appears in a response or log.

/** Provider call cap — plan §9: stay inside the serverless time budget. */
const PROVIDER_TIMEOUT_MS = 10_000;
/** Prompt context cap (plan §7.8 / risk R14): ≤ 30 products. */
const CANDIDATE_CAP = 30;

// Lean projection only — no fullDescription/moderation fields, so the prompt
// stays small and we never ship the 5000-char body to the provider.
const CANDIDATE_PROJECTION = Object.freeze({
  sellerId: 1,
  sellerName: 1,
  name: 1,
  category: 1,
  software: 1,
  shortDescription: 1,
  thumbnail: 1,
  previewImages: 1,
  regularPrice: 1,
  discountPrice: 1,
  effectivePrice: 1,
  tags: 1,
  status: 1,
  totalSales: 1,
  rating: 1,
  createdAt: 1,
});

/**
 * Candidate set (contract §6.16): keyword search over approved products
 * first; when the query matches nothing (typical for plain-language asks
 * like "dark portfolio template"), fall back to the top approved by
 * sales/rating. Either way: approved only, ≤ 30, index-backed sort.
 */
async function buildCandidates(query) {
  const products = getCollection(COLLECTIONS.PRODUCTS);

  const searchDocs = await products
    .find(
      { status: 'approved', $or: buildSearchFilter(query) },
      { projection: CANDIDATE_PROJECTION }
    )
    .sort(SORT_MAP.rating)
    .limit(CANDIDATE_CAP)
    .toArray();
  if (searchDocs.length > 0) return searchDocs;

  return products
    .find({ status: 'approved' }, { projection: CANDIDATE_PROJECTION })
    .sort(SORT_MAP.best_selling)
    .limit(CANDIDATE_CAP)
    .toArray();
}

/**
 * Lazy provider config (plan §5): missing vars → 503 SERVICE_UNAVAILABLE,
 * checked BEFORE the provider try/catch so a misconfigured server never
 * masquerades as a provider outage. The key never leaves this module.
 */
function providerConfig() {
  let apiKey;
  let model;
  let baseUrl;
  try {
    apiKey = requireEnv('AI_API_KEY');
    model = requireEnv('AI_MODEL');
    baseUrl = requireEnv('AI_BASE_URL');
  } catch {
    throw ApiError.serviceUnavailable('AI recommendations are not configured yet.');
  }
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/${model}:generateContent`;
  return { apiKey, endpoint };
}

/**
 * Data-only prompt (plan §7.8): lean catalog lines + the shopper query,
 * answered with a strict JSON shape. The query is capped at 300 chars by
 * the controller before it ever reaches here.
 */
function buildPrompt(query, candidates, limit) {
  const catalog = candidates
    .map((doc, index) => {
      const tags = Array.isArray(doc.tags) ? doc.tags.join(', ') : '';
      const description = String(doc.shortDescription ?? '').slice(0, 120);
      return (
        `${index + 1}. id=${doc._id.toString()} | ${doc.name} | category=${doc.category}` +
        ` | price=$${doc.effectivePrice} | rating=${doc.rating?.avg ?? 0}/5` +
        ` | tags=[${tags}] | ${description}`
      );
    })
    .join('\n');

  return [
    'You are the product discovery assistant for PixelMart, a marketplace for digital goods (templates, UI kits, source code, graphics, e-books and more).',
    'Rank the CATALOG below by how well each item matches the shopper query. Use ONLY ids that appear in the catalog — never invent an id.',
    'Respond with STRICT JSON only (no markdown, no commentary) in exactly this shape:',
    '{"ids":["<best match id>","<next best id>",...],"explanation":"one sentence, max 25 words, saying why these fit the query"}',
    `Include at most ${limit} ids, best match first. Omit ids that do not fit at all.`,
    '',
    `SHOPPER QUERY: ${query}`,
    '',
    'CATALOG:',
    catalog,
  ].join('\n');
}

/** Single provider call — plain fetch, no SDK (plan §48 / AGENTS §3). */
async function callProvider({ apiKey, endpoint }, prompt) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
    }),
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Provider responded with ${res.status}`);

  const payload = await res.json();
  const text = (payload?.candidates?.[0]?.content?.parts ?? [])
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('')
    .trim();
  if (!text) throw new Error('Provider returned an empty response');
  return text;
}

/**
 * Defensive parse: strip code fences, take the first JSON value, accept both
 * the object shape and a bare id array. Anything unparseable throws — the
 * caller turns that into the 502 fallback (bad JSON = provider failure).
 */
function parseModelJson(text) {
  let raw = String(text)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const start = raw.search(/[[{]/);
  if (start === -1) throw new Error('Provider returned no JSON');
  const json = raw.slice(start);

  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    // Tolerate trailing prose after the JSON value.
    const end = Math.max(json.lastIndexOf(']'), json.lastIndexOf('}'));
    if (end === -1) throw new Error('Provider returned invalid JSON');
    parsed = JSON.parse(json.slice(0, end + 1));
  }

  const ids = Array.isArray(parsed) ? parsed : parsed?.ids;
  if (!Array.isArray(ids)) throw new Error('Provider JSON is missing an ids array');
  const explanation =
    typeof parsed?.explanation === 'string'
      ? parsed.explanation.trim().slice(0, 300)
      : undefined;

  return { ids: ids.filter((id) => typeof id === 'string'), explanation };
}

/** The contract's 502: friendly message + fallback products in `data`. */
function upstreamError(products) {
  return new ApiError(
    502,
    'AI recommendations are temporarily unavailable. Showing keyword results instead.',
    'AI_UPSTREAM_ERROR',
    { source: 'fallback', products }
  );
}

/**
 * POST /api/ai/recommendations (contract §6.16).
 *
 * Success → `{ source: "ai", products, explanation? }` (an empty `products`
 * means the model found no match — the UI shows its own empty state).
 * Provider timeout / 4xx / bad JSON / hallucinated ids → 502 with the
 * fallback payload so the UI always renders products (plan §7.8).
 * Missing env config → 503 (never disguised as an outage).
 */
export async function recommend(query, limit) {
  const candidates = await buildCandidates(query);
  // Empty catalog: nothing to rank or fall back to — 200 with an empty list.
  if (candidates.length === 0) return { source: 'fallback', products: [] };

  const config = providerConfig();

  let picked;
  let explanation;
  try {
    const text = await callProvider(config, buildPrompt(query, candidates, limit));
    const modelOutput = parseModelJson(text);

    // Trust boundary: intersect with candidate ids, dedupe, clamp to limit.
    const candidateIds = new Set(candidates.map((doc) => doc._id.toString()));
    const seen = [...new Set(modelOutput.ids)];
    const orderedIds = seen.filter((id) => candidateIds.has(id)).slice(0, limit);

    // Two very different cases:
    // - the model returned NO ids → a legitimate "nothing fits" answer;
    // - it returned ids but NONE survived → hallucinated output = provider
    //   failure, which must degrade to the keyword fallback (plan §7.8).
    if (seen.length > 0 && orderedIds.length === 0) {
      throw new Error('No candidate ids survived validation');
    }

    picked = orderedIds;
    explanation = modelOutput.explanation;
  } catch (err) {
    // Plan §7.8: log the cause (never the key), then answer with fallback data.
    logger.error(
      `AI provider call failed: ${err instanceof Error ? err.message : String(err)}`
    );
    throw upstreamError(candidates.map(serializeProductSummary));
  }

  const byId = new Map(candidates.map((doc) => [doc._id.toString(), doc]));
  const data = {
    source: 'ai',
    products: picked.map((id) => serializeProductSummary(byId.get(id))),
  };
  if (explanation) data.explanation = explanation;
  return data;
}
