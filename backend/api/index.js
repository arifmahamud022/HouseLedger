import { createApp } from '../src/app.js';
import { connectDatabase, getDatabaseStatus } from '../src/config/database.js';
import { loadEnvConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { bootstrapInitialAdminFromEnv } from '../src/scripts/bootstrapAdmin.js';

let cachedApp = null;
let cachedConfig = null;
let cachedLogger = null;
let dbInitPromise = null;
let bootstrapCompleted = false;

function ensureAppCreated() {
  if (!cachedConfig) {
    cachedConfig = loadEnvConfig();
    cachedLogger = createLogger(cachedConfig.logLevel);
    cachedApp = createApp(cachedConfig, { logger: cachedLogger });
  }
  return cachedApp;
}

async function ensureDatabaseReady() {
  if (getDatabaseStatus().isConnected && bootstrapCompleted) {
    return;
  }

  if (!dbInitPromise) {
    dbInitPromise = (async () => {
      if (!getDatabaseStatus().isConnected) {
        await connectDatabase(cachedConfig.mongodbUri, cachedLogger);
      }
      if (!bootstrapCompleted) {
        await bootstrapInitialAdminFromEnv(cachedConfig, cachedLogger);
        bootstrapCompleted = true;
      }
    })().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }

  await dbInitPromise;
}

function classifyInitError(err) {
  const msg = String(err?.message || '');
  if (msg.startsWith('Invalid environment configuration:')) {
    // Validation errors contain only env var names and rule hints (no secret values)
    return { status: 500, code: 'CONFIG_ERROR', message: msg };
  }
  if (msg.includes('INITIAL_ADMIN') || msg.includes('INITIAL_HOUSEHOLD')) {
    return { status: 500, code: 'BOOTSTRAP_CONFIG_ERROR', message: msg };
  }
  return {
    status: 503,
    code: 'DATABASE_UNAVAILABLE',
    message:
      'Unable to connect to MongoDB. Verify MONGODB_URI and Atlas Network Access (0.0.0.0/0), then check Vercel Function Logs.'
  };
}

/**
 * Vercel Serverless Function entrypoint for the HouseLedger Express REST API.
 * Catches startup/connection errors cleanly instead of crashing with opaque FUNCTION_INVOCATION_FAILED.
 */
export default async function handler(req, res) {
  let app;
  try {
    app = ensureAppCreated();
  } catch (err) {
    console.error('[HouseLedger Vercel Startup Error]', err?.message || err);
    const info = classifyInitError(err);
    return res.status(info.status).json({
      success: false,
      error: {
        code: info.code,
        message: info.message
      }
    });
  }

  const reqPath = (req.url || '/').split('?')[0];
  const isLivenessOnly = reqPath === '/' || reqPath === '/health' || reqPath === '/api/v1/health';

  if (isLivenessOnly) {
    // Attempt non-blocking DB warm-up; never crash liveness endpoints if MongoDB is unreachable
    try {
      await ensureDatabaseReady();
    } catch (err) {
      console.error('[HouseLedger Vercel DB Init Warning]', err?.name, err?.message);
    }
    return app(req, res);
  }

  try {
    await ensureDatabaseReady();
  } catch (err) {
    console.error('[HouseLedger Vercel DB/Bootstrap Error]', err?.name, err?.message);
    const info = classifyInitError(err);
    return res.status(info.status).json({
      success: false,
      error: {
        code: info.code,
        message: info.message
      }
    });
  }

  return app(req, res);
}
