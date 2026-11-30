import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { createLogger } from './config/logger.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiters } from './middleware/rateLimiter.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import healthRoutes from './routes/health.routes.js';
import { createApiV1Router } from './routes/index.js';
import { AuthorizationError } from './utils/AppError.js';

/**
 * Builds and configures the Express application instance.
 *
 * @param {ReturnType<import('./config/env.js').loadEnvConfig>} config
 * @param {{ logger?: import('pino').Logger }} [options]
 */
export function createApp(config, options = {}) {
  const log = options.logger || createLogger(config.logLevel);
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-origin' }
    })
  );

  // Strict CORS origin validation (mobile/native clients without Origin header remain allowed)
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          return callback(null, true);
        }
        if (config.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new AuthorizationError(`Origin not allowed by CORS policy: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key']
    })
  );

  app.use(requestIdMiddleware);
  app.use(createRequestLogger(log));

  // Bounded JSON / URL-encoded parsers to prevent memory exhaustion attacks
  app.use(express.json({ limit: '100kb', strict: true }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // Tiered rate limiting (available to downstream route modules via app.locals.rateLimiters)
  const rateLimiters = createRateLimiters(config.rateLimit);
  app.locals.config = config;
  app.locals.logger = log;
  app.locals.rateLimiters = rateLimiters;

  // Root info + favicon + liveness/readiness health endpoints + versioned API routes
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/favicon.png', (_req, res) => res.status(204).end());
  app.get('/', (_req, res) => {
    res.status(200).json({
      success: true,
      message: 'HouseLedger API is running',
      data: {
        service: 'houseledger-api',
        endpoints: {
          health: '/health',
          ready: '/health/ready',
          apiV1: '/api/v1'
        }
      }
    });
  });
  app.use('/health', healthRoutes);
  app.use('/api', rateLimiters.apiLimiter);
  app.use('/api/v1', createApiV1Router(rateLimiters));

  // 404 & centralized error handling
  app.use(notFoundHandler);
  app.use(createErrorHandler(config.isProduction, log));

  return app;
}
