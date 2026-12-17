import { ObjectId } from 'mongodb';
import { ApiError } from '../utils/ApiError.js';
import { getCollection } from '../config/db.js';
import { COLLECTIONS } from '../config/constants.js';

// Response projection = contract §5.1. Nothing else is ever returned
// (no sellerApplication, wishlist, platform, emailVerified internals).
// Shared: applicationService reuses it for its `{ user }` responses.
export const USER_PROJECTION = {
  name: 1,
  email: 1,
  role: 1,
  status: 1,
  image: 1,
  phone: 1,
  bio: 1,
  storeName: 1,
  storeDescription: 1,
  createdAt: 1,
  updatedAt: 1,
};

// Only these fields may ever be written by a profile update (plan §6.5).
// Defense in depth: the controller validates values, this filters keys.
export const ALLOWED_PROFILE_FIELDS = ['name', 'phone', 'bio', 'image'];

export function toUserId(userId) {
  // verifyToken already guaranteed a valid id — this is a safety net.
  if (typeof userId !== 'string' || !ObjectId.isValid(userId)) {
    throw ApiError.unauthenticated('Invalid user id');
  }
  return new ObjectId(userId);
}

export function serializeUser(user) {
  return { ...user, _id: user._id.toString() };
}

/** Fresh DB read of the caller's own profile (contract §6.3). */
export async function getProfile(userId) {
  const user = await getCollection(COLLECTIONS.USERS).findOne(
    { _id: toUserId(userId) },
    { projection: USER_PROJECTION }
  );

  if (!user) {
    throw ApiError.unauthenticated('The user no longer exists');
  }
  return serializeUser(user);
}

/**
 * Apply an allowlisted profile patch (plan §6.5). Keys outside
 * ALLOWED_PROFILE_FIELDS are silently discarded — never mass-assigned.
 * An empty patch is a read-only no-op.
 */
export async function updateProfile(userId, patch) {
  const users = getCollection(COLLECTIONS.USERS);
  const _id = toUserId(userId);

  const safePatch = {};
  for (const key of Object.keys(patch)) {
    if (ALLOWED_PROFILE_FIELDS.includes(key)) {
      safePatch[key] = patch[key];
    }
  }

  if (Object.keys(safePatch).length === 0) {
    const current = await users.findOne({ _id }, { projection: USER_PROJECTION });
    if (!current) throw ApiError.unauthenticated('The user no longer exists');
    return serializeUser(current);
  }

  const updated = await users.findOneAndUpdate(
    { _id },
    { $set: { ...safePatch, updatedAt: new Date() } },
    { returnDocument: 'after', projection: USER_PROJECTION }
  );

  if (!updated) {
    throw ApiError.unauthenticated('The user no longer exists');
  }
  return serializeUser(updated);
}

/** Seller-only profile fields. Store-name changes backfill product/review names. */
export async function updateSellerProfile(userId, patch) {
  const users = getCollection(COLLECTIONS.USERS);
  const _id = toUserId(userId);
  const allowed = ['storeName', 'storeDescription', 'phone', 'bio', 'image'];
  const safePatch = {};
  for (const key of allowed) {
    if (patch[key] !== undefined) safePatch[key] = patch[key];
  }

  if (Object.keys(safePatch).length === 0) {
    const current = await users.findOne({ _id, role: 'seller' }, { projection: USER_PROJECTION });
    if (!current) throw ApiError.forbidden('Seller profile not found');
    return serializeUser(current);
  }

  const now = new Date();
  const updated = await users.findOneAndUpdate(
    { _id, role: 'seller' },
    { $set: { ...safePatch, updatedAt: now } },
    { returnDocument: 'after', projection: USER_PROJECTION }
  );
  if (!updated) throw ApiError.forbidden('Seller profile not found');

  if (typeof safePatch.storeName === 'string') {
    await getCollection(COLLECTIONS.PRODUCTS).updateMany(
      { sellerId: _id },
      { $set: { sellerName: safePatch.storeName, updatedAt: now } }
    );
  }
  return serializeUser(updated);
}
