import { createApp } from '../src/app.js';
import { connectDatabase, getDatabaseStatus } from '../src/config/database.js';
import { loadEnvConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { bootstrapInitialAdminFromEnv } from '../src/scripts/bootstrapAdmin.js';

let cachedApp = null;
let cachedConfig = null;
let cachedLogger = null;
let initPromise = null;

async function ensureInitialized() {
  if (!cachedConfig) {
    cachedConfig = loadEnvConfig();
    cachedLogger = createLogger(cachedConfig.logLevel);
    cachedApp = createApp(cachedConfig, { logger: cachedLogger });
  }

  if (getDatabaseStatus().isConnected) {
    return cachedApp;
  }

  if (!initPromise) {
    initPromise = (async () => {
      await connectDatabase(cachedConfig.mongodbUri, cachedLogger);
      await bootstrapInitialAdminFromEnv(cachedConfig, cachedLogger);
      return cachedApp;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }

  return initPromise;
}

/**
 * Vercel Serverless Function entrypoint for the HouseLedger Express REST API.
 * Note: Persistent Socket.IO WebSockets require a long-running Node host (e.g. Render/Railway);
 * on Vercel all REST API endpoints run cleanly with cached MongoDB connections.
 */
export default async function handler(req, res) {
  const app = await ensureInitialized();
  return app(req, res);
}
