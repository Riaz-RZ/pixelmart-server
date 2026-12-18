import { ObjectId } from 'mongodb';
import { getCollection } from '../config/db.js';
import { COLLECTIONS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { buildPagination } from '../utils/pagination.js';
import { serializeUser, USER_PROJECTION } from './userService.js';

function toId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{24}$/i.test(value)) {
    throw ApiError.badRequest('Invalid id');
  }
  return new ObjectId(value);
}

// Admin endpoints additionally expose sellerApplication + blockReason;
// USER_PROJECTION (profile responses) never carries them.
const ADMIN_USER_PROJECTION = { ...USER_PROJECTION, sellerApplication: 1, blockReason: 1 };

export async function listUsers({ q, role, status, page, limit }) {
  const filter = {};
  if (q) {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { email: { $regex: escaped, $options: 'i' } },
    ];
  }
  if (role) filter.role = role;
  if (status) filter.status = status;

  const users = getCollection(COLLECTIONS.USERS);
  const projection = { name: 1, email: 1, role: 1, status: 1, image: 1, blockReason: 1, createdAt: 1 };
  const [docs, total] = await Promise.all([
    users.find(filter, { projection }).sort({ createdAt: -1 })
      .skip((page - 1) * limit).limit(limit).toArray(),
    users.countDocuments(filter),
  ]);
  return {
    users: docs.map((doc) => ({ ...doc, _id: doc._id.toString() })),
    pagination: buildPagination(total, page, limit),
  };
}

export async function getUser(id) {
  const user = await getCollection(COLLECTIONS.USERS).findOne(
    { _id: toId(id) },
    { projection: ADMIN_USER_PROJECTION }
  );
  if (!user) throw ApiError.notFound('User not found');
  return serializeUser(user);
}

async function ensureNotLastActiveAdmin(targetId, willNoLongerBeActiveAdmin) {
  if (!willNoLongerBeActiveAdmin) return;
  const users = getCollection(COLLECTIONS.USERS);
  const activeAdmins = await users.countDocuments({ role: 'admin', status: 'active' });
  const target = await users.findOne(
    { _id: targetId },
    { projection: { role: 1, status: 1 } }
  );
  if (target?.role === 'admin' && target?.status === 'active' && activeAdmins <= 1) {
    throw ApiError.conflict('The last active admin cannot be demoted or blocked');
  }
}

export async function changeUserRole(id, role) {
  const _id = toId(id);
  await ensureNotLastActiveAdmin(_id, role !== 'admin');
  const result = await getCollection(COLLECTIONS.USERS).findOneAndUpdate(
    { _id },
    { $set: { role, updatedAt: new Date() } },
    { returnDocument: 'after', projection: ADMIN_USER_PROJECTION }
  );
  if (!result) throw ApiError.notFound('User not found');
  return serializeUser(result);
}

export async function changeUserStatus(id, status, reason) {
  const _id = toId(id);
  await ensureNotLastActiveAdmin(_id, status === 'blocked');
  const result = await getCollection(COLLECTIONS.USERS).findOneAndUpdate(
    { _id },
    // Blocking stores the admin's reason; unblocking clears it.
    { $set: { status, blockReason: status === 'blocked' ? reason : null, updatedAt: new Date() } },
    { returnDocument: 'after', projection: ADMIN_USER_PROJECTION }
  );
  if (!result) throw ApiError.notFound('User not found');
  return serializeUser(result);
}

function serializeAdminOrder(order) {
  return {
    _id: order._id.toString(),
    orderNo: order.orderNo,
    buyerId: order.buyerId.toString(),
    buyerName: order.buyerName ?? null,
    buyerEmail: order.buyerEmail ?? null,
    items: (order.items ?? []).map((item) => ({
      productId: item.productId.toString(),
      title: item.title,
      thumbnail: item.thumbnail ?? null,
      sellerId: item.sellerId.toString(),
      quantity: item.quantity,
      unitPricePaid: item.unitPricePaid,
    })),
    subtotal: order.subtotal,
    discountTotal: order.discountTotal,
    total: order.total,
    currency: order.currency,
    status: order.status,
    payment: order.payment ? {
      gateway: order.payment.gateway,
      status: order.payment.status,
      amount: order.payment.amount,
      currency: order.payment.currency,
      transactionId: order.payment.transactionId ?? null,
      validatedAt: order.payment.validatedAt ?? null,
    } : null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export async function listOrders({ q, status, page, limit }) {
  const filter = {};
  if (status) filter.status = status;
  if (q) {
    if (/^[0-9a-f]{24}$/i.test(q)) filter._id = new ObjectId(q);
    else if (/^PM-/i.test(q)) filter.orderNo = q;
    else {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.buyerEmail = { $regex: escaped, $options: 'i' };
    }
  }
  const orders = getCollection(COLLECTIONS.ORDERS);
  const [docs, total] = await Promise.all([
    orders.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    orders.countDocuments(filter),
  ]);
  return { orders: docs.map(serializeAdminOrder), pagination: buildPagination(total, page, limit) };
}

export async function getOrder(id) {
  const filter = /^[0-9a-f]{24}$/i.test(id)
    ? { _id: new ObjectId(id) }
    : { orderNo: id };
  const order = await getCollection(COLLECTIONS.ORDERS).findOne(filter);
  if (!order) throw ApiError.notFound('Order not found');
  return serializeAdminOrder(order);
}

export async function listPayments({ q, status, page, limit }) {
  const filter = {};
  if (status) filter['payment.status'] = status;
  if (q) filter['payment.transactionId'] = q;
  const orders = getCollection(COLLECTIONS.ORDERS);
  const [docs, total] = await Promise.all([
    orders.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    orders.countDocuments(filter),
  ]);
  const payments = docs.map((order) => ({
    transactionId: order.payment?.transactionId ?? null,
    orderNo: order.orderNo,
    buyer: { name: order.buyerName ?? null, email: order.buyerEmail ?? null },
    gateway: order.payment?.gateway ?? 'stripe',
    amount: order.payment?.amount ?? order.total,
    currency: order.payment?.currency ?? order.currency,
    status: order.payment?.status ?? 'pending',
    validatedAt: order.payment?.validatedAt ?? null,
  }));
  return { payments, pagination: buildPagination(total, page, limit) };
}
