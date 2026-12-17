import { ObjectId } from 'mongodb';
import { getCollection } from '../config/db.js';
import { COLLECTIONS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';

const toId = (value) => {
  if (typeof value !== 'string' || !/^[0-9a-f]{24}$/i.test(value)) {
    throw ApiError.badRequest('Invalid productId');
  }
  return new ObjectId(value);
};

export async function listWishlist(user) {
  const userDoc = await getCollection(COLLECTIONS.USERS).findOne(
    { _id: new ObjectId(user.id) },
    { projection: { wishlist: 1 } }
  );
  if (!userDoc) throw ApiError.unauthenticated('The user no longer exists');

  const ids = (userDoc.wishlist ?? []).map((id) => id);
  if (ids.length === 0) return { products: [] };

  const docs = await getCollection(COLLECTIONS.PRODUCTS)
    .find(
      { _id: { $in: ids }, status: 'approved' },
      { projection: { name: 1, thumbnail: 1, category: 1, effectivePrice: 1, rating: 1, totalSales: 1 } }
    )
    .toArray();
  const found = new Map(docs.map((doc) => [doc._id.toString(), doc]));
  const products = ids
    .map((id) => found.get(id.toString()))
    .filter(Boolean)
    .map((doc) => ({
      _id: doc._id.toString(),
      name: doc.name,
      thumbnail: doc.thumbnail,
      category: doc.category,
      effectivePrice: doc.effectivePrice,
      rating: doc.rating,
      totalSales: doc.totalSales ?? 0,
    }));
  return { products };
}

export async function addWishlistItem(user, productId) {
  const productObjectId = toId(productId);
  const product = await getCollection(COLLECTIONS.PRODUCTS).findOne(
    { _id: productObjectId, status: 'approved' },
    { projection: { _id: 1 } }
  );
  if (!product) throw ApiError.notFound('Product not found');

  const result = await getCollection(COLLECTIONS.USERS).findOneAndUpdate(
    { _id: new ObjectId(user.id) },
    { $addToSet: { wishlist: productObjectId }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after', projection: { wishlist: 1 } }
  );
  if (!result) throw ApiError.unauthenticated('The user no longer exists');
  return { productIds: (result.wishlist ?? []).map((id) => id.toString()) };
}

export async function removeWishlistItem(user, productId) {
  const result = await getCollection(COLLECTIONS.USERS).findOneAndUpdate(
    { _id: new ObjectId(user.id) },
    { $pull: { wishlist: toId(productId) }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after', projection: { wishlist: 1 } }
  );
  if (!result) throw ApiError.unauthenticated('The user no longer exists');
  return { productIds: (result.wishlist ?? []).map((id) => id.toString()) };
}
