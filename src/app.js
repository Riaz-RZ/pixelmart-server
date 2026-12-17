import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import apiRouter from './routes/index.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

const app = express();

app.disable('x-powered-by');
// The app runs behind Vercel's proxy: trust the first hop so req.ip /
// req.protocol are correct (needed by the rate limiters in later phases).
app.set('trust proxy', 1);

// CORS: exactly one origin (CLIENT_URL) — no wildcards. API auth is Bearer
// JWT (no cookies), so credentials are deliberately not enabled.
app.use(
  cors({
    origin: env.clientUrl,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// Stripe webhook body parser — mounted BEFORE express.json() so the signature
// (computed over the exact raw bytes) verifies correctly. The path must stay
// '/api/webhooks/stripe' (plan 7.4).
app.use('/api/webhooks/stripe', express.raw({ type: 'application/json' }));

app.use(express.json({ limit: '1mb' }));

app.use('/api', apiRouter);

// Order matters: unknown route -> JSON 404, then the central error handler.
app.use(notFound);
app.use(errorHandler);

export default app;
