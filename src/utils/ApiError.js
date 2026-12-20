/**
 * The only error class the API throws by hand.
 * `code` values are exactly the contract's catalog (API_CONTRACT §4.3).
 */
export class ApiError extends Error {
  /**
   * `data` is carried ONLY by the contract's 502 AI fallback (§6.16) —
   * every other error stays a bare `{ success, message, code }` envelope.
   */
  constructor(statusCode, message, code = 'INTERNAL_ERROR', data = undefined) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.data = data;
  }

  static badRequest(message = 'Invalid request', code = 'VALIDATION_ERROR') {
    return new ApiError(400, message, code);
  }

  static unauthenticated(message = 'Authentication required') {
    return new ApiError(401, message, 'UNAUTHENTICATED');
  }

  static forbidden(message = 'You do not have access to this resource', code = 'FORBIDDEN') {
    return new ApiError(403, message, code);
  }

  static notFound(message = 'Resource not found') {
    return new ApiError(404, message, 'NOT_FOUND');
  }

  static conflict(message = 'Conflict', code = 'CONFLICT') {
    return new ApiError(409, message, code);
  }

  static rateLimited(message = 'Too many requests. Please try again later.') {
    return new ApiError(429, message, 'RATE_LIMITED');
  }

  static serviceUnavailable(message = 'Service temporarily unavailable') {
    return new ApiError(503, message, 'SERVICE_UNAVAILABLE');
  }

  static internal(message = 'Something went wrong. Please try again later.') {
    return new ApiError(500, message, 'INTERNAL_ERROR');
  }
}
