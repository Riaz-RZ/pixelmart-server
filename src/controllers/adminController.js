import { ApiResponse } from '../utils/ApiResponse.js';
import { parsePagination } from '../utils/pagination.js';
import {
  assertObjectId,
  assertPlainObject,
  parseSearchTerm,
  parseOptionalRole,
  parseOptionalUserStatus,
  parseRole,
  parseUserStatus,
  parseOrderStatus,
  parsePaymentStatus,
  requiredString,
} from '../utils/validate.js';
import * as adminService from '../services/adminService.js';

export async function listAdminUsers(req, res) {
  const q = parseSearchTerm(req.query.q, 'q');
  const role = parseOptionalRole(req.query.role);
  const status = parseOptionalUserStatus(req.query.status);
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const data = await adminService.listUsers({ q, role, status, page, limit });
  return ApiResponse.success(res, 'Users fetched', data);
}

export async function getAdminUser(req, res) {
  const id = assertObjectId(req.params.id);
  const user = await adminService.getUser(id);
  return ApiResponse.success(res, 'User fetched', { user });
}

export async function changeAdminUserRole(req, res) {
  const id = assertObjectId(req.params.id);
  const body = assertPlainObject(req.body);
  const role = parseRole(body.role);
  const user = await adminService.changeUserRole(id, role);
  return ApiResponse.success(res, 'Role updated', { user });
}

export async function changeAdminUserStatus(req, res) {
  const id = assertObjectId(req.params.id);
  const body = assertPlainObject(req.body);
  const status = parseUserStatus(body.status);
  // Blocking requires a reason (5–500), same rule as every other admin action.
  const reason = status === 'blocked'
    ? requiredString(body.reason, 'reason', { min: 5, max: 500, trim: true })
    : undefined;
  const user = await adminService.changeUserStatus(id, status, reason);
  return ApiResponse.success(res, 'Status updated', { user });
}

export async function listAdminOrders(req, res) {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;
  const status = parseOrderStatus(req.query.status);
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const data = await adminService.listOrders({ q, status, page, limit });
  return ApiResponse.success(res, 'Orders fetched', data);
}

export async function getAdminOrder(req, res) {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const order = await adminService.getOrder(id);
  return ApiResponse.success(res, 'Order fetched', { order });
}

export async function listAdminPayments(req, res) {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;
  const status = parsePaymentStatus(req.query.status);
  const { page, limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const data = await adminService.listPayments({ q, status, page, limit });
  return ApiResponse.success(res, 'Payments fetched', data);
}
