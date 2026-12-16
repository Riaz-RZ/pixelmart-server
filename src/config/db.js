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
 * Connect to MongoDB once; subsequent calls return the same promise.
 * On failure the cache is cleared so a later invocation can retry.
 */
export function connectToMongoDB() {
  if (connectionPromise) return connectionPromise;

  connectionPromise = (async () => {
    const client = new MongoClient(env.dbUri, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    db = client.db(env.dbName);

    // Six-collection guard (plan R1): fail loudly if a seventh collection
    // appears (e.g. Better Auth `verification` — must stay disabled).
    const existing = (await db.listCollections().toArray()).map((c) => c.name);
    const unexpected = existing.filter((name) => !ALLOWED_COLLECTIONS.has(name));
    if (unexpected.length > 0) {
      throw new Error(
        `Six-collection rule violated in "${env.dbName}" — unexpected collection(s): ${unexpected.join(', ')}. ` +
          'Allowed: user, session, account, products, orders, reviews.'
      );
    }

    logger.info(`MongoDB connected: db="${env.dbName}"`);
    logger.info(
      existing.length > 0 ? `Collections present: ${existing.join(', ')}` : 'Collections present: (none yet)'
    );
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

/** Accessor for the six mandated collections only — typos and a 7th name throw. */
export function getCollection(name) {
  if (!ALLOWED_COLLECTIONS.has(name)) {
    throw new Error(`Unknown collection "${name}". Allowed: ${[...ALLOWED_COLLECTIONS].join(', ')}`);
  }
  if (!db) {
    throw new Error('Database not connected');
  }
  return db.collection(name);
}
