import rateLimit from 'express-rate-limit';

function buildRateLimitResponse(code, message) {
  return {
    success: false,
    error: {
      code,
      message
    }
  };
}

/**
 * Creates configured rate limiters for general API traffic, authentication routes,
 * and sensitive financial mutation endpoints.
 *
 * @param {ReturnType<import('../config/env.js').loadEnvConfig>['rateLimit']} rateLimitConfig
 */
export function createRateLimiters(rateLimitConfig) {
  const apiLimiter = rateLimit({
    windowMs: rateLimitConfig.windowMs,
    max: rateLimitConfig.maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: buildRateLimitResponse(
      'RATE_LIMIT_EXCEEDED',
      'Too many API requests from this client. Please try again later.'
    )
  });

  const authLimiter = rateLimit({
    windowMs: rateLimitConfig.authWindowMs,
    max: rateLimitConfig.authMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    message: buildRateLimitResponse(
      'AUTH_RATE_LIMIT_EXCEEDED',
      'Too many authentication attempts. Please wait before trying again.'
    )
  });

  const mutationLimiter = rateLimit({
    windowMs: rateLimitConfig.mutationWindowMs,
    max: rateLimitConfig.mutationMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: buildRateLimitResponse(
      'MUTATION_RATE_LIMIT_EXCEEDED',
      'Too many financial write requests in a short period. Please slow down.'
    )
  });

  return {
    apiLimiter,
    authLimiter,
    mutationLimiter
  };
}
