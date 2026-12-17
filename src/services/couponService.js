import { ObjectId } from 'mongodb';
import { getCollection } from '../config/db.js';
import { COLLECTIONS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';

function serializeCoupon(coupon) {
  return {
    _id: coupon._id.toString(),
    code: coupon.code,
    type: coupon.type,
    value: coupon.value,
    expiresAt: coupon.expiresAt,
    usageLimit: coupon.usageLimit,
    usedCount: coupon.usedCount ?? 0,
    active: coupon.active !== false,
  };
}

async function getPlatformAdmin() {
  const admin = await getCollection(COLLECTIONS.USERS).findOne(
    { role: 'admin', status: 'active' },
    { projection: { platform: 1 } }
  );
  return admin;
}

function parseCreate(input) {
  if (!input.code || typeof input.code !== 'string') throw ApiError.badRequest('code is required');
  const code = input.code.trim().toUpperCase();
  if (code.length < 2 || code.length > 40) throw ApiError.badRequest('code must be between 2 and 40 characters');
  if (!['percent', 'fixed'].includes(input.type)) throw ApiError.badRequest('type must be percent or fixed');
  if (typeof input.value !== 'number' || !Number.isFinite(input.value) || input.value <= 0) {
    throw ApiError.badRequest('value must be greater than 0');
  }
  if (input.type === 'percent' && input.value > 100) throw ApiError.badRequest('percent value must not exceed 100');
  const expiresAt = new Date(input.expiresAt);
  if (!input.expiresAt || Number.isNaN(expiresAt.getTime())) throw ApiError.badRequest('expiresAt must be a valid ISO date');
  if (!Number.isInteger(input.usageLimit) || input.usageLimit < 1) throw ApiError.badRequest('usageLimit must be an integer at least 1');
  if (input.active !== undefined && typeof input.active !== 'boolean') throw ApiError.badRequest('active must be a boolean');

  return {
    _id: new ObjectId(),
    code,
    type: input.type,
    value: input.value,
    expiresAt,
    usageLimit: input.usageLimit,
    usedCount: 0,
    usedBy: [],
    active: input.active !== false,
  };
}

export async function listCoupons() {
  const admin = await getPlatformAdmin();
  const coupons = admin?.platform?.coupons ?? [];
  return { coupons: coupons.map(serializeCoupon) };
}

export async function createCoupon(input) {
  const coupon = parseCreate(input);
  const admin = await getPlatformAdmin();
  if (!admin) throw ApiError.serviceUnavailable('No active admin is available for coupon storage');

  const users = getCollection(COLLECTIONS.USERS);
  const duplicate = (admin.platform?.coupons ?? []).some((item) => item.code === coupon.code);
  if (duplicate) throw ApiError.conflict('A coupon with this code already exists');

  await users.updateOne(
    { _id: admin._id },
    { $push: { 'platform.coupons': coupon }, $set: { updatedAt: new Date() } }
  );
  return { coupon: serializeCoupon(coupon) };
}

export async function updateCoupon(id, patch) {
  if (!/^[0-9a-f]{24}$/i.test(id)) throw ApiError.badRequest('Invalid coupon id');
  const admin = await getPlatformAdmin();
  if (!admin) throw ApiError.notFound('Coupon not found');
  const couponId = new ObjectId(id);
  const coupon = (admin.platform?.coupons ?? []).find((item) => item._id.toString() === id);
  if (!coupon) throw ApiError.notFound('Coupon not found');

  const set = {};
  if ('code' in patch) {
    if (typeof patch.code !== 'string') throw ApiError.badRequest('code must be a string');
    const code = patch.code.trim().toUpperCase();
    if (code.length < 2 || code.length > 40) throw ApiError.badRequest('code must be between 2 and 40 characters');
    if ((admin.platform?.coupons ?? []).some((item) => item._id.toString() !== id && item.code === code)) {
      throw ApiError.conflict('A coupon with this code already exists');
    }
    set['platform.coupons.$[coupon].code'] = code;
  }
  if ('type' in patch) {
    if (!['percent', 'fixed'].includes(patch.type)) throw ApiError.badRequest('type must be percent or fixed');
    set['platform.coupons.$[coupon].type'] = patch.type;
  }
  if ('value' in patch) {
    if (typeof patch.value !== 'number' || !Number.isFinite(patch.value) || patch.value <= 0) throw ApiError.badRequest('value must be greater than 0');
    const type = patch.type ?? coupon.type;
    if (type === 'percent' && patch.value > 100) throw ApiError.badRequest('percent value must not exceed 100');
    set['platform.coupons.$[coupon].value'] = patch.value;
  }
  if ('expiresAt' in patch) {
    const expiresAt = new Date(patch.expiresAt);
    if (!patch.expiresAt || Number.isNaN(expiresAt.getTime())) throw ApiError.badRequest('expiresAt must be a valid ISO date');
    set['platform.coupons.$[coupon].expiresAt'] = expiresAt;
  }
  if ('usageLimit' in patch) {
    if (!Number.isInteger(patch.usageLimit) || patch.usageLimit < 1) throw ApiError.badRequest('usageLimit must be an integer at least 1');
    set['platform.coupons.$[coupon].usageLimit'] = patch.usageLimit;
  }
  if ('active' in patch) {
    if (typeof patch.active !== 'boolean') throw ApiError.badRequest('active must be a boolean');
    set['platform.coupons.$[coupon].active'] = patch.active;
  }
  if (Object.keys(set).length === 0) throw ApiError.badRequest('Provide at least one coupon field');

  set.updatedAt = new Date();
  await getCollection(COLLECTIONS.USERS).updateOne(
    { _id: admin._id },
    { $set: set },
    { arrayFilters: [{ 'coupon._id': couponId }] }
  );
  const updated = await getCollection(COLLECTIONS.USERS).findOne(
    { _id: admin._id, 'platform.coupons._id': couponId },
    { projection: { 'platform.coupons': 1 } }
  );
  const couponUpdated = (updated.platform.coupons ?? []).find((item) => item._id.toString() === id);
  return { coupon: serializeCoupon(couponUpdated) };
}

export async function deleteCoupon(id) {
  if (!/^[0-9a-f]{24}$/i.test(id)) throw ApiError.badRequest('Invalid coupon id');
  const admin = await getPlatformAdmin();
  if (!admin) throw ApiError.notFound('Coupon not found');
  const couponId = new ObjectId(id);
  const result = await getCollection(COLLECTIONS.USERS).updateOne(
    { _id: admin._id, 'platform.coupons._id': couponId },
    { $pull: { 'platform.coupons': { _id: couponId } }, $set: { updatedAt: new Date() } }
  );
  if (result.matchedCount === 0) throw ApiError.notFound('Coupon not found');
  return { deleted: true };
}

export async function reserveCoupon(code, buyerId, subtotalCents) {
  if (!code) return null;
  if (typeof code !== 'string') throw ApiError.badRequest('couponCode must be a string');
  const normalized = code.trim().toUpperCase();
  if (normalized.length < 1 || normalized.length > 40) throw ApiError.badRequest('couponCode must be between 1 and 40 characters');

  const admin = await getPlatformAdmin();
  const coupon = (admin?.platform?.coupons ?? []).find((item) => item.code === normalized);
  if (!coupon) throw ApiError.badRequest('Invalid coupon code');
  if (coupon.active === false) throw ApiError.badRequest('Coupon is inactive');
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= Date.now()) throw ApiError.badRequest('Coupon has expired');
  if ((coupon.usedCount ?? 0) >= coupon.usageLimit) throw ApiError.badRequest('Coupon usage limit has been reached');
  if ((coupon.usedBy ?? []).some((id) => id.toString() === buyerId)) throw ApiError.badRequest('Coupon has already been used by this buyer');

  const buyerObjectId = new ObjectId(buyerId);
  const result = await getCollection(COLLECTIONS.USERS).updateOne(
    {
      _id: admin._id,
      'platform.coupons': {
        $elemMatch: {
          _id: coupon._id,
          active: { $ne: false },
          expiresAt: { $gt: new Date() },
          usedCount: { $lt: coupon.usageLimit },
          usedBy: { $ne: buyerObjectId },
        },
      },
    },
    {
      $inc: { 'platform.coupons.$[coupon].usedCount': 1 },
      $push: { 'platform.coupons.$[coupon].usedBy': buyerObjectId },
      $set: { updatedAt: new Date() },
    },
    { arrayFilters: [{ 'coupon._id': coupon._id }] }
  );
  if (result.matchedCount === 0) throw ApiError.badRequest('Coupon is no longer available');

  const discountCents = coupon.type === 'percent'
    ? Math.round(subtotalCents * coupon.value / 100)
    : Math.round(coupon.value * 100);
  const cappedDiscount = Math.min(discountCents, subtotalCents);
  return {
    snapshot: { code: coupon.code, type: coupon.type, value: coupon.value, amount: cappedDiscount / 100 },
    discountCents: cappedDiscount,
  };
}

export async function rollbackCoupon(code, buyerId) {
  if (!code) return;
  const normalized = code.trim().toUpperCase();
  const admin = await getPlatformAdmin();
  if (!admin) return;
  await getCollection(COLLECTIONS.USERS).updateOne(
    { _id: admin._id, 'platform.coupons.code': normalized },
    {
      $inc: { 'platform.coupons.$[coupon].usedCount': -1 },
      $pull: { 'platform.coupons.$[coupon].usedBy': new ObjectId(buyerId) },
    },
    { arrayFilters: [{ 'coupon.code': normalized }] }
  );
}
