import http from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { loadEnvConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { bootstrapInitialAdminFromEnv } from './scripts/bootstrapAdmin.js';
import { initSocketServer } from './socket/socketManager.js';

async function bootstrap() {
  const config = loadEnvConfig();
  const log = createLogger(config.logLevel);

  await connectDatabase(config.mongodbUri, log);
  await bootstrapInitialAdminFromEnv(config, log);

  const app = createApp(config, { logger: log });
  const httpServer = http.createServer(app);
  const io = initSocketServer(httpServer, config, log);

  httpServer.listen(config.port, () => {
    log.info({ port: config.port, env: config.nodeEnv }, 'HouseLedger API & Socket.IO server listening');
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, 'Graceful shutdown initiated');

    io.close(() => {
      httpServer.close(async (closeErr) => {
        if (closeErr) {
          log.error({ err: closeErr }, 'Error closing HTTP server');
        }
        try {
          await disconnectDatabase(log);
          process.exit(closeErr ? 1 : 0);
        } catch (dbErr) {
          log.error({ err: dbErr }, 'Error disconnecting MongoDB during shutdown');
          process.exit(1);
        }
      });
    });

    setTimeout(() => {
      log.fatal('Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('Fatal server startup error:', err.message);
  process.exit(1);
});
