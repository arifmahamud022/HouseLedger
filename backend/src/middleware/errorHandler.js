import { AppError, NotFoundError } from '../utils/AppError.js';
import { logger } from '../config/logger.js';

/**
 * Catches unmatched API routes and forwards a consistent 404 NotFoundError.
 */
export function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
}

/**
 * Normalizes known infrastructure / library errors (Mongoose, MongoDB, JWT, Express JSON)
 * into clean operational AppError shapes without leaking internal details.
 */
function normalizeError(err) {
  if (err instanceof AppError) {
    return err;
  }

  // Malformed JSON payload from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return new AppError('Malformed JSON in request body', 400, 'INVALID_JSON');
  }

  // Express payload too large
  if (err?.type === 'entity.too.large') {
    return new AppError('Request payload exceeds allowed size limit', 413, 'PAYLOAD_TOO_LARGE');
  }

  // Mongoose schema validation error
  if (err?.name === 'ValidationError' && err.errors) {
    const details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message
    }));
    return new AppError('Database validation failed', 400, 'VALIDATION_ERROR', details);
  }

  // Mongoose invalid ObjectId cast error
  if (err?.name === 'CastError') {
    return new AppError(`Invalid identifier format for field '${err.path}'`, 400, 'INVALID_ID');
  }

  // MongoDB duplicate unique key error
  if (err?.code === 11000) {
    const duplicateFields = err.keyValue ? Object.keys(err.keyValue).join(', ') : 'unique field';
    return new AppError(`Duplicate value violates uniqueness constraint on ${duplicateFields}`, 409, 'DUPLICATE_KEY');
  }

  // MongoDB / Mongoose connectivity and availability failures
  const dbUnavailableErrorNames = new Set([
    'MongoNetworkError',
    'MongoServerSelectionError',
    'MongooseServerSelectionError',
    'MongoTopologyClosedError',
    'MongoNotPrimaryError',
    'MongoNetworkTimeoutError'
  ]);
  if (
    dbUnavailableErrorNames.has(err?.name) ||
    (err?.name === 'MongooseError' && /buffering timed out|connection/i.test(String(err?.message || '')))
  ) {
    return new AppError(
      'Database service is temporarily unavailable. Please try again.',
      503,
      'DATABASE_UNAVAILABLE'
    );
  }

  // JWT errors
  if (err?.name === 'JsonWebTokenError') {
    return new AppError('Invalid authentication token', 401, 'INVALID_TOKEN');
  }
  if (err?.name === 'TokenExpiredError') {
    return new AppError('Authentication token has expired', 401, 'TOKEN_EXPIRED');
  }

  return new AppError('An unexpected internal server error occurred', 500, 'INTERNAL_ERROR');
}

/**
 * Centralized Express error handler middleware.
 *
 * @param {boolean} isProduction
 * @param {import('pino').Logger} [log=logger]
 */
export function createErrorHandler(isProduction, log = logger) {
  return function errorHandler(err, req, res, _next) {
    const normalized = normalizeError(err);
    const isServerError = normalized.statusCode >= 500;

    if (isServerError) {
      log.error(
        {
          err,
          requestId: req.requestId,
          method: req.method,
          path: req.originalUrl
        },
        'Unhandled server error'
      );
    } else {
      log.warn(
        {
          code: normalized.code,
          statusCode: normalized.statusCode,
          requestId: req.requestId,
          method: req.method,
          path: req.originalUrl
        },
        normalized.message
      );
    }

    const errorPayload = {
      code: normalized.code,
      message: normalized.message,
      requestId: req.requestId
    };

    if (normalized.details && normalized.details.length > 0) {
      errorPayload.details = normalized.details;
    }

    if (!isProduction && isServerError && err?.stack) {
      errorPayload.stack = err.stack;
    }

    return res.status(normalized.statusCode).json({
      success: false,
      error: errorPayload
    });
  };
}
