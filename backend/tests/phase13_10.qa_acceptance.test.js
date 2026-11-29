import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase, getDatabaseStatus } from '../src/config/database.js';
import { loadEnvConfig } from '../src/config/env.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { initSocketServer, setSocketInstance } from '../src/socket/socketManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5070',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_SECRET: 'phase13-10-access-secret-minimum-32-characters-001',
  JWT_REFRESH_SECRET: 'phase13-10-refresh-secret-minimum-32-characters-002',
  JWT_RESTRICTED_SECRET: 'phase13-10-restricted-secret-minimum-32-characters-003',
  CLIENT_URL: 'https://app.houseledger.local',
  CORS_ORIGINS: 'https://app.houseledger.local',
  BCRYPT_SALT_ROUNDS: '10',
  RATE_LIMIT_MAX_REQUESTS: '500',
  AUTH_RATE_LIMIT_MAX_REQUESTS: '200',
  MUTATION_RATE_LIMIT_MAX_REQUESTS: '200'
});

const app = createApp(testConfig);

describe('Phase 13.10 — Backend QA, Security Policy Compliance & Error Consistency', () => {
  it('1. Starts Express + Socket.IO server cleanly and exposes /health and /api/v1/health', async () => {
    const server = http.createServer(app);
    const io = initSocketServer(server, testConfig);

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const rootHealth = await request(server).get('/health');
      assert.equal(rootHealth.status, 200);
      assert.equal(rootHealth.body.success, true);
      assert.equal(rootHealth.body.data.status, 'ok');
      assert.equal(rootHealth.body.data.service, 'houseledger-api');
      assert.ok(rootHealth.body.data.database);

      const apiHealth = await request(server).get('/api/v1/health');
      assert.equal(apiHealth.status, 200);
      assert.equal(apiHealth.body.success, true);
      assert.equal(typeof apiHealth.body.data.uptimeSeconds, 'number');
    } finally {
      await new Promise((resolve) => io.close(() => resolve()));
      await new Promise((resolve) => server.close(() => resolve()));
      setSocketInstance(null);
    }
  });

  it('2. Confirms Google OAuth, public registration, signup, and self-service forgot-password endpoints DO NOT exist (404)', async () => {
    const prohibitedRoutes = [
      ['post', '/api/v1/auth/register'],
      ['post', '/api/v1/auth/signup'],
      ['post', '/api/v1/auth/sign-up'],
      ['post', '/api/v1/auth/google'],
      ['get', '/api/v1/auth/google'],
      ['post', '/api/v1/auth/oauth/google'],
      ['post', '/api/v1/auth/forgot-password'],
      ['post', '/api/v1/auth/reset-password']
    ];

    for (const [method, route] of prohibitedRoutes) {
      const res = await request(app)[method](route).send({ email: 'test@example.com' });
      assert.equal(res.status, 404, `Expected 404 for prohibited route ${method.toUpperCase()} ${route}`);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'NOT_FOUND');
      assert.ok(res.body.error.requestId);
    }
  });

  it('3. Enforces consistent JSON error envelopes across malformed JSON, invalid CORS origin, invalid JWT, and production 500 masking', async () => {
    // Malformed JSON -> 400 INVALID_JSON
    const badJson = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken"');
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.success, false);
    assert.equal(badJson.body.error.code, 'INVALID_JSON');
    assert.ok(badJson.body.error.requestId);

    // Unauthorized CORS origin -> 403
    const badOrigin = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil-attacker.example');
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.body.success, false);
    assert.equal(badOrigin.body.error.code, 'AUTHORIZATION_ERROR');

    // Missing JWT on protected route -> 401
    const noAuth = await request(app).get('/api/v1/dashboards/household');
    assert.equal(noAuth.status, 401);
    assert.equal(noAuth.body.success, false);
    assert.ok(noAuth.body.error.code);
    assert.ok(noAuth.body.error.requestId);

    // Production 500 handler NEVER leaks internal stack traces or raw error details
    const silentLog = { error() {}, warn() {} };
    const prodHandler = createErrorHandler(true, silentLog);
    let capturedStatus = null;
    let capturedBody = null;
    const mockRes = {
      status(code) {
        capturedStatus = code;
        return this;
      },
      json(body) {
        capturedBody = body;
        return this;
      }
    };
    prodHandler(
      new Error('Sensitive database internal failure string'),
      { requestId: 'req-qa-500', method: 'GET', originalUrl: '/api/v1/test' },
      mockRes,
      () => {}
    );
    assert.equal(capturedStatus, 500);
    assert.equal(capturedBody.success, false);
    assert.equal(capturedBody.error.code, 'INTERNAL_ERROR');
    assert.equal(capturedBody.error.stack, undefined);
    assert.equal(capturedBody.error.message.includes('Sensitive'), false);
  });

  it('4. Validates MongoDB connection guard, status reporting, and repository security hygiene (.env excluded, no prohibited auth code)', async () => {
    await assert.rejects(() => connectDatabase(''), /mongodbUri is missing/);

    const status = getDatabaseStatus();
    assert.equal(typeof status.readyState, 'number');
    assert.equal(typeof status.state, 'string');
    assert.equal(typeof status.isConnected, 'boolean');

    // Verify .env is NOT committed and .gitignore ignores .env
    assert.equal(fs.existsSync(path.join(backendRoot, '.env')), false);
    assert.equal(fs.existsSync(path.join(backendRoot, '.env.example')), true);
    const gitignore = fs.readFileSync(path.join(backendRoot, '.gitignore'), 'utf8');
    assert.ok(gitignore.includes('.env'));

    // Recursively inspect all files in backend/src for prohibited Google OAuth / public signup keywords
    const walk = (dir) => {
      const files = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(full));
        else if (entry.name.endsWith('.js')) files.push(full);
      }
      return files;
    };

    const prohibitedPattern = /\b(googleOAuth|googleLogin|signInWithGoogle|forgotPassword|publicRegister)\b/i;
    for (const filePath of walk(path.join(backendRoot, 'src'))) {
      const content = fs.readFileSync(filePath, 'utf8');
      assert.equal(
        prohibitedPattern.test(content),
        false,
        `Prohibited auth pattern found in ${path.relative(backendRoot, filePath)}`
      );
    }
  });
});
