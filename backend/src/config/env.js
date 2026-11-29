import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  MONGODB_URI: z
    .string()
    .trim()
    .min(1, 'MONGODB_URI is required')
    .refine(
      (uri) => uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://'),
      'MONGODB_URI must start with mongodb:// or mongodb+srv://'
    ),
  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters long'),
  JWT_RESTRICTED_SECRET: z.string().optional(),
  JWT_ACCESS_EXPIRES_IN: z.string().trim().min(2).optional(),
  JWT_EXPIRES_IN: z.string().trim().min(2).optional(),
  JWT_REFRESH_EXPIRES_IN: z.string().trim().min(2).default('30d'),
  JWT_RESTRICTED_EXPIRES_IN: z.string().trim().min(2).default('15m'),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  CLIENT_URL: z.string().default(''),
  CORS_ORIGINS: z.string().default(''),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(20),
  MUTATION_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60 * 1000),
  MUTATION_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(60)
});

/**
 * Validates and builds an immutable runtime configuration object from environment variables.
 * Never supplies fallback production secrets.
 *
 * @param {NodeJS.ProcessEnv} sourceEnv
 */
export function loadEnvConfig(sourceEnv = process.env) {
  const parsed = rawEnvSchema.safeParse(sourceEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const accessSecret = (data.JWT_ACCESS_SECRET || data.JWT_SECRET || '').trim();
  if (accessSecret.length < 32) {
    throw new Error(
      'Invalid environment configuration: JWT_ACCESS_SECRET must be at least 32 characters long (or set JWT_SECRET)'
    );
  }
  if (accessSecret === data.JWT_REFRESH_SECRET) {
    throw new Error(
      'Invalid environment configuration: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct values'
    );
  }

  const restrictedSecretRaw = (data.JWT_RESTRICTED_SECRET || '').trim();
  if (restrictedSecretRaw.length > 0) {
    if (restrictedSecretRaw.length < 32) {
      throw new Error(
        'Invalid environment configuration: JWT_RESTRICTED_SECRET must be at least 32 characters long'
      );
    }
    if (restrictedSecretRaw === accessSecret || restrictedSecretRaw === data.JWT_REFRESH_SECRET) {
      throw new Error(
        'Invalid environment configuration: JWT_RESTRICTED_SECRET must be distinct from access and refresh secrets'
      );
    }
  } else if (data.NODE_ENV === 'production') {
    throw new Error(
      'Invalid environment configuration: JWT_RESTRICTED_SECRET is required in production'
    );
  }

  const accessExpiresIn = data.JWT_ACCESS_EXPIRES_IN || data.JWT_EXPIRES_IN || '15m';

  const corsOriginSet = new Set();
  for (const rawList of [data.CLIENT_URL, data.CORS_ORIGINS]) {
    rawList
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
      .forEach((origin) => corsOriginSet.add(origin));
  }

  if (data.NODE_ENV === 'production' && corsOriginSet.has('*')) {
    throw new Error(
      'Invalid environment configuration: Wildcard CORS origin "*" is prohibited in production'
    );
  }

  return Object.freeze({
    nodeEnv: data.NODE_ENV,
    isProduction: data.NODE_ENV === 'production',
    isTest: data.NODE_ENV === 'test',
    port: data.PORT,
    logLevel: data.NODE_ENV === 'test' ? 'silent' : data.LOG_LEVEL,
    mongodbUri: data.MONGODB_URI,
    jwt: Object.freeze({
      accessSecret,
      refreshSecret: data.JWT_REFRESH_SECRET,
      restrictedSecret: restrictedSecretRaw || accessSecret,
      accessExpiresIn,
      refreshExpiresIn: data.JWT_REFRESH_EXPIRES_IN,
      passwordChangeExpiresIn: data.JWT_RESTRICTED_EXPIRES_IN
    }),
    bcryptSaltRounds: data.BCRYPT_SALT_ROUNDS,
    clientUrl: data.CLIENT_URL.trim(),
    corsOrigins: Array.from(corsOriginSet),
    rateLimit: Object.freeze({
      windowMs: data.RATE_LIMIT_WINDOW_MS,
      maxRequests: data.RATE_LIMIT_MAX_REQUESTS,
      authWindowMs: data.AUTH_RATE_LIMIT_WINDOW_MS,
      authMaxRequests: data.AUTH_RATE_LIMIT_MAX_REQUESTS,
      mutationWindowMs: data.MUTATION_RATE_LIMIT_WINDOW_MS,
      mutationMaxRequests: data.MUTATION_RATE_LIMIT_MAX_REQUESTS
    })
  });
}
