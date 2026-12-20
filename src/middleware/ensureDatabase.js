import { connectToMongoDB, getDb } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * 503 if MongoDB is not connected. Mounted on every data route;
 * /api/health deliberately skips it (liveness probe, contract §6.1).
 *
 * Serverless resilience: a cold start whose connection attempt failed (e.g.
 * Atlas still propagating an IP-allowlist change) used to brick the warm
 * instance until the next recycle, because this check never retried. When
 * `db` is null we now kick the module-cached `connectToMongoDB()` promise —
 * concurrent requests share that single attempt — and only answer 503 when
 * it genuinely fails.
 */
export function ensureDatabase(req, res, next) {
  if (getDb()) return next();

  connectToMongoDB()
    .then(() => next())
    .catch(() => next(ApiError.serviceUnavailable('Database not connected')));
}
