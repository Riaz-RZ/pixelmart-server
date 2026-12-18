import { ObjectId } from 'mongodb';
import { getCollection } from '../config/db.js';
import { COLLECTIONS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { buildPagination } from '../utils/pagination.js';
import { serializeProductSummary } from './productService.js';

const PUBLIC_USER_PROJECTION = {
  name: 1,
  image: 1,
  bio: 1,
  storeName: 1,
  storeDescription: 1,
  role: 1,
};

const SUMMARY_PROJECTION = {
  sellerId: 1,
  sellerName: 1,
  name: 1,
  category: 1,
  software: 1,
  shortDescription: 1,
  thumbnail: 1,
  previewImages: 1,
  regularPrice: 1,
  discountPrice: 1,
  effectivePrice: 1,
  rating: 1,
  totalSales: 1,
  createdAt: 1,
};

export async function getFeaturedSellers(limit) {
  const rows = await getCollection(COLLECTIONS.PRODUCTS).aggregate([
    { $match: { status: 'approved' } },
    { $group: { _id: '$sellerId', productCount: { $sum: 1 } } },
    { $sort: { productCount: -1 } },
    { $limit: limit },
    {
      $lookup: {
        from: COLLECTIONS.USERS,
        localField: '_id',
        foreignField: '_id',
        as: 'seller',
        pipeline: [
          { $match: { role: 'seller', status: { $ne: 'blocked' } } },
          { $project: PUBLIC_USER_PROJECTION },
        ],
      },
    },
    { $unwind: '$seller' },
  ]).toArray();

  return {
    sellers: rows.map((row) => ({
      _id: row._id.toString(),
      name: row.seller.name,
      storeName: row.seller.storeName ?? row.seller.name,
      image: row.seller.image ?? null,
      productCount: row.productCount,
    })),
  };
}

export async function getPublicSeller(id, { page, limit }) {
  let sellerId;
  try {
    sellerId = new ObjectId(id);
  } catch {
    throw ApiError.notFound('Seller not found');
  }

  const users = getCollection(COLLECTIONS.USERS);
  const seller = await users.findOne(
    { _id: sellerId, role: 'seller', status: { $ne: 'blocked' } },
    { projection: PUBLIC_USER_PROJECTION }
  );
  if (!seller) throw ApiError.notFound('Seller not found');

  const products = getCollection(COLLECTIONS.PRODUCTS);
  const filter = { sellerId, status: 'approved' };
  const [docs, total, ratingRow] = await Promise.all([
    products.find(filter, { projection: SUMMARY_PROJECTION })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    products.countDocuments(filter),
    products.aggregate([
      { $match: filter },
      { $group: { _id: null, productCount: { $sum: 1 }, averageRating: { $avg: '$rating.avg' } } },
    ]).toArray(),
  ]);

  const stats = ratingRow[0] ?? { productCount: 0, averageRating: 0 };
  return {
    seller: {
      _id: seller._id.toString(),
      name: seller.name,
      storeName: seller.storeName ?? seller.name,
      storeDescription: seller.storeDescription ?? null,
      image: seller.image ?? null,
      bio: seller.bio ?? null,
      productCount: stats.productCount,
      averageRating: Math.round((stats.averageRating ?? 0) * 100) / 100,
    },
    products: docs.map((doc) => serializeProductSummary(doc)),
    pagination: buildPagination(total, page, limit),
  };
}
