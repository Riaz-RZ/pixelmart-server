// Vercel entry point: export the Express app. NEVER call listen() here.
import app from './src/app.js';
import { connectToMongoDB } from './src/config/db.js';

// Serverless: start the connection at module scope so warm invocations reuse
// the cached promise (never open a client per request). If it fails, requests
// get 503 from ensureDatabase — this catch only prevents an unhandled rejection.
connectToMongoDB().catch(() => {});

export default app;
