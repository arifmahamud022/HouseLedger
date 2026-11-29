import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5056',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_ACCESS_SECRET: 'routes-security-access-secret-minimum-32-chars-001',
  JWT_REFRESH_SECRET: 'routes-security-refresh-secret-minimum-32-chars-002',
  RATE_LIMIT_MAX_REQUESTS: '200',
  AUTH_RATE_LIMIT_MAX_REQUESTS: '50'
});

const app = createApp(testConfig);

describe('M5–M8 — Protected API Endpoints Authentication & Input Validation Gates', () => {
  const protectedEndpoints = [
    ['get', '/api/v1/auth/me'],
    ['put', '/api/v1/auth/change-password'],
    ['patch', '/api/v1/profile'],
    ['get', '/api/v1/household/settings'],
    ['patch', '/api/v1/household/settings'],
    ['post', '/api/v1/household/invite-code/regenerate'],
    ['get', '/api/v1/household/audit-logs'],
    ['get', '/api/v1/members'],
    ['post', '/api/v1/members'],
    ['get', '/api/v1/transactions'],
    ['post', '/api/v1/transactions/deposits'],
    ['post', '/api/v1/transactions/expenses'],
    ['get', '/api/v1/dashboards/household'],
    ['get', '/api/v1/dashboards/monthly-summary'],
    ['get', '/api/v1/approvals'],
    ['post', '/api/v1/approvals/edit'],
    ['post', '/api/v1/approvals/delete'],
    ['get', '/api/v1/notifications'],
    ['patch', '/api/v1/notifications/read-all']
  ];

  for (const [method, endpoint] of protectedEndpoints) {
    it(`rejects unauthenticated ${method.toUpperCase()} ${endpoint} with 401`, async () => {
      const res = await request(app)[method](endpoint);
      assert.equal(res.status, 401);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'AUTHENTICATION_ERROR');
    });
  }

  it('rejects invalid login payload at Zod validation boundary before touching DB', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '' });

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  it('rejects forged JWT access token on protected endpoints with 401', async () => {
    const res = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', 'Bearer invalid.forged.token');

    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'AUTHENTICATION_ERROR');
  });
});
