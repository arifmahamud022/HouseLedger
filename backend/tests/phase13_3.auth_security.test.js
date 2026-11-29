import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';
import {
  AuditLog,
  Household,
  Membership,
  ROLES,
  USER_STATUSES,
  User
} from '../src/models/index.js';
import {
  signAccessToken,
  signPasswordChangeToken,
  signRefreshToken
} from '../src/services/token.service.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5063',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_SECRET: 'phase13-3-access-secret-minimum-32-characters-0001',
  JWT_REFRESH_SECRET: 'phase13-3-refresh-secret-minimum-32-characters-0002',
  JWT_RESTRICTED_SECRET: 'phase13-3-restricted-secret-minimum-32-characters-0003',
  BCRYPT_SALT_ROUNDS: '10',
  RATE_LIMIT_MAX_REQUESTS: '500',
  AUTH_RATE_LIMIT_MAX_REQUESTS: '200'
});

const app = createApp(testConfig);

function makeQuery(result) {
  return {
    select() {
      return this;
    },
    session() {
      return this;
    },
    sort() {
      return this;
    },
    populate() {
      return this;
    },
    lean() {
      if (!result) return Promise.resolve(null);
      if (Array.isArray(result)) {
        return Promise.resolve(result.map((item) => ({ ...item })));
      }
      return Promise.resolve(typeof result.toObject === 'function' ? result.toObject() : { ...result });
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    }
  };
}

describe('Phase 13.3 — Authentication, Deactivation, Privilege Isolation & Restricted Token Enforcement', () => {
  const originals = {};
  let usersById;
  let membershipsById;
  let householdsById;
  let auditLogs;

  let householdId;
  let activeMemberUserId;
  let activeMemberMembershipId;
  let firstLoginUserId;
  let firstLoginMembershipId;
  let deactivatedUserId;
  let deactivatedMembershipId;
  let deactivatedMemberUserId;
  let deactivatedMemberMembershipId;

  function wrapDoc(store, doc) {
    return {
      ...doc,
      async save() {
        const plain = { ...this };
        delete plain.save;
        delete plain.toObject;
        store.set(String(plain._id), plain);
        return this;
      },
      toObject() {
        const plain = { ...this };
        delete plain.save;
        delete plain.toObject;
        return plain;
      }
    };
  }

  beforeEach(async () => {
    usersById = new Map();
    membershipsById = new Map();
    householdsById = new Map();
    auditLogs = [];

    householdId = new mongoose.Types.ObjectId();
    activeMemberUserId = new mongoose.Types.ObjectId();
    activeMemberMembershipId = new mongoose.Types.ObjectId();
    firstLoginUserId = new mongoose.Types.ObjectId();
    firstLoginMembershipId = new mongoose.Types.ObjectId();
    deactivatedUserId = new mongoose.Types.ObjectId();
    deactivatedMembershipId = new mongoose.Types.ObjectId();
    deactivatedMemberUserId = new mongoose.Types.ObjectId();
    deactivatedMemberMembershipId = new mongoose.Types.ObjectId();

    const activeHash = await bcrypt.hash('ActivePass123', 10);
    const tempHash = await bcrypt.hash('FirstTemp123', 10);

    householdsById.set(String(householdId), {
      _id: householdId,
      name: 'Sunset Villa',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'SUNS2026',
      createdByUserId: activeMemberUserId
    });

    usersById.set(String(activeMemberUserId), {
      _id: activeMemberUserId,
      fullName: 'Active Member',
      email: 'active@example.com',
      passwordHash: activeHash,
      role: ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
      isGlobalActive: true,
      mustChangePassword: false,
      tokenVersion: 0,
      refreshTokens: [],
      activeHouseholdId: householdId,
      lastLoginAt: null
    });

    usersById.set(String(firstLoginUserId), {
      _id: firstLoginUserId,
      fullName: 'New Member',
      email: 'newmember@example.com',
      passwordHash: tempHash,
      role: ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
      isGlobalActive: true,
      mustChangePassword: true,
      tokenVersion: 0,
      refreshTokens: [],
      activeHouseholdId: householdId,
      lastLoginAt: null
    });

    usersById.set(String(deactivatedUserId), {
      _id: deactivatedUserId,
      fullName: 'Deactivated User',
      email: 'inactive.user@example.com',
      passwordHash: activeHash,
      role: ROLES.MEMBER,
      status: USER_STATUSES.INACTIVE,
      isGlobalActive: false,
      mustChangePassword: false,
      tokenVersion: 0,
      refreshTokens: [],
      activeHouseholdId: householdId,
      lastLoginAt: null
    });

    usersById.set(String(deactivatedMemberUserId), {
      _id: deactivatedMemberUserId,
      fullName: 'Deactivated Household Member',
      email: 'inactive.member@example.com',
      passwordHash: tempHash,
      role: ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
      isGlobalActive: true,
      mustChangePassword: true,
      tokenVersion: 0,
      refreshTokens: [],
      activeHouseholdId: householdId,
      lastLoginAt: null
    });

    membershipsById.set(String(activeMemberMembershipId), {
      _id: activeMemberMembershipId,
      householdId,
      userId: activeMemberUserId,
      displayName: 'Active Member',
      role: ROLES.MEMBER,
      isActive: true,
      joiningDate: '2026-01-01',
      totalDepositsPaisa: 100000,
      totalExpenseSharePaisa: 40000,
      currentBalancePaisa: 60000
    });

    membershipsById.set(String(firstLoginMembershipId), {
      _id: firstLoginMembershipId,
      householdId,
      userId: firstLoginUserId,
      displayName: 'New Member',
      role: ROLES.MEMBER,
      isActive: true,
      joiningDate: '2026-04-01',
      totalDepositsPaisa: 0,
      totalExpenseSharePaisa: 0,
      currentBalancePaisa: 0
    });

    membershipsById.set(String(deactivatedMembershipId), {
      _id: deactivatedMembershipId,
      householdId,
      userId: deactivatedUserId,
      displayName: 'Deactivated User',
      role: ROLES.MEMBER,
      isActive: true,
      joiningDate: '2026-01-01',
      totalDepositsPaisa: 0,
      totalExpenseSharePaisa: 0,
      currentBalancePaisa: 0
    });

    membershipsById.set(String(deactivatedMemberMembershipId), {
      _id: deactivatedMemberMembershipId,
      householdId,
      userId: deactivatedMemberUserId,
      displayName: 'Deactivated Household Member',
      role: ROLES.MEMBER,
      isActive: false,
      joiningDate: '2026-01-01',
      deactivatedDate: '2026-03-01',
      totalDepositsPaisa: 0,
      totalExpenseSharePaisa: 0,
      currentBalancePaisa: 0
    });

    originals.userFindOne = User.findOne;
    originals.userFindById = User.findById;
    originals.membershipFindOne = Membership.findOne;
    originals.membershipFind = Membership.find;
    originals.householdFindById = Household.findById;
    originals.auditLogCreate = AuditLog.create;

    User.findOne = (filter) => {
      const found = Array.from(usersById.values()).find((u) => u.email === filter.email);
      return makeQuery(found ? wrapDoc(usersById, found) : null);
    };
    User.findById = (id) => {
      const found = usersById.get(String(id));
      return makeQuery(found ? wrapDoc(usersById, found) : null);
    };
    Membership.findOne = (filter) => {
      const found = Array.from(membershipsById.values()).find((m) => {
        if (filter._id && String(m._id) !== String(filter._id)) return false;
        if (filter.householdId && String(m.householdId) !== String(filter.householdId)) return false;
        if (filter.userId && String(m.userId) !== String(filter.userId)) return false;
        return true;
      });
      return makeQuery(found ? wrapDoc(membershipsById, found) : null);
    };
    Membership.find = (filter) => {
      const matches = Array.from(membershipsById.values())
        .filter((m) => (!filter.userId || String(m.userId) === String(filter.userId)))
        .map((m) => ({
          ...m,
          householdId: householdsById.get(String(m.householdId))
        }));
      return makeQuery(matches);
    };
    Household.findById = (id) => makeQuery(householdsById.get(String(id)) || null);
    AuditLog.create = async (entry) => {
      const entries = Array.isArray(entry) ? entry : [entry];
      auditLogs.push(...entries);
      return entries;
    };
  });

  afterEach(() => {
    User.findOne = originals.userFindOne;
    User.findById = originals.userFindById;
    Membership.findOne = originals.membershipFindOne;
    Membership.find = originals.membershipFind;
    Household.findById = originals.householdFindById;
    AuditLog.create = originals.auditLogCreate;
  });

  it('exposes ZERO Google OAuth, public registration, signup, or forgot-password endpoints', async () => {
    const prohibitedRoutes = [
      ['post', '/api/v1/auth/google'],
      ['get', '/api/v1/auth/google'],
      ['post', '/api/v1/auth/oauth'],
      ['post', '/api/v1/auth/register'],
      ['post', '/api/v1/auth/signup'],
      ['post', '/api/v1/auth/forgot-password'],
      ['post', '/api/v1/auth/reset-password']
    ];

    for (const [method, path] of prohibitedRoutes) {
      const res = await request(app)[method](path).send({
        email: 'attacker@example.com',
        password: 'Password123'
      });
      assert.equal(res.status, 404, `Prohibited route ${method.toUpperCase()} ${path} must not exist`);
    }
  });

  it('rejects deactivated users and deactivated household members on login and protected APIs', async () => {
    // Deactivated User account
    const inactiveUserRes = await request(app).post('/api/v1/auth/login').send({
      email: 'inactive.user@example.com',
      password: 'ActivePass123'
    });
    assert.equal(inactiveUserRes.status, 403);
    assert.equal(inactiveUserRes.body.error.code, 'ACCOUNT_DEACTIVATED');

    // Wrong password for deactivated account still returns uniform 401 (no account enumeration)
    const wrongPassInactive = await request(app).post('/api/v1/auth/login').send({
      email: 'inactive.user@example.com',
      password: 'WrongPassword999'
    });
    assert.equal(wrongPassInactive.status, 401);

    // Deactivated household membership (even with mustChangePassword=true) is blocked from login
    const inactiveMemberRes = await request(app).post('/api/v1/auth/login').send({
      email: 'inactive.member@example.com',
      password: 'FirstTemp123'
    });
    assert.equal(inactiveMemberRes.status, 403);
    assert.equal(inactiveMemberRes.body.error.code, 'ACCOUNT_DEACTIVATED');

    // Previously issued access token for a now-deactivated user is rejected immediately
    const oldToken = signAccessToken(
      {
        userId: deactivatedUserId,
        householdId,
        membershipId: deactivatedMembershipId,
        role: ROLES.MEMBER,
        tokenVersion: 0
      },
      testConfig.jwt
    );
    const blockedApi = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldToken}`);
    assert.equal(blockedApi.status, 403);
    assert.equal(blockedApi.body.error.code, 'ACCOUNT_DEACTIVATED');
  });

  it('prevents bypassing mandatory password change across Dashboard, Transactions, Members, Approvals, Settings, Notifications, and Refresh', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'newmember@example.com',
      password: 'FirstTemp123',
      // Attempt client-side tampering — must be completely ignored
      role: 'ADMIN',
      mustChangePassword: false,
      userId: String(activeMemberUserId)
    });

    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.data.mustChangePassword, true);
    assert.equal(loginRes.body.data.accessToken, null);
    assert.equal(loginRes.body.data.refreshToken, null);
    assert.equal(loginRes.body.data.user.passwordHash, undefined);
    assert.equal(loginRes.body.data.user.household, undefined);

    const restrictedToken = loginRes.body.data.passwordChangeToken;
    assert.equal(typeof restrictedToken, 'string');

    // Every single protected route MUST reject the restricted token with 401
    const blockedEndpoints = [
      ['get', '/api/v1/auth/me'],
      ['post', '/api/v1/auth/logout'],
      ['get', '/api/v1/dashboards/household'],
      ['get', '/api/v1/dashboards/monthly-summary'],
      ['get', '/api/v1/transactions'],
      ['post', '/api/v1/transactions/deposits'],
      ['post', '/api/v1/transactions/expenses'],
      ['get', '/api/v1/members'],
      ['post', '/api/v1/members'],
      ['get', '/api/v1/approvals'],
      ['post', '/api/v1/approvals/edit'],
      ['post', '/api/v1/approvals/delete'],
      ['get', '/api/v1/household/settings'],
      ['get', '/api/v1/household/audit-logs'],
      ['get', '/api/v1/notifications'],
      ['patch', '/api/v1/profile']
    ];

    for (const [method, path] of blockedEndpoints) {
      const res = await request(app)[method](path).set('Authorization', `Bearer ${restrictedToken}`);
      assert.equal(
        res.status,
        401,
        `Restricted token must be rejected with 401 on ${method.toUpperCase()} ${path}`
      );
    }

    // Attempting to use restricted token as refresh token fails with 401
    const refreshWithRestricted = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: restrictedToken });
    assert.equal(refreshWithRestricted.status, 401);

    // Even a syntactically valid access token is blocked while user.mustChangePassword === true
    const staleAccessToken = signAccessToken(
      {
        userId: firstLoginUserId,
        householdId,
        membershipId: firstLoginMembershipId,
        role: ROLES.ADMIN, // Even forged ADMIN claim cannot bypass DB checks
        tokenVersion: 0
      },
      testConfig.jwt
    );
    const dashboardBlocked = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${staleAccessToken}`);
    assert.equal(dashboardBlocked.status, 403);
    assert.equal(dashboardBlocked.body.error.code, 'PASSWORD_CHANGE_REQUIRED');

    // Normal access token cannot be used on change-password while mustChangePassword === true
    const changeWithAccessWhileRestricted = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${staleAccessToken}`)
      .send({
        currentPassword: 'FirstTemp123',
        newPassword: 'SecureNewPass#99',
        confirmPassword: 'SecureNewPass#99'
      });
    assert.equal(changeWithAccessWhileRestricted.status, 401);
  });

  it('requires confirmPassword on change-password, supports POST/PUT, ignores client role spoofing, and never leaks passwordHash', async () => {
    const restrictedToken = signPasswordChangeToken(
      { userId: firstLoginUserId, tokenVersion: 0 },
      testConfig.jwt
    );

    // Missing confirmPassword must fail validation (400)
    const missingConfirm = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'FirstTemp123',
        newPassword: 'SecureNewPass#99'
      });
    assert.equal(missingConfirm.status, 400);
    assert.equal(missingConfirm.body.error.code, 'VALIDATION_ERROR');

    // Valid mandatory password change succeeds and ignores client-supplied role/userId
    const successRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'FirstTemp123',
        newPassword: 'SecureNewPass#99',
        confirmPassword: 'SecureNewPass#99',
        role: 'ADMIN',
        userId: String(activeMemberUserId)
      });

    assert.equal(successRes.status, 200);
    assert.equal(successRes.body.data.mustChangePassword, false);
    assert.equal(successRes.body.data.user.id, String(firstLoginUserId));
    assert.equal(successRes.body.data.user.membership.role, ROLES.MEMBER);
    assert.equal(typeof successRes.body.data.accessToken, 'string');
    assert.equal(typeof successRes.body.data.refreshToken, 'string');

    // Response never exposes passwordHash or plaintext password
    const bodyStr = JSON.stringify(successRes.body);
    assert.equal(bodyStr.includes('passwordHash'), false);
    assert.equal(bodyStr.includes('SecureNewPass#99'), false);
    assert.equal(bodyStr.includes('FirstTemp123'), false);

    // Restricted token is immediately invalidated after password change
    const replayRestricted = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'SecureNewPass#99',
        newPassword: 'AnotherNewPass#88',
        confirmPassword: 'AnotherNewPass#88'
      });
    assert.equal(replayRestricted.status, 401);

    // Cross-purpose check: refresh token cannot be used as Bearer access token
    const refreshAsBearer = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${successRes.body.data.refreshToken}`);
    assert.equal(refreshAsBearer.status, 401);

    // Normal access token works on /auth/me without exposing passwordHash
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${successRes.body.data.accessToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.email, 'newmember@example.com');
    assert.equal(meRes.body.data.membership.role, ROLES.MEMBER);
    assert.equal(JSON.stringify(meRes.body).includes('passwordHash'), false);

    // Attempting to hit Admin-only endpoint as Member fails with 403 even if body claims role=ADMIN
    const memberCreateAttempt = await request(app)
      .post('/api/v1/members')
      .set('Authorization', `Bearer ${successRes.body.data.accessToken}`)
      .send({
        fullName: 'Unauthorized Member',
        email: 'unauth@example.com',
        temporaryPassword: 'TempPassword1',
        role: 'ADMIN'
      });
    assert.equal(memberCreateAttempt.status, 403);
  });

  it('rejects expired access tokens and cross-secret tokens cleanly with 401', async () => {
    const expiredAccess = signAccessToken(
      {
        userId: activeMemberUserId,
        householdId,
        membershipId: activeMemberMembershipId,
        role: ROLES.MEMBER,
        tokenVersion: 0
      },
      { ...testConfig.jwt, accessExpiresIn: '-10s' }
    );
    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredAccess}`);
    assert.equal(expiredRes.status, 401);
    assert.match(expiredRes.body.error.message, /expired/i);

    const refreshToken = signRefreshToken(
      { userId: activeMemberUserId, tokenVersion: 0 },
      testConfig.jwt
    ).token;
    const wrongPurpose = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${refreshToken}`);
    assert.equal(wrongPurpose.status, 401);
  });
});
