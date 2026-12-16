import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import {
  assertObjectId,
  assertPlainObject,
  optionalHttpsUrlArray,
  optionalNumber,
  optionalString,
  parseSearchTerm,
  parseSortOption,
  parseStatusFilter,
  requiredEnum,
  requiredHttpsUrl,
  requiredNumber,
  requiredString,
  requiredStringArray,
} from '../utils/validate.js';
import { CATEGORY_VALUES } from '../config/constants.js';
import { parsePagination } from '../utils/pagination.js';
import * as productService from '../services/productService.js';

// Shape validation only (AGENTS.md §5): parse → one service call → envelope.
// Business rules (ownership, moderation transitions, price invariants that
// depend on stored data) live in productService.

/** POST /api/seller/products — every required field, contract §6.14. */
function parseCreateBody(raw) {
  const body = assertPlainObject(raw);

  const input = {
    name: requiredString(body.name, 'name', { min: 3, max: 120, trim: true }),
    category: requiredEnum(body.category, 'category', CATEGORY_VALUES),
    shortDescription: requiredString(body.shortDescription, 'shortDescription', {
      min: 10,
      max: 300,
      trim: true,
    }),
    fullDescription: requiredString(body.fullDescription, 'fullDescription', {
      min: 20,
      max: 5000,
      trim: true,
    }),
    thumbnail: requiredHttpsUrl(body.thumbnail, 'thumbnail'),
    regularPrice: requiredNumber(body.regularPrice, 'regularPrice', { min: 0, max: 9999 }),
    tags: requiredStringArray(body.tags, 'tags', { minItems: 1, maxItems: 10, itemMax: 30 }),
  };

  // Optional fields: null/absent → omitted; strings must be valid when given.
  if (body.software !== undefined && body.software !== null) {
    input.software = optionalString(body.software, 'software', { min: 1, max: 60, trim: true });
  }
  const previewImages = optionalHttpsUrlArray(body.previewImages, 'previewImages');
  if (previewImages !== undefined) input.previewImages = previewImages;
  if (body.discountPrice !== undefined && body.discountPrice !== null) {
    input.discountPrice = optionalNumber(body.discountPrice, 'discountPrice', {
      min: 0,
      max: 9999,
    });
  }

  return input;
}

/**
 * PATCH /api/seller/products/:id — allowlisted subset; unknown fields are
 * ignored (never mass-assigned). null clears the optional field; an empty
 * result after allowlisting is a 400.
 */
function parseUpdateBody(raw) {
  const body = assertPlainObject(raw);
  const input = {};

  if ('name' in body) {
    input.name = requiredString(body.name, 'name', { min: 3, max: 120, trim: true });
  }
  if ('category' in body) {
    input.category = requiredEnum(body.category, 'category', CATEGORY_VALUES);
  }
  if ('shortDescription' in body) {
    input.shortDescription = requiredString(body.shortDescription, 'shortDescription', {
      min: 10,
      max: 300,
      trim: true,
    });
  }
  if ('fullDescription' in body) {
    input.fullDescription = requiredString(body.fullDescription, 'fullDescription', {
      min: 20,
      max: 5000,
      trim: true,
    });
  }
  if ('thumbnail' in body) {
    input.thumbnail = requiredHttpsUrl(body.thumbnail, 'thumbnail');
  }
  if ('regularPrice' in body) {
    input.regularPrice = requiredNumber(body.regularPrice, 'regularPrice', { min: 0, max: 9999 });
  }
  if ('discountPrice' in body) {
    input.discountPrice =
      body.discountPrice === null
        ? null
        : optionalNumber(body.discountPrice, 'discountPrice', { min: 0, max: 9999 });
  }
  if ('tags' in body) {
    input.tags = requiredStringArray(body.tags, 'tags', { minItems: 1, maxItems: 10, itemMax: 30 });
  }
  if ('software' in body) {
    input.software =
      body.software === null
        ? null
        : optionalString(body.software, 'software', { min: 1, max: 60, trim: true });
  }
  if ('previewImages' in body) {
    input.previewImages =
      body.previewImages === null
        ? []
        : optionalHttpsUrlArray(body.previewImages, 'previewImages');
  }

  if (Object.keys(input).length === 0) {
    throw ApiError.badRequest('No updatable fields found in the request body');
  }
  return input;
}

/** GET /api/seller/products — status/q/sort filters + pagination (default 10). */
export async function listMyProducts(req, res) {
  const status = parseStatusFilter(req.query.status);
  const q = parseSearchTerm(req.query.q);
  const sort = parseSortOption(req.query.sort);
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });

  const { products, pagination } = await productService.listOwnProducts(req.user.id, {
    status,
    q,
    sort,
    page,
    limit,
    skip,
  });

  return ApiResponse.success(res, 'Products fetched successfully', { products, pagination });
}

/** POST /api/seller/products — saved as `pending` (sellers never approve). */
export async function createMyProduct(req, res) {
  const input = parseCreateBody(req.body);
  const product = await productService.createProduct(req.user.id, input);
  return ApiResponse.success(res, 'Product submitted for approval', { product }, 201);
}

/** GET /api/seller/products/:id — owner projection incl. rejectionReason. */
export async function getMyProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const product = await productService.getOwnProduct(req.user.id, id);
  return ApiResponse.success(res, 'Product fetched successfully', { product });
}

/** PATCH /api/seller/products/:id — important edits reset status to pending. */
export async function updateMyProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const patch = parseUpdateBody(req.body);
  const product = await productService.updateProduct(req.user.id, id, patch);
  return ApiResponse.success(res, 'Product updated successfully', { product });
}

/** DELETE /api/seller/products/:id — archive when sold, else hard delete. */
export async function deleteMyProduct(req, res) {
  const id = assertObjectId(req.params.id);
  const result = await productService.deleteProduct(req.user.id, id);

  if (result.deleted) {
    return ApiResponse.success(res, 'Product deleted successfully', { deleted: true });
  }
  return ApiResponse.success(res, 'Product archived', { product: result.product });
}
