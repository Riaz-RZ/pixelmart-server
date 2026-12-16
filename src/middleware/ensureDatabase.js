import { getDb } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * 503 if MongoDB is not connected. Mounted on every data route;
 * /api/health deliberately skips it (liveness probe, contract §6.1).
 */
export function ensureDatabase(req, res, next) {
  if (!getDb()) {
    return next(ApiError.serviceUnavailable('Database not connected'));
  }
  return next();
}
