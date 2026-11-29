import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';

function baseProdEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
    PORT: '5000',
    LOG_LEVEL: 'info',
    MONGODB_URI: 'mongodb+srv://cluster0.example.mongodb.net/houseledger?retryWrites=true&w=majority',
    JWT_ACCESS_SECRET: 'prod-access-secret-key-minimum-32-characters-0001',
    JWT_REFRESH_SECRET: 'prod-refresh-secret-key-minimum-32-characters-0002',
    JWT_RESTRICTED_SECRET: 'prod-restricted-secret-key-minimum-32-characters-0003',
    BCRYPT_SALT_ROUNDS: '12',
    CLIENT_URL: 'https://app.houseledger.app',
    CORS_ORIGINS: 'https://admin.houseledger.app',
    ...overrides
  };
}

describe('Phase 17 — Production Environment, CORS & Readiness Probe Verification', () => {
  it('accepts valid production configuration with distinct >=32-char secrets and explicit CORS origins', () => {
    const config = loadEnvConfig(baseProdEnv());
    assert.equal(config.isProduction, true);
    assert.deepEqual(config.corsOrigins, [
      'https://app.houseledger.app',
      'https://admin.houseledger.app'
    ]);
  });

  it('rejects wildcard CORS origin "*" in production', () => {
    assert.throws(
      () => loadEnvConfig(baseProdEnv({ CORS_ORIGINS: '*' })),
      /Wildcard CORS origin "\*" is prohibited in production/
    );
  });

  it('requires JWT_RESTRICTED_SECRET in production', () => {
    assert.throws(
      () => loadEnvConfig(baseProdEnv({ JWT_RESTRICTED_SECRET: '' })),
      /JWT_RESTRICTED_SECRET is required in production/
    );
  });

  it('GET /health/ready returns 503 when MongoDB is disconnected and 200 when connected', async () => {
    const config = loadEnvConfig(baseProdEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }));
    const app = createApp(config);

    const originalDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');

    try {
      // Simulate disconnected state
      Object.defineProperty(mongoose.connection, 'readyState', {
        configurable: true,
        get: () => 0
      });
      const notReadyRes = await request(app).get('/health/ready');
      assert.equal(notReadyRes.status, 503);
      assert.equal(notReadyRes.body.success, false);
      assert.equal(notReadyRes.body.error.code, 'SERVICE_UNAVAILABLE');
      assert.equal(notReadyRes.body.data.database.isConnected, false);

      // Simulate connected state
      Object.defineProperty(mongoose.connection, 'readyState', {
        configurable: true,
        get: () => 1
      });
      const readyRes = await request(app).get('/api/v1/health/ready');
      assert.equal(readyRes.status, 200);
      assert.equal(readyRes.body.success, true);
      assert.equal(readyRes.body.data.status, 'ready');
      assert.equal(readyRes.body.data.database.isConnected, true);
    } finally {
      if (originalDesc) {
        Object.defineProperty(mongoose.connection, 'readyState', originalDesc);
      } else {
        delete mongoose.connection.readyState;
      }
    }
  });
});
