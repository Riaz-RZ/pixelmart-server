// Escaping + query sanitizers (contract §4.5). User input never reaches a
// regex or a Mongo operator unescaped.

/**
 * Escapes regex metacharacters so a user's `q` becomes a LITERAL pattern —
 * a search for "c++" must not throw or behave as a regex quantifier.
 */
export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
