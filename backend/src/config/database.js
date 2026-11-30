import mongoose from 'mongoose';
import { logger } from './logger.js';

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
};

let connectionListenersAttached = false;

/**
 * Connects to MongoDB via Mongoose with strict query sanitization and runtime-aware pool tuning
 * (supports both Vercel Serverless functions and persistent Render Docker Web Services).
 *
 * @param {string} mongodbUri
 * @param {import('pino').Logger} [log=logger]
 */
export async function connectDatabase(mongodbUri, log = logger) {
  if (!mongodbUri) {
    throw new Error('Cannot connect to MongoDB: mongodbUri is missing');
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  mongoose.set('strictQuery', true);
  mongoose.set('sanitizeFilter', true);

  if (!connectionListenersAttached) {
    connectionListenersAttached = true;
    mongoose.connection.on('error', (err) => {
      log.error({ err }, 'MongoDB connection error');
    });

    mongoose.connection.on('disconnected', () => {
      log.warn('MongoDB disconnected');
    });
  }

  const isServerless = process.env.VERCEL === '1';

  await mongoose.connect(mongodbUri, {
    maxPoolSize: isServerless ? 5 : 20,
    minPoolSize: isServerless ? 0 : 2,
    serverSelectionTimeoutMS: isServerless ? 8000 : 10000,
    socketTimeoutMS: isServerless ? 30000 : 45000
  });

  log.info({ state: getDatabaseStatus().state, runtime: isServerless ? 'vercel' : 'server' }, 'Connected to MongoDB');
  return mongoose.connection;
}

/**
 * Gracefully closes the active Mongoose connection.
 */
export async function disconnectDatabase(log = logger) {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    log.info('Disconnected from MongoDB');
  }
}

/**
 * Returns human-readable MongoDB connection readiness for health checks.
 */
export function getDatabaseStatus() {
  const readyState = mongoose.connection.readyState;
  return {
    readyState,
    state: READY_STATE_LABELS[readyState] || 'unknown',
    isConnected: readyState === 1
  };
}

/**
 * Executes a financial mutation inside an ACID MongoDB replica-set transaction.
 * Automatically aborts on failure and releases the session cleanly.
 *
 * @template T
 * @param {(session: import('mongoose').ClientSession) => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function runInTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(
      async () => {
        result = await work(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary'
      }
    );
    return result;
  } finally {
    await session.endSession();
  }
}
