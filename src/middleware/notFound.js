/**
 * JSON 404 for unknown routes.
 * Express 5 has no bare `*` wildcards (path-to-regexp v8) — this fall-through
 * handles every path the router did not match. Query strings are never echoed.
 */
export function notFound(req, res) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.path}`,
    code: 'NOT_FOUND',
  });
}
