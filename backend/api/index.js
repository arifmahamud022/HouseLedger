import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase } from '../src/config/database.js';
import { loadEnvConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { bootstrapInitialAdminFromEnv } from '../src/scripts/bootstrapAdmin.js';

let cachedConfig = null;
let cachedLogger = null;
let cachedApp = null;
let dbConnectPromise = null;
let adminBootstrapped = false;

function getAppBundle() {
  if (!cachedApp) {
    cachedConfig = loadEnvConfig();
    cachedLogger = createLogger(cachedConfig.logLevel);
    cachedApp = createApp(cachedConfig, { logger: cachedLogger });
  }
  return {
    config: cachedConfig,
    log: cachedLogger,
    app: cachedApp
  };
}

function isNonBlockingPath(rawUrl = '/') {
  const pathname = rawUrl.split('?')[0];
  return (
    pathname === '/' ||
    pathname === '/health' ||
    pathname === '/api/v1/health' ||
    pathname === '/favicon.ico' ||
    pathname === '/favicon.png'
  );
}

/**
 * Ensures a live MongoDB connection is established once per warm serverless instance,
 * deduplicating concurrent cold-start connection attempts and bootstrapping the initial Admin once.
 */
async function ensureDatabaseReady(config, log) {
  if (mongoose.connection.readyState === 1) {
    if (!adminBootstrapped) {
      await bootstrapInitialAdminFromEnv(config, log);
      adminBootstrapped = true;
    }
    return;
  }

  if (!dbConnectPromise) {
    dbConnectPromise = (async () => {
      try {
        await connectDatabase(config.mongodbUri, log);
        if (!adminBootstrapped) {
          await bootstrapInitialAdminFromEnv(config, log);
          adminBootstrapped = true;
        }
      } catch (err) {
        dbConnectPromise = null;
        throw err;
      }
    })();
  }

  await dbConnectPromise;
}

/**
 * Vercel Serverless HTTP entrypoint for HouseLedger API.
 * Preserves all Express security middleware, Zod v4 validators, Expense Payer Credit
 * calculation engine, Combined Member logic, Peer Approvals, and Auth revocation checks.
 */
export default async function handler(req, res) {
  const pathname = (req.url || '/').split('?')[0];

  if (pathname === '/favicon.ico' || pathname === '/favicon.png') {
    res.statusCode = 204;
    return res.end();
  }

  let bundle;
  try {
    bundle = getAppBundle();
  } catch (err) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    return res.end(
      JSON.stringify({
        success: false,
        error: {
          code: 'CONFIGURATION_ERROR',
          message:
            process.env.NODE_ENV === 'production'
              ? 'Backend environment configuration is incomplete. Check Vercel Environment Variables.'
              : err.message
        }
      })
    );
  }

  const { config, log, app } = bundle;

  // Keep root info and liveness health endpoints fast & non-blocking
  if (!isNonBlockingPath(req.url)) {
    try {
      await ensureDatabaseReady(config, log);
    } catch (err) {
      log.error({ err }, 'Serverless MongoDB connection failed');
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json');
      return res.end(
        JSON.stringify({
          success: false,
          error: {
            code: 'DATABASE_UNAVAILABLE',
            message:
              'Database connection unavailable. Verify MONGODB_URI and MongoDB Atlas Network Access (allow 0.0.0.0/0 for Vercel).'
          }
        })
      );
    }
  }

  return app(req, res);
}
