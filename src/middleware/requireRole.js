import { ApiError } from '../utils/ApiError.js';
import { ROLES } from '../config/constants.js';

/**
 * Role gate (assignment Challenge 4): 401 when unauthenticated, 403 when the
 * role is not allowed. Mounted after verifyToken; ownership checks stay in
 * services (they load the document anyway).
 */
export function requireRole(...allowedRoles) {
  if (allowedRoles.length === 0 || allowedRoles.some((role) => !ROLES.includes(role))) {
    throw new Error('requireRole must receive one or more valid roles');
  }

  return (req, res, next) => {
    if (!req.user) {
      return next(ApiError.unauthenticated('Authentication is required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(ApiError.forbidden('You do not have permission to perform this action'));
    }

    return next();
  };
}

// Assignment naming (plan §6.3): verifyAdmin / verifySeller / verifyBuyer.
export const verifyAdmin = requireRole('admin');
export const verifySeller = requireRole('seller');
export const verifyBuyer = requireRole('buyer');
