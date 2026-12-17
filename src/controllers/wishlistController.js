import { ApiResponse } from '../utils/ApiResponse.js';
import { assertPlainObject, assertObjectId } from '../utils/validate.js';
import * as wishlistService from '../services/wishlistService.js';

export async function getWishlist(req, res) {
  const data = await wishlistService.listWishlist(req.user);
  return ApiResponse.success(res, 'Wishlist fetched', data);
}

export async function addWishlist(req, res) {
  const body = assertPlainObject(req.body);
  const productId = assertObjectId(body.productId, 'productId');
  const data = await wishlistService.addWishlistItem(req.user, productId);
  return ApiResponse.success(res, 'Added to wishlist', data);
}

export async function removeWishlist(req, res) {
  const productId = assertObjectId(req.params.productId, 'productId');
  const data = await wishlistService.removeWishlistItem(req.user, productId);
  return ApiResponse.success(res, 'Removed from wishlist', data);
}
