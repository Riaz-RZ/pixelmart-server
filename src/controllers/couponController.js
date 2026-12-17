import { ApiResponse } from '../utils/ApiResponse.js';
import { assertPlainObject, assertObjectId, requiredString, requiredNumber, optionalString } from '../utils/validate.js';
import * as couponService from '../services/couponService.js';

export async function listCoupons(req, res) {
  const data = await couponService.listCoupons();
  return ApiResponse.success(res, 'Coupons fetched', data);
}

export async function createCoupon(req, res) {
  const body = assertPlainObject(req.body);
  const input = {
    code: requiredString(body.code, 'code', { min: 2, max: 40, trim: true }),
    type: requiredString(body.type, 'type', { trim: true }),
    value: requiredNumber(body.value, 'value', { min: 0.01 }),
    expiresAt: requiredString(body.expiresAt, 'expiresAt', { trim: true }),
    usageLimit: body.usageLimit,
    active: body.active,
  };
  const data = await couponService.createCoupon(input);
  return ApiResponse.success(res, 'Coupon created', data, 201);
}

export async function updateCoupon(req, res) {
  const id = assertObjectId(req.params.id, 'id');
  const body = assertPlainObject(req.body);
  const patch = {};
  if ('code' in body) patch.code = optionalString(body.code, 'code', { min: 2, max: 40, trim: true });
  if ('type' in body) patch.type = optionalString(body.type, 'type', { trim: true });
  if ('value' in body) patch.value = body.value;
  if ('expiresAt' in body) patch.expiresAt = body.expiresAt;
  if ('usageLimit' in body) patch.usageLimit = body.usageLimit;
  if ('active' in body) patch.active = body.active;
  const data = await couponService.updateCoupon(id, patch);
  return ApiResponse.success(res, 'Coupon updated', data);
}

export async function deleteCoupon(req, res) {
  const id = assertObjectId(req.params.id, 'id');
  const data = await couponService.deleteCoupon(id);
  return ApiResponse.success(res, 'Coupon deleted', data);
}
