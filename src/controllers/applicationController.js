import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import {
  assertObjectId,
  assertPlainObject,
  optionalHttpUrl,
  optionalString,
  requiredString,
} from '../utils/validate.js';
import { APPLICATION_STATUSES } from '../config/constants.js';
import { parsePagination } from '../utils/pagination.js';
import * as applicationService from '../services/applicationService.js';

/** POST /api/seller-applications — body shape only; business rules live in the service. */
export async function submitApplication(req, res) {
  const body = assertPlainObject(req.body);

  const input = {
    storeName: requiredString(body.storeName, 'storeName', { min: 3, max: 80, trim: true }),
    storeDescription: requiredString(body.storeDescription, 'storeDescription', {
      min: 10,
      max: 1000,
      trim: true,
    }),
    website: optionalHttpUrl(body.website, 'website', { max: 500 }),
    motivation: optionalString(body.motivation, 'motivation', { max: 1000 }),
  };

  const application = await applicationService.submitApplication(req.user.id, input);
  return ApiResponse.success(res, 'Application submitted', { application });
}

/** GET /api/seller-applications/me */
export async function getMyApplication(req, res) {
  const application = await applicationService.getApplicationStatus(req.user.id);
  return ApiResponse.success(res, 'Application status retrieved', { application });
}

/** GET /api/admin/seller-applications — status filter + pagination (default limit 10). */
export async function listApplications(req, res) {
  const status = req.query.status || undefined; // read-only query, never mutated
  if (status !== undefined && !APPLICATION_STATUSES.includes(status)) {
    throw ApiError.badRequest('status must be pending, approved or rejected');
  }

  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const { applications, pagination } = await applicationService.listApplications({
    status,
    page,
    limit,
    skip,
  });

  return ApiResponse.success(res, 'Applications retrieved', { applications, pagination });
}

/** PATCH /api/admin/seller-applications/:id/approve — id is the USER id (contract §8). */
export async function approveApplication(req, res) {
  const id = assertObjectId(req.params.id);
  const user = await applicationService.approveApplication(id, req.user.id);
  return ApiResponse.success(res, 'Application approved', { user });
}

/** PATCH /api/admin/seller-applications/:id/reject — reason 5–500 required. */
export async function rejectApplication(req, res) {
  const id = assertObjectId(req.params.id);
  const body = assertPlainObject(req.body);
  const reason = requiredString(body.reason, 'reason', { min: 5, max: 500, trim: true });

  const user = await applicationService.rejectApplication(id, req.user.id, reason);
  return ApiResponse.success(res, 'Application rejected', { user });
}
