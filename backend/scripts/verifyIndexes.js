import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { loadEnvConfig } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';
import {
  ApprovalRequest,
  AuditLog,
  CombinedGroup,
  Household,
  Membership,
  Notification,
  Transaction,
  User
} from '../src/models/index.js';

const MODELS = [
  User,
  Household,
  Membership,
  CombinedGroup,
  Transaction,
  ApprovalRequest,
  AuditLog,
  Notification
];

/**
 * Synchronizes and verifies all Mongoose indexes across the 8 production collections.
 * Usage: `npm run db:verify-indexes`
 */
async function verifyAndSyncIndexes() {
  const config = loadEnvConfig();
  await connectDatabase(config.mongodbUri, logger);

  const summary = [];
  try {
    for (const Model of MODELS) {
      await Model.syncIndexes();
      const indexes = await Model.collection.indexes();
      summary.push({
        collection: Model.collection.collectionName,
        indexCount: indexes.length,
        indexes: indexes.map((idx) => idx.name)
      });
    }
    logger.info({ collections: summary }, 'All MongoDB indexes synchronized and verified');
    console.log(JSON.stringify({ ok: true, collections: summary }, null, 2));
  } finally {
    await disconnectDatabase(logger);
  }
}

verifyAndSyncIndexes().catch((err) => {
  console.error('Index verification failed:', err.message);
  process.exit(1);
});
