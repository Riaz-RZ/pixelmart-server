/**
 * Wraps an async route handler so any rejection flows to the central
 * error handler. Express 5 forwards rejected promises on its own, but we
 * keep this explicit for consistent, predictable logging (plan §2).
 */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
