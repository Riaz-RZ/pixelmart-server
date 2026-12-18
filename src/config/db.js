import { MongoClient } from 'mongodb';
import { env } from './env.js';
import { COLLECTIONS } from './constants.js';
import { logger } from '../utils/logger.js';

// The connection promise is cached at module scope: warm serverless invocations
// reuse it and no request ever opens its own client (plan §11).
let connectionPromise = null;
let db = null;

const ALLOWED_COLLECTIONS = new Set(Object.values(COLLECTIONS));

/**
 * Better Auth owns two extra collections in this database — an APPROVED
 * deviation from the assignment's six-collection rule (AGENTS §2, plan §1):
 *   jwks         — signing keys for the `jwt()` plugin (verified via /jwks)
 *   verification — OAuth state only; email verification and password reset
 *                  stay DISABLED (plan §7.1 / B4).
 * They are tolerated at boot only: `getCollection()` still refuses them, so
 * application code can never read or write either one.
 */
const BETTER_AUTH_COLLECTIONS = new Set(['jwks', 'verification']);

/**
 * Every application index from DATABASE_SCHEMA.md (§3.3, §6.5, §7.3, §8.2) —
 * 21 specs across 4 collections. Better Auth's adapter owns its own indexes
 * (`{email}` unique etc.). Created idempotently at boot, AFTER the
 * collection guard (creating an index creates its collection, so the
 * guard must run first). The scale-out `text` index (§6.5) is deliberately
 * NOT created — it is a documented future option, not part of this version.
 */
const INDEX_SPECS = Object.freeze([
  // user (3)
  { collection: COLLECTIONS.USERS, key: { role: 1, status: 1 } },
  { collection: COLLECTIONS.USERS, key: { createdAt: -1 } },
  {
    collection: COLLECTIONS.USERS,
    key: { 'sellerApplication.status': 1, 'sellerApplication.submittedAt': -1 },
  },
  // products (7) — compound indexes lead with `status` (every public query filters it)
  { collection: COLLECTIONS.PRODUCTS, key: { status: 1, createdAt: -1 } },
  { collection: COLLECTIONS.PRODUCTS, key: { status: 1, effectivePrice: 1 } },
  { collection: COLLECTIONS.PRODUCTS, key: { status: 1, totalSales: -1 } },
  { collection: COLLECTIONS.PRODUCTS, key: { status: 1, 'rating.avg': -1 } },
  { collection: COLLECTIONS.PRODUCTS, key: { status: 1, category: 1 } },
  { collection: COLLECTIONS.PRODUCTS, key: { sellerId: 1, status: 1, createdAt: -1 } },
  { collection: COLLECTIONS.PRODUCTS, key: { tags: 1 } }, // multikey
  // orders (7)
  { collection: COLLECTIONS.ORDERS, key: { orderNo: 1 }, options: { unique: true } },
  { collection: COLLECTIONS.ORDERS, key: { buyerId: 1, createdAt: -1 } },
  {
    collection: COLLECTIONS.ORDERS,
    key: { 'payment.sessionId': 1 },
    options: { unique: true, sparse: true }, // webhook idempotency
  },
  { collection: COLLECTIONS.ORDERS, key: { 'payment.transactionId': 1 }, options: { sparse: true } },
  { collection: COLLECTIONS.ORDERS, key: { buyerEmail: 1 } },
  { collection: COLLECTIONS.ORDERS, key: { status: 1, createdAt: -1 } },
  { collection: COLLECTIONS.ORDERS, key: { 'items.sellerId': 1, createdAt: -1 } },
  // reviews (4)
  {
    collection: COLLECTIONS.REVIEWS,
    key: { productId: 1, buyerId: 1 },
    options: { unique: true, partialFilterExpression: { status: 'active' } },
  },
  { collection: COLLECTIONS.REVIEWS, key: { productId: 1, status: 1, createdAt: -1 } },
  { collection: COLLECTIONS.REVIEWS, key: { buyerId: 1, createdAt: -1 } },
  { collection: COLLECTIONS.REVIEWS, key: { status: 1, createdAt: -1 } },
]);

/**
 * Idempotent index creation (schema §12): each spec has its own `.catch()`
 * so a duplicate or key-pattern conflict logs a warning and NEVER crashes
 * boot. Specs run in parallel — one warm-up round trip, not twenty-one.
 */
async function ensureIndexes(database) {
  await Promise.all(
    INDEX_SPECS.map((spec) =>
      database
        .collection(spec.collection)
        .createIndex(spec.key, spec.options ?? {})
        .catch((err) => {
          logger.warn(
            `Index skipped: ${spec.collection} ${JSON.stringify(spec.key)} — ${err.message}`
          );
        })
    )
  );
  logger.info(`Indexes ensured: ${INDEX_SPECS.length} specs across user, products, orders, reviews`);
}

/**
 * Connect to MongoDB once; subsequent calls return the same promise.
 * On failure the cache is cleared so a later invocation can retry.
 */
export function connectToMongoDB() {
  if (connectionPromise) return connectionPromise;

  connectionPromise = (async () => {
    const client = new MongoClient(env.dbUri, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    db = client.db(env.dbName);

    // Collection guard (plan R1): fail loudly if anything beyond the six
    // application collections + the two Better Auth-owned ones appears.
    const existing = (await db.listCollections().toArray()).map((c) => c.name);
    const unexpected = existing.filter(
      (name) => !ALLOWED_COLLECTIONS.has(name) && !BETTER_AUTH_COLLECTIONS.has(name)
    );
    if (unexpected.length > 0) {
      throw new Error(
        `Collection guard violated in "${env.dbName}" — unexpected collection(s): ${unexpected.join(', ')}. ` +
          'Allowed: user, session, account, products, orders, reviews (+ Better Auth: jwks, verification).'
      );
    }

    logger.info(`MongoDB connected: db="${env.dbName}"`);
    logger.info(
      existing.length > 0 ? `Collections present: ${existing.join(', ')}` : 'Collections present: (none yet)'
    );
    const betterAuthPresent = existing.filter((name) => BETTER_AUTH_COLLECTIONS.has(name));
    if (betterAuthPresent.length > 0) {
      logger.info(`Better Auth collections present (approved): ${betterAuthPresent.join(', ')}`);
    }

    // Application indexes (schema §12) — after the guard (creating an index
    // creates its collection), idempotent, each with its own catch so index
    // trouble logs a warning instead of failing boot.
    await ensureIndexes(db);

    return client;
  })().catch((err) => {
    connectionPromise = null;
    db = null;
    logger.error(`MongoDB connection failed: ${err.message}`);
    throw err;
  });

  return connectionPromise;
}

/** The `Db` handle, or null before/after a failed connect (ensureDatabase → 503). */
export function getDb() {
  return db;
}

/** Accessor for the six application collections only — the Better Auth-owned
 * `jwks`/`verification` and any other name throw (guard: AGENTS §2). */
export function getCollection(name) {
  if (!ALLOWED_COLLECTIONS.has(name)) {
    throw new Error(`Unknown collection "${name}". Allowed: ${[...ALLOWED_COLLECTIONS].join(', ')}`);
  }
  if (!db) {
    throw new Error('Database not connected');
  }
  return db.collection(name);
}
