import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

// Map a bare status code to the contract's error catalog (§4.3) — used for
// framework errors (e.g. express.json parse failures) that carry no code.
function codeFor(statusCode) {
  switch (statusCode) {
    case 400:
      return 'VALIDATION_ERROR';
    case 401:
      return 'UNAUTHENTICATED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 429:
      return 'RATE_LIMITED';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return 'INTERNAL_ERROR';
  }
}

/**
 * Central error handler — the ONLY place that builds error envelopes:
 * { success: false, message, code } (contract §1.2 / §4.3).
 * The 4-param signature is what marks it as Express error middleware.
 */
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err); // let Express close an already-started response

  const isApiError = err instanceof ApiError;
  const frameworkStatus =
    Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  const statusCode = isApiError ? err.statusCode : frameworkStatus;
  const code = isApiError ? err.code : codeFor(statusCode);

  // Never leak internals: 5xx responses get a generic message, details go to
  // the log. Only errors >= 500 are logged (AGENTS.md §6). Exception: the
  // contract's 502 AI fallback (§6.16) must surface its own friendly message
  // and its `data` payload — it is hand-written text, never an internal.
  const hasPayload = isApiError && err.data !== undefined;
  const message =
    statusCode >= 500 && !hasPayload
      ? 'Something went wrong. Please try again later.'
      : err.message;

  if (statusCode >= 500) {
    logger.error(`${req.method} ${req.path} -> ${statusCode} ${code}: ${err.message}`, err.stack);
  }

  return res.status(statusCode).json({
    success: false,
    message,
    code,
    ...(hasPayload ? { data: err.data } : {}),
  });
}
