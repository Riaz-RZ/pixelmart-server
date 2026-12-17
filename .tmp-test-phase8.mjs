// Phase 8 test matrix — verified-purchase reviews with moderation.
// Run: node --env-file=.env .tmp-test-phase8.mjs   (server must be on :5000)
import crypto from 'node:crypto';
import { MongoClient, ObjectId } from 'mongodb';

const BASE = 'http://localhost:5000/api';
const SECRET = process.env.BETTER_AUTH_SECRET;
const client = new MongoClient(process.env.DB_URI);
const db = client.db(process.env.DB_NAME);

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; failures.push(name); console.log(`FAIL  ${name} ${detail}`); }
}

function sign(sub, email, role) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ sub, email, role, exp: Math.floor(Date.now() / 1000) + 3600 });
  const sig = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

async function req(method, path, { token, body } = {}) {
  const h = {};
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON */ }
  return { status: res.status, json, headers: res.headers };
}

function envelope(r) {
  return r.json && typeof r.json === 'object' && 'success' in r.json;
}

function hasNoPrivateFields(review) {
  return review && !('buyerId' in review) && !('orderId' in review);
}

// ---------- fixtures ----------
const now = new Date();
const users = {};
const mkUser = (key, role, over = {}) => {
  const id = new ObjectId();
  users[key] = { _id: id, name: `Phase8 ${key}`, email: `phase8-${key}@pixelmart.test`, role, status: 'active', createdAt: now, updatedAt: now, ...over };
  return users[key];
};

const admin = mkUser('admin', 'admin');
const seller = mkUser('seller', 'seller');
const buyer1 = mkUser('buyer1', 'buyer'); // paid order: pA
const buyer2 = mkUser('buyer2', 'buyer'); // paid order: pB
const buyer3 = mkUser('buyer3', 'buyer'); // NO orders
const buyer4 = mkUser('buyer4', 'buyer'); // owns pOwn + paid order: pOwn
const buyer5 = mkUser('buyer5', 'buyer'); // paid order: pA
const buyer6 = mkUser('buyer6', 'buyer'); // paid order: pA

const tok = (key) => sign(users[key]._id.toString(), users[key].email, users[key].role);
const T = {};
for (const key of Object.keys(users)) T[key] = tok(key);

const products = {};
const mkProduct = (key, sellerRef, over = {}) => {
  const id = new ObjectId();
  products[key] = {
    _id: id,
    sellerId: sellerRef._id,
    sellerName: sellerRef.name,
    name: `Phase8 ${key}`,
    category: 'ui-kits',
    thumbnail: 'https://i.ibb.co/test/thumb.png',
    previewImages: [],
    tags: ['phase8'],
    shortDescription: 'phase8 test',
    fullDescription: 'phase8 test long enough',
    regularPrice: 20,
    discountPrice: null,
    effectivePrice: 20,
    status: 'approved',
    totalSales: 0,
    rating: { avg: 0, count: 0 },
    versions: [],
    createdAt: now,
    updatedAt: now,
    ...over,
  };
  return products[key];
};

const pA = mkProduct('pA', seller);
const pB = mkProduct('pB', seller);
const pPending = mkProduct('pPending', seller, { status: 'pending' });
const pOwn = mkProduct('pOwn', buyer4); // "owned" by a buyer-role user (probe)

const createdOrderIds = [];
async function mkPaidOrder(user, product) {
  const id = new ObjectId();
  createdOrderIds.push(id);
  await db.collection('orders').insertOne({
    _id: id,
    orderNo: `PM-T${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
    buyerId: user._id,
    buyerName: user.name,
    buyerEmail: user.email,
    items: [{ productId: product._id, title: product.name, quantity: 1, unitPrice: 20, unitPricePaid: 20, commissionRate: 0.1, commissionAmount: 2, netAmount: 18, sellerId: product.sellerId, sellerName: product.sellerName }],
    subtotal: 20,
    discountTotal: 0,
    total: 20,
    currency: 'usd',
    status: 'paid',
    payment: { gateway: 'stripe', amount: 20, currency: 'usd', status: 'paid', validatedAt: now, failureReason: '' },
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

async function getRating(productId) {
  const doc = await db.collection('products').findOne({ _id: productId });
  return doc?.rating;
}

async function main() {
  await client.connect();

  // users
  await db.collection('user').insertMany(Object.values(users));
  // products
  await db.collection('products').insertMany(Object.values(products));
  // paid orders (buyer3 has none — eligibility probe)
  await mkPaidOrder(buyer1, pA);
  await mkPaidOrder(buyer2, pB);
  await mkPaidOrder(buyer4, pOwn);
  await mkPaidOrder(buyer5, pA);
  await mkPaidOrder(buyer6, pA);

  try {
    // ---------- 1. validation ----------
    console.log('\n== POST /reviews validation ==');
    let r = await req('POST', '/reviews', { token: T.buyer1, body: {} });
    check('empty body -> 400', r.status === 400 && envelope(r) && r.json.code === 'VALIDATION_ERROR', JSON.stringify(r.json));
    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: 'xyz', rating: 5, comment: 'nice' } });
    check('bad productId -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));
    for (const rating of [0, 6, 4.5, '5', undefined]) {
      r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: pA._id.toString(), rating, comment: 'nice one' } });
      if (r.status !== 400) check(`rating ${JSON.stringify(rating)} -> 400`, false, JSON.stringify({ s: r.status, j: r.json }));
    }
    check('rating 0/6/4.5/string/missing -> 400 (5 probes)', true);
    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: pA._id.toString(), rating: 5, comment: 'x' } });
    check('comment 1 char -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));
    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: pA._id.toString(), rating: 5, comment: 'y'.repeat(1001) } });
    check('comment 1001 chars -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));
    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: pA._id.toString(), rating: 5, comment: 42 } });
    check('comment non-string -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));

    // ---------- 2. role gates ----------
    console.log('\n== role gates ==');
    r = await req('POST', '/reviews', { token: T.seller, body: { productId: pA._id.toString(), rating: 5, comment: 'self praise' } });
    check('seller POST -> 403', r.status === 403 && envelope(r) && r.json.code === 'FORBIDDEN', JSON.stringify(r.json));
    r = await req('POST', '/reviews', { body: { productId: pA._id.toString(), rating: 5, comment: 'anon' } });
    check('no token POST -> 401', r.status === 401 && envelope(r) && r.json.code === 'UNAUTHENTICATED', JSON.stringify(r.json));
    r = await req('GET', '/reviews/me', { token: T.seller });
    check('seller /reviews/me -> 403', r.status === 403 && envelope(r), JSON.stringify(r.json));
    r = await req('GET', '/reviews/me');
    check('no token /reviews/me -> 401', r.status === 401 && envelope(r), JSON.stringify(r.json));

    // ---------- 3. eligibility ----------
    console.log('\n== eligibility ==');
    r = await req('POST', '/reviews', { token: T.buyer3, body: { productId: pA._id.toString(), rating: 5, comment: 'never bought this' } });
    check('no purchase -> 403', r.status === 403 && envelope(r) && r.json.code === 'FORBIDDEN', JSON.stringify(r.json));
    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: pB._id.toString(), rating: 5, comment: 'not my purchase' } });
    check('purchase of other product -> 403', r.status === 403 && envelope(r), JSON.stringify(r.json));
    r = await req('POST', '/reviews', { token: T.buyer4, body: { productId: pOwn._id.toString(), rating: 5, comment: 'my own product' } });
    check('own product -> 403', r.status === 403 && envelope(r) && /own product/.test(r.json.message), JSON.stringify(r.json));
    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: pPending._id.toString(), rating: 5, comment: 'unapproved one' } });
    check('unapproved product -> 404', r.status === 404 && envelope(r) && r.json.code === 'NOT_FOUND', JSON.stringify(r.json));
    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: 'a'.repeat(24), rating: 5, comment: 'ghost product' } });
    check('missing product -> 404', r.status === 404 && envelope(r), JSON.stringify(r.json));

    // ---------- 4. creates + rating recompute ----------
    console.log('\n== create review + rating recompute ==');
    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: pA._id.toString(), rating: 5, comment: '  Clean components, exactly as described.  ' } });
    check('create -> 201 {review, productRating}', r.status === 201 && envelope(r) && !!r.json.data?.review && !!r.json.data?.productRating, JSON.stringify(r.json));
    let rev1 = r.json.data?.review;
    check('author projection: orderId + buyerId present', rev1?.orderId && rev1?.buyerId, JSON.stringify(rev1));
    check('comment trimmed', rev1?.comment === 'Clean components, exactly as described.', rev1?.comment);
    check('denormalized fields', rev1?.productTitle === 'Phase8 pA' && rev1?.buyerName === 'Phase8 buyer1' && rev1?.buyerImage === null, JSON.stringify({ t: rev1?.productTitle, n: rev1?.buyerName }));
    check('status active', rev1?.status === 'active', rev1?.status);
    check('productRating {5,1}', r.json.data?.productRating?.avg === 5 && r.json.data?.productRating?.count === 1, JSON.stringify(r.json.data?.productRating));
    let rA = await getRating(pA._id);
    check('DB product rating {5,1}', rA?.avg === 5 && rA?.count === 1, JSON.stringify(rA));

    r = await req('POST', '/reviews', { token: T.buyer5, body: { productId: pA._id.toString(), rating: 3, comment: 'Decent but the fonts were missing.' } });
    check('second review -> 201', r.status === 201, JSON.stringify(r.json));
    rA = await getRating(pA._id);
    check('rating avg (5+3)/2 = 4, count 2', rA?.avg === 4 && rA?.count === 2, JSON.stringify(rA));

    r = await req('POST', '/reviews', { token: T.buyer6, body: { productId: pA._id.toString(), rating: 4, comment: 'Good value for the price.' } });
    check('third review -> 201', r.status === 201, JSON.stringify(r.json));
    rA = await getRating(pA._id);
    check('rating avg (5+3+4)/3 = 4, count 3', rA?.avg === 4 && rA?.count === 3, JSON.stringify(rA));

    r = await req('POST', '/reviews', { token: T.buyer2, body: { productId: pB._id.toString(), rating: 4, comment: 'Nice kit, quick delivery.' } });
    check('pB review -> 201', r.status === 201, JSON.stringify(r.json));

    r = await req('POST', '/reviews', { token: T.buyer1, body: { productId: pA._id.toString(), rating: 5, comment: 'trying to review twice' } });
    check('duplicate review -> 409', r.status === 409 && envelope(r) && r.json.code === 'CONFLICT', JSON.stringify(r.json));

    // index backstop: a second ACTIVE row for (pA, buyer1) must hit E11000
    let raceErr = null;
    try {
      await db.collection('reviews').insertOne({
        productId: pA._id, productTitle: 'Phase8 pA', buyerId: buyer1._id, buyerName: 'x', buyerImage: null,
        orderId: new ObjectId(), rating: 1, comment: 'race', status: 'active', createdAt: new Date(), updatedAt: new Date(),
      });
    } catch (err) { raceErr = err; }
    check('partial unique index backstop (E11000)', raceErr?.code === 11000, String(raceErr?.code));

    // ---------- 5. product reviews list ----------
    console.log('\n== GET /products/:id/reviews ==');
    r = await req('GET', `/products/${pA._id}/reviews`);
    check('public list -> 200, 3 active, public projection', r.status === 200 && envelope(r) && r.json.data?.reviews?.length === 3 && r.json.data.reviews.every(hasNoPrivateFields), JSON.stringify({ s: r.status, n: r.json.data?.reviews?.length }));
    check('newest first (r3, r2, r1)', r.json.data?.reviews?.[0]?.rating === 4 && r.json.data.reviews[1].rating === 3 && r.json.data.reviews[2].rating === 5, JSON.stringify(r.json.data?.reviews?.map((x) => x.rating)));
    check('pagination total 3', r.json.data?.pagination?.total === 3 && r.json.data?.pagination?.totalPages === 1, JSON.stringify(r.json.data?.pagination));
    r = await req('GET', `/products/${pA._id}/reviews?sort=oldest`);
    check('sort=oldest (5,3,4)', r.json.data?.reviews?.map((x) => x.rating).join(',') === '5,3,4', JSON.stringify(r.json.data?.reviews?.map((x) => x.rating)));
    r = await req('GET', `/products/${pA._id}/reviews?sort=rating_desc`);
    check('sort=rating_desc (5,4,3)', r.json.data?.reviews?.map((x) => x.rating).join(',') === '5,4,3', JSON.stringify(r.json.data?.reviews?.map((x) => x.rating)));
    r = await req('GET', `/products/${pA._id}/reviews?sort=bogus`);
    check('bad sort -> 400', r.status === 400 && envelope(r) && r.json.code === 'VALIDATION_ERROR', JSON.stringify(r.json));
    r = await req('GET', `/products/${pA._id}/reviews?limit=2&page=2`);
    check('pagination page 2 -> 1 row', r.status === 200 && r.json.data?.reviews?.length === 1 && r.json.data?.pagination?.totalPages === 2, JSON.stringify(r.json.data?.pagination));
    r = await req('GET', `/products/${pPending._id}/reviews`);
    check('unapproved product -> 404', r.status === 404 && envelope(r), JSON.stringify(r.json));
    r = await req('GET', '/products/zzz/reviews');
    check('bad id -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));

    // ---------- 6. featured ----------
    console.log('\n== GET /reviews/featured ==');
    r = await req('GET', '/reviews/featured');
    check('featured -> 200, active only, public projection', r.status === 200 && envelope(r) && Array.isArray(r.json.data?.reviews) && r.json.data.reviews.every((x) => x.status === 'active' && hasNoPrivateFields(x)), JSON.stringify({ s: r.status, n: r.json.data?.reviews?.length }));
    check('featured newest first', r.json.data?.reviews?.[0]?.rating === 4, JSON.stringify(r.json.data?.reviews?.map((x) => x.rating)));
    r = await req('GET', '/reviews/featured?limit=2');
    check('limit=2 accepted (clamped to min 4)', r.status === 200 && envelope(r), JSON.stringify(r.json));
    r = await req('GET', '/reviews/featured?limit=abc');
    check('limit=abc -> default', r.status === 200 && envelope(r), JSON.stringify(r.json));

    // ---------- 7. /reviews/me ----------
    console.log('\n== GET /reviews/me ==');
    r = await req('GET', '/reviews/me', { token: T.buyer1 });
    check('own reviews only, author projection', r.status === 200 && envelope(r) && r.json.data?.reviews?.length === 1 && r.json.data.reviews[0]._id === rev1._id && r.json.data.reviews[0].orderId && r.json.data.reviews[0].buyerId, JSON.stringify({ s: r.status, n: r.json.data?.reviews?.length }));
    r = await req('GET', '/reviews/me', { token: T.buyer3 });
    check('no reviews -> empty + pagination', r.status === 200 && r.json.data?.reviews?.length === 0 && r.json.data?.pagination?.total === 0, JSON.stringify(r.json.data));

    // ---------- 8. seller reviews ----------
    console.log('\n== GET /seller/reviews ==');
    r = await req('GET', '/seller/reviews', { token: T.seller });
    check('own products only (pA 3 + pB 1)', r.status === 200 && envelope(r) && r.json.data?.reviews?.length === 4, JSON.stringify({ s: r.status, n: r.json.data?.reviews?.length }));
    check('seller projection: buyerId yes, orderId no', r.json.data.reviews.every((x) => x.buyerId && !('orderId' in x)), JSON.stringify(r.json.data.reviews[0]));
    r = await req('GET', `/seller/reviews?productId=${pA._id}`, { token: T.seller });
    check('productId filter -> 3', r.status === 200 && r.json.data?.reviews?.length === 3, JSON.stringify(r.json.data?.reviews?.length));
    r = await req('GET', `/seller/reviews?productId=${pOwn._id}`, { token: T.seller });
    check('not-owned product -> 404', r.status === 404 && envelope(r), JSON.stringify(r.json));
    r = await req('GET', '/seller/reviews?rating=5', { token: T.seller });
    check('rating=5 filter -> 1', r.status === 200 && r.json.data?.reviews?.length === 1 && r.json.data.reviews[0].rating === 5, JSON.stringify(r.json.data?.reviews?.length));
    r = await req('GET', '/seller/reviews?rating=9', { token: T.seller });
    check('rating=9 -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));
    r = await req('GET', '/seller/reviews', { token: T.buyer1 });
    check('buyer on seller route -> 403', r.status === 403 && envelope(r), JSON.stringify(r.json));

    // ---------- 9. admin list ----------
    console.log('\n== GET /admin/reviews ==');
    r = await req('GET', '/admin/reviews', { token: T.buyer1 });
    check('buyer on admin route -> 403', r.status === 403 && envelope(r), JSON.stringify(r.json));
    r = await req('GET', '/admin/reviews', { token: T.admin });
    check('admin list -> all 4, admin projection', r.status === 200 && envelope(r) && r.json.data?.reviews?.length === 4 && r.json.data.reviews.every((x) => 'removalReason' in x && x.buyerId && x.orderId), JSON.stringify({ s: r.status, n: r.json.data?.reviews?.length }));
    r = await req('GET', `/admin/reviews?productId=${pA._id}`, { token: T.admin });
    check('productId filter -> 3', r.status === 200 && r.json.data?.reviews?.length === 3, JSON.stringify(r.json.data?.reviews?.length));
    r = await req('GET', '/admin/reviews?rating=3', { token: T.admin });
    check('rating filter -> 1', r.status === 200 && r.json.data?.reviews?.length === 1 && r.json.data.reviews[0].rating === 3, JSON.stringify(r.json.data?.reviews?.length));
    r = await req('GET', '/admin/reviews?status=removed', { token: T.admin });
    check('status=removed -> 0 before moderation', r.status === 200 && r.json.data?.reviews?.length === 0, JSON.stringify(r.json.data?.reviews?.length));
    r = await req('GET', '/admin/reviews?status=bogus', { token: T.admin });
    check('bad status -> 400', r.status === 400 && envelope(r) && r.json.code === 'VALIDATION_ERROR', JSON.stringify(r.json));

    // ---------- 10. PATCH own review ----------
    console.log('\n== PATCH /reviews/:id ==');
    r = await req('PATCH', `/reviews/${rev1._id}`, { token: T.buyer2, body: { rating: 1 } });
    check("other's review -> 403", r.status === 403 && envelope(r) && r.json.code === 'FORBIDDEN', JSON.stringify(r.json));
    r = await req('PATCH', '/reviews/deadbeefdeadbeefdeadbeef', { token: T.buyer1, body: { rating: 1 } });
    check('missing -> 404', r.status === 404 && envelope(r), JSON.stringify(r.json));
    r = await req('PATCH', `/reviews/${rev1._id}`, { token: T.buyer1, body: {} });
    check('empty patch -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));
    r = await req('PATCH', `/reviews/${rev1._id}`, { token: T.buyer1, body: { rating: 0 } });
    check('rating 0 -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));
    r = await req('PATCH', `/reviews/${rev1._id}`, { token: T.buyer1, body: { comment: 'x' } });
    check('comment 1 char -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));
    r = await req('PATCH', `/reviews/${rev1._id}`, { token: T.buyer1, body: { comment: 'Updated: still excellent, thank you!' } });
    check('comment update -> 200 {review} only', r.status === 200 && envelope(r) && r.json.data?.review?.comment?.startsWith('Updated:') && !('productRating' in (r.json.data ?? {})), JSON.stringify(r.json.data));
    rA = await getRating(pA._id);
    check('rating unchanged after comment edit {4,3}', rA?.avg === 4 && rA?.count === 3, JSON.stringify(rA));
    r = await req('PATCH', `/reviews/${rev1._id}`, { token: T.buyer1, body: { rating: 2 } });
    check('rating update -> 200', r.status === 200, JSON.stringify(r.json));
    rA = await getRating(pA._id);
    check('rating avg (2+3+4)/3 = 3, count 3', rA?.avg === 3 && rA?.count === 3, JSON.stringify(rA));

    // ---------- 11. DELETE own review ----------
    console.log('\n== DELETE /reviews/:id ==');
    r = await req('DELETE', `/reviews/${rev1._id}`, { token: T.buyer2 });
    check("other's review -> 403", r.status === 403 && envelope(r), JSON.stringify(r.json));
    r = await req('DELETE', '/reviews/deadbeefdeadbeefdeadbeef', { token: T.buyer1 });
    check('missing -> 404', r.status === 404 && envelope(r), JSON.stringify(r.json));
    // find r3 (buyer6) to delete
    const r3doc = await db.collection('reviews').findOne({ productId: pA._id, buyerId: buyer6._id, status: 'active' });
    r = await req('DELETE', `/reviews/${r3doc._id}`, { token: T.buyer6 });
    check('own delete -> 200 {deleted:true}', r.status === 200 && envelope(r) && r.json.data?.deleted === true, JSON.stringify(r.json));
    rA = await getRating(pA._id);
    check('rating after delete (2+3)/2 = 2.5, count 2', rA?.avg === 2.5 && rA?.count === 2, JSON.stringify(rA));
    r = await req('POST', '/reviews', { token: T.buyer6, body: { productId: pA._id.toString(), rating: 4, comment: 'Re-reviewing after deleting by mistake.' } });
    check('re-review after own delete -> 201', r.status === 201, JSON.stringify(r.json));
    rA = await getRating(pA._id);
    check('rating restored (2+3+4)/3 = 3, count 3', rA?.avg === 3 && rA?.count === 3, JSON.stringify(rA));

    // ---------- 12. admin moderation ----------
    console.log('\n== admin remove / restore ==');
    const r2doc = await db.collection('reviews').findOne({ productId: pA._id, buyerId: buyer5._id, status: 'active' });
    r = await req('DELETE', `/admin/reviews/${r2doc._id}`, { token: T.buyer1, body: { reason: 'spam content here' } });
    check('buyer on admin remove -> 403', r.status === 403 && envelope(r), JSON.stringify(r.json));
    r = await req('DELETE', `/admin/reviews/${r2doc._id}`, { token: T.admin });
    check('missing reason -> 400', r.status === 400 && envelope(r) && r.json.code === 'VALIDATION_ERROR', JSON.stringify(r.json));
    r = await req('DELETE', `/admin/reviews/${r2doc._id}`, { token: T.admin, body: { reason: 'bad' } });
    check('reason 3 chars -> 400', r.status === 400 && envelope(r), JSON.stringify(r.json));
    r = await req('DELETE', '/admin/reviews/deadbeefdeadbeefdeadbeef', { token: T.admin, body: { reason: 'valid reason text' } });
    check('missing review -> 404', r.status === 404 && envelope(r), JSON.stringify(r.json));
    r = await req('DELETE', `/admin/reviews/${r2doc._id}`, { token: T.admin, body: { reason: 'Spam / promotional content.' } });
    check('admin remove -> 200 {review}', r.status === 200 && envelope(r) && r.json.data?.review?.status === 'removed', JSON.stringify(r.json));
    const removedRev = r.json.data?.review;
    check('removal fields set', removedRev?.removalReason === 'Spam / promotional content.' && !!removedRev?.removedAt && removedRev?.removedBy === admin._id.toString(), JSON.stringify(removedRev));
    rA = await getRating(pA._id);
    check('rating drops removed review (2+4)/2 = 3, count 2', rA?.avg === 3 && rA?.count === 2, JSON.stringify(rA));
    r = await req('GET', `/products/${pA._id}/reviews`);
    check('removed review hidden from public list', r.status === 200 && r.json.data?.reviews?.length === 2, JSON.stringify(r.json.data?.reviews?.length));
    r = await req('GET', '/reviews/featured');
    check('removed review hidden from featured', r.json.data?.reviews?.every((x) => x._id !== r2doc._id.toString()), JSON.stringify(r.json.data?.reviews?.map((x) => x._id)));
    r = await req('GET', '/admin/reviews?status=removed', { token: T.admin });
    check('admin status=removed -> 1', r.status === 200 && r.json.data?.reviews?.length === 1, JSON.stringify(r.json.data?.reviews?.length));
    r = await req('PATCH', `/admin/reviews/${r2doc._id}/restore`, { token: T.buyer1 });
    check('buyer on restore -> 403', r.status === 403 && envelope(r), JSON.stringify(r.json));
    r = await req('PATCH', '/admin/reviews/deadbeefdeadbeefdeadbeef/restore', { token: T.admin });
    check('restore missing -> 404', r.status === 404 && envelope(r), JSON.stringify(r.json));
    r = await req('PATCH', `/admin/reviews/${r2doc._id}/restore`, { token: T.admin });
    check('restore -> 200 active + fields cleared', r.status === 200 && r.json.data?.review?.status === 'active' && r.json.data.review.removalReason === null && r.json.data.review.removedAt === null, JSON.stringify(r.json.data?.review));
    rA = await getRating(pA._id);
    check('rating restored (2+3+4)/3 = 3, count 3', rA?.avg === 3 && rA?.count === 3, JSON.stringify(rA));

    // restore conflict: remove r2, buyer5 re-reviews, restoring the old row must 409
    r = await req('DELETE', `/admin/reviews/${r2doc._id}`, { token: T.admin, body: { reason: 'Removing to test the race backstop.' } });
    check('second remove -> 200', r.status === 200, JSON.stringify(r.json));
    r = await req('POST', '/reviews', { token: T.buyer5, body: { productId: pA._id.toString(), rating: 1, comment: 'Changed my mind completely!' } });
    check('re-review while removed -> 201', r.status === 201, JSON.stringify(r.json));
    r = await req('PATCH', `/admin/reviews/${r2doc._id}/restore`, { token: T.admin });
    check('restore with newer active review -> 409', r.status === 409 && envelope(r) && r.json.code === 'CONFLICT', JSON.stringify(r.json));

    // ---------- 13. productTitle backfill on rename (LAST: pB -> pending) ----------
    console.log('\n== productTitle denormalization ==');
    r = await req('PATCH', `/seller/products/${pB._id}`, { token: T.seller, body: { name: 'Phase8 pB Renamed' } });
    check('rename product -> 200', r.status === 200 && envelope(r), JSON.stringify(r.json));
    const renamedReview = await db.collection('reviews').findOne({ productId: pB._id });
    check('review productTitle follows rename', renamedReview?.productTitle === 'Phase8 pB Renamed', renamedReview?.productTitle);

    // ---------- 14. index checks (IXSCAN) ----------
    console.log('\n== explain: IXSCAN ==');
    const ix = async (coll, filter, sort) => {
      const exp = await db.collection(coll).find(filter).sort(sort).limit(10).explain('executionStats');
      const stages = JSON.stringify(exp.executionStats?.executionStages ?? {});
      return stages.includes('IXSCAN');
    };
    check('product reviews query -> IXSCAN', await ix('reviews', { productId: pA._id, status: 'active' }, { createdAt: -1 }));
    check('featured query -> IXSCAN', await ix('reviews', { status: 'active' }, { createdAt: -1 }));
    check('/reviews/me query -> IXSCAN', await ix('reviews', { buyerId: buyer1._id }, { createdAt: -1 }));

    // ---------- 15. six collections ----------
    console.log('\n== six-collection rule ==');
    const cols = (await db.listCollections().toArray()).map((c) => c.name).sort();
    const allowed = ['account', 'orders', 'products', 'reviews', 'session', 'user'];
    const seventh = cols.filter((c) => !allowed.includes(c));
    check('no seventh collection', seventh.length === 0, JSON.stringify(seventh));
    check('reviews collection present', cols.includes('reviews'), JSON.stringify(cols));
  } finally {
    await db.collection('reviews').deleteMany({ productTitle: /^Phase8/ });
    await db.collection('orders').deleteMany({ _id: { $in: createdOrderIds } });
    await db.collection('products').deleteMany({ name: /^Phase8/ });
    await db.collection('user').deleteMany({ email: /^phase8-/ });
    await client.close();
  }

  console.log(`\n==== ${pass} passed, ${fail} failed ====`);
  if (fail > 0) { console.log('Failures:'); failures.forEach((f) => console.log(` - ${f}`)); process.exit(1); }
}

main().catch((err) => { console.error(err); process.exit(1); });
