import { ApiResponse } from '../utils/ApiResponse.js';
import { assertPlainObject, optionalHttpUrl, optionalString } from '../utils/validate.js';
import { getProfile, updateProfile, updateSellerProfile as updateSellerProfileService } from '../services/userService.js';

/** GET /api/users/me — profile from the DB, never from the client (contract §6.3). */
export async function getMe(req, res) {
  const user = await getProfile(req.user.id);
  return ApiResponse.success(res, 'Profile retrieved', { user });
}

/**
 * PATCH /api/users/me — strict allowlist { name, phone, bio, image }.
 * role / status / email / sellerApplication / ... are silently dropped
 * even if the client sends them (plan §6.5 — privilege-escalation defense).
 */
export async function updateMe(req, res) {
  const body = assertPlainObject(req.body);

  const patch = {};
  if ('name' in body) {
    patch.name = optionalString(body.name, 'name', { min: 1, max: 120, trim: true });
  }
  if ('phone' in body) {
    patch.phone = optionalString(body.phone, 'phone', { max: 30, trim: true });
  }
  if ('bio' in body) {
    patch.bio = optionalString(body.bio, 'bio', { max: 500 });
  }
  if ('image' in body) {
    patch.image = optionalHttpUrl(body.image, 'image', { max: 500 });
  }

  const user = await updateProfile(req.user.id, patch);
  return ApiResponse.success(res, 'Profile updated', { user });
}

export async function updateSellerProfile(req, res) {
  const body = assertPlainObject(req.body);
  const patch = {};
  if ('storeName' in body) patch.storeName = optionalString(body.storeName, 'storeName', { min: 3, max: 80, trim: true });
  if ('storeDescription' in body) patch.storeDescription = optionalString(body.storeDescription, 'storeDescription', { min: 10, max: 1000, trim: true });
  if ('phone' in body) patch.phone = optionalString(body.phone, 'phone', { max: 30, trim: true });
  if ('bio' in body) patch.bio = optionalString(body.bio, 'bio', { max: 500, trim: true });
  if ('image' in body) patch.image = optionalHttpUrl(body.image, 'image', { max: 500 });

  const user = await updateSellerProfileService(req.user.id, patch);
  return ApiResponse.success(res, 'Seller profile updated', { user });
}
