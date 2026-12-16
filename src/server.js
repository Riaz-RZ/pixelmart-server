import app from './app.js';
import { env } from './config/env.js';
import { connectToMongoDB } from './config/db.js';
import { logger } from './utils/logger.js';

// Local dev entry: connect first (fail fast if Atlas is unreachable or the
// six-collection guard trips), then listen. Vercel uses the root index.js.
await connectToMongoDB();

app.listen(env.port, () => {
  logger.info(`PixelMart API listening on http://localhost:${env.port}`);
});
