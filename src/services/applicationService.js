import { ApiError } from '../utils/ApiError.js';
import { getCollection } from '../config/db.js';
import { COLLECTIONS, APPLICATION_STATUSES } from '../config/constants.js';
import { buildPagination } from '../utils/pagination.js';
import { toUserId, serializeUser, USER_PROJECTION } from './userService.js';

// The application is the embedded `user.sellerApplication` subdocument
// (six-collection rule) — every write below is a single updateOne on `user`.

function serializeApplication(user, { includeUser = false } = {}) {
  const app = user.sellerApplication;
  const out = {
    userId: user._id.toString(),
    status: app.status,
    storeName: app.storeName,
    storeDescription: app.storeDescription,
    ...(app.website ? { website: app.website } : {}),
    ...(app.motivation !== undefined ? { motivation: app.motivation } : {}),
    submittedAt: app.submittedAt ?? null,
    reviewedAt: app.reviewedAt ?? null,
    rejectionReason: app.rejectionReason ?? null,
  };
  if (includeUser) {
    // Contract §5.5: the `user` object is included for admin views only.
    out.user = { name: user.name, email: user.email, image: user.image ?? null };
  }
  return out;
}

/**
 * POST /api/seller-applications — buyer submits or re-submits.
 * State machine: none|rejected → pending (the subdocument is REPLACED, so a
 * re-application clears the previous rejection). pending/approved → 409.
 */
export async function submitApplication(userId, input) {
  const users = getCollection(COLLECTIONS.USERS);
  const _id = toUserId(userId);

  const application = {
    status: 'pending',
    storeName: input.storeName,
    storeDescription: input.storeDescription,
    submittedAt: new Date(),
  };
  if (input.website) application.website = input.website;
  if (input.motivation !== undefined) application.motivation = input.motivation;

  // Atomic guard: only write while the applicant is still a buyer with no
  // pending/approved application ($nin also matches an absent subdocument).
  const result = await users.updateOne(
    { _id, role: 'buyer', 'sellerApplication.status': { $nin: ['pending', 'approved'] } },
    { $set: { sellerApplication: application, updatedAt: new Date() } }
  );

  if (result.matchedCount === 0) {
    const current = await users.findOne({ _id }, { projection: { role: 1, 'sellerApplication.status': 1 } });
    if (!current) throw ApiError.unauthenticated('The user no longer exists');
    if (current.role !== 'buyer') {
      throw ApiError.forbidden('Only buyers can submit a seller application');
    }
    throw ApiError.conflict('An application is already under review');
  }

  return serializeApplication({ _id, sellerApplication: application });
}

/** GET /api/seller-applications/me — own status; `{ status: "none" }` when never applied. */
export async function getApplicationStatus(userId) {
  const user = await getCollection(COLLECTIONS.USERS).findOne(
    { _id: toUserId(userId) },
    { projection: { sellerApplication: 1 } }
  );

  if (!user) throw ApiError.unauthenticated('The user no longer exists');
  if (!user.sellerApplication) return { status: 'none' };
  return serializeApplication(user);
}

/** GET /api/admin/seller-applications — queue of everyone who ever applied. */
export async function listApplications({ status, page, limit, skip }) {
  if (status !== undefined && !APPLICATION_STATUSES.includes(status)) {
    throw ApiError.badRequest('status must be pending, approved or rejected');
  }

  const filter = { sellerApplication: { $exists: true } };
  if (status) filter['sellerApplication.status'] = status;

  const users = getCollection(COLLECTIONS.USERS);
  // Page query and count run in parallel (AGENTS.md §8.4).
  const [total, docs] = await Promise.all([
    users.countDocuments(filter),
    users
      .find(filter, { projection: { name: 1, email: 1, image: 1, sellerApplication: 1 } })
      .sort({ 'sellerApplication.submittedAt': -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
  ]);

  return {
    applications: docs.map((doc) => serializeApplication(doc, { includeUser: true })),
    pagination: buildPagination(total, page, limit),
  };
}

async function loadDecidableApplication(userId) {
  const users = getCollection(COLLECTIONS.USERS);
  const _id = toUserId(userId);

  const user = await users.findOne({ _id }, { projection: { role: 1, sellerApplication: 1 } });
  if (!user || !user.sellerApplication) {
    throw ApiError.notFound('No seller application found for this user');
  }
  if (user.sellerApplication.status !== 'pending') {
    throw ApiError.conflict(
      `This application has already been decided (${user.sellerApplication.status})`
    );
  }
  return { users, _id, user };
}

/**
 * PATCH /api/admin/seller-applications/:id/approve — the automatic buyer→seller
 * promotion (plan §7.2). One atomic updateOne: application → approved, role →
 * seller, store fields copied to the top-level profile — no transactions needed.
 * The `sellerApplication.status: "pending"` filter makes it race-safe.
 */
export async function approveApplication(userId, adminId) {
  const { users, _id, user } = await loadDecidableApplication(userId);

  // Last-admin groundwork: never let an approval demote an admin account.
  if (user.role === 'admin') {
    throw ApiError.conflict('Admin accounts cannot be approved as sellers');
  }

  const now = new Date();
  const result = await users.updateOne(
    { _id, 'sellerApplication.status': 'pending' },
    {
      $set: {
        role: 'seller',
        storeName: user.sellerApplication.storeName,
        storeDescription: user.sellerApplication.storeDescription,
        'sellerApplication.status': 'approved',
        'sellerApplication.reviewedAt': now,
        'sellerApplication.reviewedBy': toUserId(adminId),
        updatedAt: now,
      },
    }
  );

  if (result.matchedCount === 0) {
    throw ApiError.conflict('The application was just decided by someone else');
  }

  const updated = await users.findOne({ _id }, { projection: USER_PROJECTION });
  return serializeUser(updated);
}

/**
 * PATCH /api/admin/seller-applications/:id/reject — requires a reason that is
 * stored and shown to the applicant. Role stays "buyer".
 */
export async function rejectApplication(userId, adminId, reason) {
  const { users, _id, user } = await loadDecidableApplication(userId);

  const now = new Date();
  const result = await users.updateOne(
    { _id, 'sellerApplication.status': 'pending' },
    {
      $set: {
        'sellerApplication.status': 'rejected',
        'sellerApplication.rejectionReason': reason,
        'sellerApplication.reviewedAt': now,
        'sellerApplication.reviewedBy': toUserId(adminId),
        updatedAt: now,
      },
    }
  );

  if (result.matchedCount === 0) {
    throw ApiError.conflict('The application was just decided by someone else');
  }

  // Role untouched — rejected applicants stay buyers (plan §7.2).
  const updated = await users.findOne({ _id }, { projection: USER_PROJECTION });
  return serializeUser(updated);
}
