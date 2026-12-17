import { ObjectId } from 'mongodb';
import { getCollection } from '../config/db.js';
import { COLLECTIONS, PLATFORM_COMMISSION_RATE } from '../config/constants.js';
import { buildPagination } from '../utils/pagination.js';
import { ApiError } from '../utils/ApiError.js';

export async function buyerStats(user) {
  const buyerId = new ObjectId(user.id);
  const orders = getCollection(COLLECTIONS.ORDERS);
  const reviews = getCollection(COLLECTIONS.REVIEWS);

  const [paid, recent, totalReviews] = await Promise.all([
    orders.aggregate([
      { $match: { buyerId, 'payment.status': 'paid' } },
      { $group: {
        _id: null,
        totalPurchases: { $sum: 1 },
        totalSpent: { $sum: '$total' },
        products: { $addToSet: '$items.productId' },
      } },
    ]).toArray(),
    orders.find({ buyerId }).sort({ createdAt: -1 }).limit(5).toArray(),
    reviews.countDocuments({ buyerId }),
  ]);

  const row = paid[0];
  const purchasedIds = row?.products?.flat() ?? [];
  return {
    overview: {
      totalPurchases: row?.totalPurchases ?? 0,
      totalSpent: row ? Math.round(row.totalSpent * 100) / 100 : 0,
      purchasedProducts: new Set(purchasedIds.map((id) => id.toString())).size,
      totalReviews,
    },
    recentPurchases: recent.map((order) => ({
      orderNo: order.orderNo,
      createdAt: order.createdAt,
      total: order.total,
      paymentStatus: order.payment?.status ?? 'pending',
      orderStatus: order.status,
      itemCount: (order.items ?? []).reduce((sum, item) => sum + item.quantity, 0),
    })),
  };
}

function monthSeries(match) {
  return [
    { $match: match },
    { $unwind: '$items' },
    { $match: { 'items.sellerId': match.sellerId } },
  ];
}

export async function sellerStats(user) {
  const sellerId = new ObjectId(user.id);
  const products = getCollection(COLLECTIONS.PRODUCTS);
  const orders = getCollection(COLLECTIONS.ORDERS);

  const [statusRows, salesRow, monthlySales, bestSellers, ratingRow] = await Promise.all([
    products.aggregate([
      { $match: { sellerId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]).toArray(),
    orders.aggregate([
      { $match: { 'payment.status': 'paid', 'items.sellerId': sellerId } },
      { $unwind: '$items' },
      { $match: { 'items.sellerId': sellerId } },
      { $group: { _id: null, totalSales: { $sum: '$items.quantity' },
        gross: { $sum: { $multiply: ['$items.unitPricePaid', '$items.quantity'] } },
        commission: { $sum: '$items.commissionAmount' },
        net: { $sum: '$items.netAmount' } } },
    ]).toArray(),
    orders.aggregate([
      { $match: { 'payment.status': 'paid', 'items.sellerId': sellerId } },
      { $unwind: '$items' },
      { $match: { 'items.sellerId': sellerId } },
      { $group: {
        _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
        units: { $sum: '$items.quantity' },
        gross: { $sum: { $multiply: ['$items.unitPricePaid', '$items.quantity'] } },
        net: { $sum: '$items.netAmount' },
      } },
      { $sort: { _id: -1 } },
      { $limit: 12 },
    ]).toArray(),
    products.find({ sellerId }).sort({ totalSales: -1 }).limit(5).toArray(),
    products.aggregate([
      { $match: { sellerId } },
      { $group: { _id: null, avg: { $avg: '$rating.avg' } } },
    ]).toArray(),
  ]);

  const statusCounts = Object.fromEntries(statusRows.map((row) => [row._id, row.count]));
  const sales = salesRow[0] ?? { totalSales: 0, gross: 0, commission: 0, net: 0 };
  const averageRating = ratingRow[0]?.avg ?? 0;

  return {
    overview: {
      totalProducts: Object.values(statusCounts).reduce((sum, count) => sum + count, 0),
      approved: statusCounts.approved ?? 0,
      pending: statusCounts.pending ?? 0,
      rejected: statusCounts.rejected ?? 0,
      totalSales: sales.totalSales,
      grossEarnings: Math.round(sales.gross * 100) / 100,
      commission: Math.round(sales.commission * 100) / 100,
      netEarnings: Math.round(sales.net * 100) / 100,
      averageRating: Math.round(averageRating * 100) / 100,
    },
    monthlySales: monthlySales.reverse().map((row) => ({
      month: row._id, units: row.units,
      gross: Math.round(row.gross * 100) / 100,
      net: Math.round(row.net * 100) / 100,
    })),
    bestSellers: bestSellers.map((product) => ({
      productId: product._id.toString(),
      title: product.name,
      thumbnail: product.thumbnail,
      totalSales: product.totalSales ?? 0,
    })),
  };
}

export async function sellerSales(user, { from, to, page, limit }) {
  return sellerSalesPage(user, { from, to, page, limit }, false);
}

export async function sellerEarnings(user, { from, to, page, limit }) {
  const result = await sellerSalesPage(user, { from, to, page, limit }, true);
  return {
    summary: result.summary,
    history: result.history,
    pagination: result.pagination,
  };
}

async function sellerSalesPage(user, { from, to, page, limit }, includeSummary) {
  const sellerId = new ObjectId(user.id);
  const match = { 'payment.status': 'paid', 'items.sellerId': sellerId };
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = from;
    if (to) match.createdAt.$lte = to;
  }

  const pipeline = [
    { $match: match },
    { $unwind: '$items' },
    { $match: { 'items.sellerId': sellerId } },
    { $sort: { createdAt: -1 } },
  ];
  const rows = await getCollection(COLLECTIONS.ORDERS).aggregate(pipeline).toArray();
  const sales = rows.map((order) => {
    const item = order.items;
    const gross = Math.round(item.unitPricePaid * item.quantity * 100) / 100;
    const commission = Math.round(gross * PLATFORM_COMMISSION_RATE * 100) / 100;
    const net = Math.round((gross - commission) * 100) / 100;
    return {
      orderNo: order.orderNo,
      productId: item.productId.toString(),
      title: item.title,
      thumbnail: item.thumbnail ?? null,
      purchasedAt: order.createdAt,
      quantity: item.quantity,
      gross,
      commission,
      net,
    };
  });
  const total = sales.length;
  const history = sales.slice((page - 1) * limit, page * limit);
  const summary = sales.reduce((acc, row) => {
    acc.grossSales += row.gross;
    acc.commission += row.commission;
    acc.netEarnings += row.net;
    acc.paidItems += row.quantity;
    return acc;
  }, { grossSales: 0, commission: 0, netEarnings: 0, paidItems: 0, currency: 'usd' });
  summary.grossSales = Math.round(summary.grossSales * 100) / 100;
  summary.commission = Math.round(summary.commission * 100) / 100;
  summary.netEarnings = Math.round(summary.netEarnings * 100) / 100;

  const result = {
    sales: history,
    pagination: buildPagination(total, page, limit),
  };
  if (includeSummary) {
    result.summary = summary;
    result.history = history;
  }
  return result;
}

export async function adminStats() {
  const users = getCollection(COLLECTIONS.USERS);
  const products = getCollection(COLLECTIONS.PRODUCTS);
  const orders = getCollection(COLLECTIONS.ORDERS);

  const [roleCounts, productCount, pendingApprovals, orderStats, monthlySales, monthlyRegistrations, categoryDistribution] =
    await Promise.all([
      users.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]).toArray(),
      products.countDocuments(),
      products.countDocuments({ status: 'pending' }),
      orders.aggregate([
        { $facet: {
          totals: [{ $count: 'orders' }],
          revenue: [
            { $match: { 'payment.status': 'paid' } },
            { $group: { _id: null, revenue: { $sum: '$total' } } },
          ],
        } },
      ]).toArray(),
      orders.aggregate([
        { $match: { 'payment.status': 'paid' } },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, orders: { $sum: 1 }, revenue: { $sum: '$total' } } },
        { $sort: { _id: -1 } }, { $limit: 12 },
      ]).toArray(),
      users.aggregate([
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
        { $sort: { _id: -1 } }, { $limit: 12 },
      ]).toArray(),
      products.aggregate([
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]).toArray(),
    ]);

  const roles = Object.fromEntries(roleCounts.map((row) => [row._id, row.count]));
  const totalsRow = orderStats[0]?.totals?.[0] ?? { orders: 0 };
  const revenueRow = orderStats[0]?.revenue?.[0] ?? { revenue: 0 };
  return {
    totals: {
      users: roleCounts.reduce((sum, row) => sum + row.count, 0),
      sellers: roles.seller ?? 0,
      buyers: roles.buyer ?? 0,
      admins: roles.admin ?? 0,
      products: productCount,
      pendingApprovals,
      orders: totalsRow.orders,
      verifiedRevenue: Math.round(revenueRow.revenue * 100) / 100,
    },
    monthlySales: monthlySales.reverse().map((row) => ({
      month: row._id, orders: row.orders, revenue: Math.round(row.revenue * 100) / 100,
    })),
    monthlyRegistrations: monthlyRegistrations.reverse().map((row) => ({ month: row._id, count: row.count })),
    categoryDistribution: categoryDistribution.map((row) => ({ category: row._id, count: row.count })),
  };
}
