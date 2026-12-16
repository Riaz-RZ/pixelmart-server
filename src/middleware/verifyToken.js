import { createRemoteJWKSet, decodeProtectedHeader, errors, jwtVerify } from 'jose';
import { ObjectId } from 'mongodb';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { getCollection, getDb } from '../config/db.js';
import { COLLECTIONS, ROLES, USER_STATUS } from '../config/constants.js';

const VALID_ROLES = new Set(ROLES);

// JWKS is fetched once and cached by jose (and by this module-level handle).
let remoteJwks = null;

function getRemoteJwks() {
  if (remoteJwks) return remoteJwks;

  // The auth server normally lives at BETTER_AUTH_URL; the cohort fallback is CLIENT_URL.
  const base = env.betterAuthUrl || env.clientUrl;
  let jwksUrl;
  try {
    jwksUrl = new URL('/api/auth/jwks', base);
  } catch {
    throw ApiError.serviceUnavailable('The Better Auth URL is invalid');
  }

  remoteJwks = createRemoteJWKSet(jwksUrl);
  return remoteJwks;
}

async function verifySignature(token, header) {
  // One branch per algorithm, each with its own allowlist — alg confusion is
  // impossible: an attacker-chosen header can only select a branch that still
  // requires a valid signature (EdDSA key from JWKS / shared HS256 secret).
  if (header.alg === 'EdDSA') {
    return (await jwtVerify(token, getRemoteJwks(), {
      algorithms: ['EdDSA'],
      requiredClaims: ['exp', 'sub'],
    })).payload;
  }

  if (header.alg === 'HS256') {
    // Plan §6.2 fallback: symmetric verification with the shared secret
    // (used when the deployed auth server does not expose JWKS).
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret) {
      throw ApiError.serviceUnavailable('HS256 verification is not configured (BETTER_AUTH_SECRET is missing)');
    }
    return (await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ['HS256'],
      requiredClaims: ['exp', 'sub'],
    })).payload;
  }

  throw ApiError.unauthenticated('The Bearer token is invalid or expired');
}

/**
 * Plan §6.2: Bearer JWT → verify against Better Auth's JWKS (EdDSA) or the
 * shared secret (HS256) → load the user from the DB → attach req.user.
 * The DB is authoritative: role and status come from the fresh read, never
 * from the token claims. Never mutates the DB.
 */
export async function verifyToken(req, res, next) {
  const match = req.get('authorization')?.trim().match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    return next(ApiError.unauthenticated('A Bearer token is required'));
  }
  const token = match[1];

  let header;
  try {
    header = decodeProtectedHeader(token);
  } catch {
    return next(ApiError.unauthenticated('The Bearer token is invalid or expired'));
  }

  let payload;
  try {
    payload = await verifySignature(token, header);
  } catch (error) {
    if (error instanceof ApiError) return next(error);

    if (error instanceof errors.JOSEError) {
      // Signature/exp/claim failures → 401 (client clears the token and refetches).
      if (error.code === 'ERR_JWKS_TIMEOUT') {
        return next(ApiError.serviceUnavailable('Better Auth key lookup timed out'));
      }
      return next(ApiError.unauthenticated('The Bearer token is invalid or expired'));
    }

    // Network failure reaching the JWKS endpoint → 503, not 401.
    if (error instanceof TypeError) {
      return next(ApiError.serviceUnavailable('Could not reach the Better Auth key endpoint'));
    }

    return next(error);
  }

  // Claims validation (step 4): sub must be a real id, email a string,
  // role one of the three assignment roles — otherwise the token is invalid.
  if (
    typeof payload.sub !== 'string' ||
    !ObjectId.isValid(payload.sub) ||
    typeof payload.email !== 'string' ||
    !VALID_ROLES.has(payload.role)
  ) {
    return next(ApiError.unauthenticated('The Bearer token is missing required user claims'));
  }

  // Freshness check (step 5): load the user from the DB on EVERY request.
  if (!getDb()) {
    return next(ApiError.serviceUnavailable('Database not connected'));
  }

  let user;
  try {
    user = await getCollection(COLLECTIONS.USERS).findOne({ _id: new ObjectId(payload.sub) });
  } catch (error) {
    return next(error); // DB fault → 500 INTERNAL_ERROR (logged centrally)
  }

  if (!user) {
    return next(ApiError.unauthenticated('The user no longer exists'));
  }
  if (user.status === USER_STATUS.BLOCKED) {
    // Immediate effect: status is re-read per request (plan §6.2 / §6.5).
    return next(ApiError.forbidden('Your account has been blocked', 'ACCOUNT_BLOCKED'));
  }
  if (!VALID_ROLES.has(user.role)) {
    return next(ApiError.forbidden('Your account has an invalid role'));
  }

  // DB wins over the token claim for role/status/email/name (step 6).
  req.user = {
    id: payload.sub,
    email: user.email,
    name: typeof user.name === 'string' ? user.name : '',
    role: user.role,
    status: user.status ?? USER_STATUS.ACTIVE,
  };

  return next();
}
