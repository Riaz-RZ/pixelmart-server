import dotenv from 'dotenv';

// Load `.env` once at boot (on Vercel variables are injected directly — no-op).
dotenv.config({ quiet: true });

// Fail fast at boot: variable NAMES only are ever printed, never values.
const REQUIRED = ['DB_URI', 'CLIENT_URL'];

function requireVars(names) {
  const missing = names.filter((name) => !process.env[name] || String(process.env[name]).trim() === '');
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}. ` +
        'Copy .env.example to .env and fill in the values.'
    );
  }
}

requireVars(REQUIRED);

const port = Number(process.env.PORT || 5000);
if (!Number.isInteger(port) || port <= 1 || port > 65535) {
  throw new Error('PORT must be an integer between 2 and 65535.');
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

/** Validated, frozen environment object. Secrets stay in process.env. */
export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port,
  dbUri: process.env.DB_URI.trim(),
  dbName: (process.env.DB_NAME || 'pixelmart').trim(),
  clientUrl: stripTrailingSlash(process.env.CLIENT_URL.trim()),
  betterAuthUrl: stripTrailingSlash((process.env.BETTER_AUTH_URL || '').trim()),
});

/**
 * Lazy fail-fast accessor for feature-specific secrets (Phase 2+: STRIPE_SECRET_KEY,
 * AI_API_KEY, STORAGE_*). Called when the feature starts, not at boot.
 */
export function requireEnv(name) {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(`Missing environment variable: ${name}`);
  }
  return value.trim();
}
