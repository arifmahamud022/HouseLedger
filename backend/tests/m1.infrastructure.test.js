import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { validateRequest } from '../src/middleware/validateRequest.js';
import { ConflictError } from '../src/utils/AppError.js';

function createValidTestEnv(overrides = {}) {
  return {
    NODE_ENV: 'test',
    PORT: '5055',
    LOG_LEVEL: 'silent',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
    JWT_ACCESS_SECRET: 'test-access-secret-key-minimum-32-chars-0001',
    JWT_REFRESH_SECRET: 'test-refresh-secret-key-minimum-32-chars-0002',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '30d',
    BCRYPT_SALT_ROUNDS: '10',
    CORS_ORIGINS: 'https://allowed.houseledger.app',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX_REQUESTS: '5',
    AUTH_RATE_LIMIT_WINDOW_MS: '60000',
    AUTH_RATE_LIMIT_MAX_REQUESTS: '3',
    MUTATION_RATE_LIMIT_WINDOW_MS: '60000',
    MUTATION_RATE_LIMIT_MAX_REQUESTS: '5',
    ...overrides
  };
}

describe('M1 — Environment Configuration Validation', () => {
  it('loads valid immutable configuration without throwing', () => {
    const config = loadEnvConfig(createValidTestEnv());
    assert.equal(config.port, 5055);
    assert.equal(config.isTest, true);
    assert.deepEqual(config.corsOrigins, ['https://allowed.houseledger.app']);
    assert.equal(Object.isFrozen(config), true);
  });

  it('rejects missing or weak JWT secrets', () => {
    assert.throws(
      () => loadEnvConfig(createValidTestEnv({ JWT_ACCESS_SECRET: 'too-short' })),
      /JWT_ACCESS_SECRET must be at least 32 characters/
    );
  });

  it('rejects identical JWT access and refresh secrets', () => {
    const sameSecret = 'duplicate-secret-value-at-least-32-characters-long';
    assert.throws(
      () =>
        loadEnvConfig(
          createValidTestEnv({
            JWT_ACCESS_SECRET: sameSecret,
            JWT_REFRESH_SECRET: sameSecret
          })
        ),
      /must be distinct values/
    );
  });

  it('rejects non-MongoDB connection URIs', () => {
    assert.throws(
      () => loadEnvConfig(createValidTestEnv({ MONGODB_URI: 'http://localhost:27017/db' })),
      /MONGODB_URI must start with mongodb/
    );
  });

  it('supports JWT_SECRET, JWT_EXPIRES_IN, JWT_RESTRICTED_SECRET, and CLIENT_URL aliases', () => {
    const env = createValidTestEnv({
      JWT_ACCESS_SECRET: '',
      JWT_SECRET: 'alias-access-secret-minimum-32-characters-1234',
      JWT_ACCESS_EXPIRES_IN: undefined,
      JWT_EXPIRES_IN: '20m',
      JWT_RESTRICTED_SECRET: 'restricted-pwd-secret-minimum-32-characters-9999',
      CLIENT_URL: 'https://client.houseledger.app',
      CORS_ORIGINS: 'https://allowed.houseledger.app'
    });
    const config = loadEnvConfig(env);
    assert.equal(config.jwt.accessSecret, 'alias-access-secret-minimum-32-characters-1234');
    assert.equal(config.jwt.accessExpiresIn, '20m');
    assert.equal(config.jwt.restrictedSecret, 'restricted-pwd-secret-minimum-32-characters-9999');
    assert.deepEqual(config.corsOrigins, [
      'https://client.houseledger.app',
      'https://allowed.houseledger.app'
    ]);
  });

  it('rejects identical JWT_RESTRICTED_SECRET and access secret', () => {
    const accessSecret = 'test-access-secret-key-minimum-32-chars-0001';
    assert.throws(
      () =>
        loadEnvConfig(
          createValidTestEnv({
            JWT_ACCESS_SECRET: accessSecret,
            JWT_RESTRICTED_SECRET: accessSecret
          })
        ),
      /JWT_RESTRICTED_SECRET must be distinct/
    );
  });
});

describe('M1 — Express Infrastructure, Security Headers, Validation & Error Handling', () => {
  it('responds 200 on GET /health and GET /api/v1/health with Helmet headers and X-Request-Id', async () => {
    const config = loadEnvConfig(createValidTestEnv({ RATE_LIMIT_MAX_REQUESTS: '50' }));
    const app = createApp(config);

    const rootRes = await request(app).get('/health');
    assert.equal(rootRes.status, 200);
    assert.equal(rootRes.body.success, true);
    assert.equal(rootRes.body.data.status, 'ok');

    const res = await request(app).get('/api/v1/health');

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.status, 'ok');
    assert.equal(res.body.data.service, 'houseledger-api');
    assert.ok(res.headers['x-request-id']);
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  });

  it('returns standardized 404 JSON for unknown routes', async () => {
    const config = loadEnvConfig(createValidTestEnv({ RATE_LIMIT_MAX_REQUESTS: '50' }));
    const app = createApp(config);

    const res = await request(app).get('/api/v1/non-existent');

    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.ok(res.body.error.requestId);
  });

  it('rejects malformed JSON bodies cleanly with 400 INVALID_JSON', async () => {
    const config = loadEnvConfig(createValidTestEnv({ RATE_LIMIT_MAX_REQUESTS: '50' }));
    const app = createApp(config);

    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'INVALID_JSON');
  });

  it('blocks disallowed CORS origins while allowing configured origins', async () => {
    const config = loadEnvConfig(createValidTestEnv({ RATE_LIMIT_MAX_REQUESTS: '50' }));
    const app = createApp(config);

    const allowed = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://allowed.houseledger.app');
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers['access-control-allow-origin'], 'https://allowed.houseledger.app');

    const blocked = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://malicious.attacker.test');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, 'AUTHORIZATION_ERROR');
  });

  it('enforces API rate limiting after configured max requests', async () => {
    const config = loadEnvConfig(createValidTestEnv({ RATE_LIMIT_MAX_REQUESTS: '2' }));
    const app = createApp(config);

    const r1 = await request(app).get('/api/v1/health');
    const r2 = await request(app).get('/api/v1/health');
    const r3 = await request(app).get('/api/v1/health');

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
    assert.equal(r3.body.error.code, 'RATE_LIMIT_EXCEEDED');
  });

  it('validateRequest strips unknown fields and formats Zod validation errors', async () => {
    const miniApp = express();
    miniApp.use(requestIdMiddleware);
    miniApp.use(express.json());

    const schema = {
      body: z.object({
        title: z.string().trim().min(2),
        amountPaisa: z.number().int().positive()
      })
    };

    miniApp.post('/test-validate', validateRequest(schema), (req, res) => {
      res.status(200).json({ sanitized: req.body });
    });
    miniApp.get('/test-conflict', (_req, _res, next) => next(new ConflictError('Duplicate entry')));
    miniApp.get('/test-crash', () => {
      throw new Error('Sensitive internal DB string');
    });
    miniApp.use(createErrorHandler(true));

    // Strips unknown `role` field (anti-mass-assignment)
    const okRes = await request(miniApp)
      .post('/test-validate')
      .send({ title: '  Groceries  ', amountPaisa: 300000, role: 'ADMIN' });
    assert.equal(okRes.status, 200);
    assert.deepEqual(okRes.body.sanitized, { title: 'Groceries', amountPaisa: 300000 });

    // Structured 400 validation error
    const badRes = await request(miniApp)
      .post('/test-validate')
      .send({ title: 'A', amountPaisa: -100 });
    assert.equal(badRes.status, 400);
    assert.equal(badRes.body.error.code, 'VALIDATION_ERROR');
    assert.equal(badRes.body.error.details.length, 2);

    // Operational AppError
    const conflictRes = await request(miniApp).get('/test-conflict');
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.body.error.code, 'CONFLICT');

    // Unexpected 500 error in production hides raw message & stack trace
    const crashRes = await request(miniApp).get('/test-crash');
    assert.equal(crashRes.status, 500);
    assert.equal(crashRes.body.error.code, 'INTERNAL_ERROR');
    assert.equal(crashRes.body.error.stack, undefined);
    assert.doesNotMatch(crashRes.body.error.message, /Sensitive internal/);
  });
});
