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
  User
} from '../src/models/index.js';
import {
  signAccessToken,
  signPasswordChangeToken,
  verifyAccessToken,
  verifyPasswordChangeToken
} from '../src/services/token.service.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5061',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_ACCESS_SECRET: 'mandatory-pw-access-secret-minimum-32-chars-0001',
  JWT_REFRESH_SECRET: 'mandatory-pw-refresh-secret-minimum-32-chars-0002',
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

describe('Mandatory First Login Password Change System — End-to-End Backend Security & Lifecycle', () => {
  const originals = {};
  let usersById;
  let membershipsById;
  let householdsById;
  let auditLogs;

  let householdId;
  let adminUserId;
  let adminMemberId;
  let memberUserId;
  let memberMembershipId;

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
    adminUserId = new mongoose.Types.ObjectId();
    adminMemberId = new mongoose.Types.ObjectId();
    memberUserId = new mongoose.Types.ObjectId();
    memberMembershipId = new mongoose.Types.ObjectId();

    const adminHash = await bcrypt.hash('AdminPass123', 10);
    const initialMemberHash = await bcrypt.hash('TempPass123', 10);

    householdsById.set(String(householdId), {
      _id: householdId,
      name: 'Greenview Apartment',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'GRNV2026',
      createdByUserId: adminUserId
    });

    usersById.set(String(adminUserId), {
      _id: adminUserId,
      fullName: 'Household Admin',
      email: 'admin@houseledger.test',
      passwordHash: adminHash,
      phone: '',
      avatarColorIndex: 0,
      activeHouseholdId: householdId,
      tokenVersion: 0,
      refreshTokens: [],
      isGlobalActive: true,
      mustChangePassword: false,
      lastLoginAt: null
    });

    usersById.set(String(memberUserId), {
      _id: memberUserId,
      fullName: 'New Member Rahim',
      email: 'rahim@houseledger.test',
      passwordHash: initialMemberHash,
      phone: '',
      avatarColorIndex: 2,
      activeHouseholdId: householdId,
      tokenVersion: 0,
      refreshTokens: [],
      isGlobalActive: true,
      mustChangePassword: true,
      lastLoginAt: null
    });

    membershipsById.set(String(adminMemberId), {
      _id: adminMemberId,
      householdId,
      userId: adminUserId,
      displayName: 'Household Admin',
      role: ROLES.ADMIN,
      isActive: true,
      joiningDate: '2026-01-01',
      deactivatedDate: '',
      avatarColorIndex: 0,
      totalDepositsPaisa: 0,
      totalExpenseSharePaisa: 0,
      currentBalancePaisa: 0
    });

    membershipsById.set(String(memberMembershipId), {
      _id: memberMembershipId,
      householdId,
      userId: memberUserId,
      displayName: 'New Member Rahim',
      role: ROLES.MEMBER,
      isActive: true,
      joiningDate: '2026-03-01',
      deactivatedDate: '',
      avatarColorIndex: 2,
      totalDepositsPaisa: 0,
      totalExpenseSharePaisa: 0,
      currentBalancePaisa: 0
    });

    originals.userFindOne = User.findOne;
    originals.userFindById = User.findById;
    originals.membershipFindOne = Membership.findOne;
    originals.membershipFind = Membership.find;
    originals.householdFindById = Household.findById;
    originals.auditCreate = AuditLog.create;
    originals.startSession = mongoose.startSession;

    User.findOne = (query) => {
      const found = [...usersById.values()].find((u) => u.email === query.email);
      return makeQuery(found ? wrapDoc(usersById, found) : null);
    };

    User.findById = (id) => {
      const found = usersById.get(String(id));
      return makeQuery(found ? wrapDoc(usersById, found) : null);
    };

    Membership.findOne = (query) => {
      const found = [...membershipsById.values()].find((m) => {
        if (query._id && String(m._id) !== String(query._id)) return false;
        if (query.householdId && String(m.householdId) !== String(query.householdId)) return false;
        if (query.userId && String(m.userId) !== String(query.userId)) return false;
        return true;
      });
      return makeQuery(found ? wrapDoc(membershipsById, found) : null);
    };

    Membership.find = (query) => {
      const matched = [...membershipsById.values()]
        .filter((m) => {
          if (query.householdId && String(m.householdId) !== String(query.householdId)) return false;
          if (query.userId && String(m.userId) !== String(query.userId)) return false;
          return true;
        })
        .map((m) => ({
          ...m,
          householdId: householdsById.get(String(m.householdId)) || m.householdId,
          userId: usersById.get(String(m.userId)) || m.userId
        }));
      return makeQuery(matched);
    };

    Household.findById = (id) => {
      const found = householdsById.get(String(id));
      return makeQuery(found ? wrapDoc(householdsById, found) : null);
    };

    AuditLog.create = async (payload) => {
      const entries = Array.isArray(payload) ? payload : [payload];
      auditLogs.push(...entries);
      return entries;
    };

    mongoose.startSession = async () => ({
      withTransaction: async (fn) => fn(),
      endSession: async () => {}
    });
  });

  afterEach(() => {
    User.findOne = originals.userFindOne;
    User.findById = originals.userFindById;
    Membership.findOne = originals.membershipFindOne;
    Membership.find = originals.membershipFind;
    Household.findById = originals.householdFindById;
    AuditLog.create = originals.auditCreate;
    mongoose.startSession = originals.startSession;
  });

  it('defaults User.mustChangePassword to true for newly instantiated accounts', () => {
    const newUser = new User({
      fullName: 'Brand New User',
      email: 'new@houseledger.test',
      passwordHash: '$2a$10$placeholderhashvalue'
    });
    assert.equal(newUser.mustChangePassword, true);
    const json = newUser.toJSON();
    assert.equal(json.passwordHash, undefined);
    assert.equal(json.mustChangePassword, true);
  });

  it('1) First login with initial password returns restricted token only & leaks zero household data', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rahim@houseledger.test', password: 'TempPass123' });

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.mustChangePassword, true);
    assert.equal(typeof res.body.data.passwordChangeToken, 'string');
    assert.equal(res.body.data.accessToken, null);
    assert.equal(res.body.data.refreshToken, null);
    assert.equal(res.body.data.user.household, undefined);
    assert.equal(res.body.data.user.passwordHash, undefined);

    // Cryptographic scope isolation check: restricted token MUST fail normal verifyAccessToken
    assert.throws(
      () => verifyAccessToken(res.body.data.passwordChangeToken, testConfig.jwt),
      /Invalid authentication token/
    );
    const claims = verifyPasswordChangeToken(res.body.data.passwordChangeToken, testConfig.jwt);
    assert.equal(claims.typ, 'password_change');
    assert.equal(claims.scope, 'PASSWORD_CHANGE_ONLY');
  });

  it('2) Blocks dashboard, members, transactions, and profile APIs while mustChangePassword is true', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rahim@houseledger.test', password: 'TempPass123' });

    const restrictedToken = loginRes.body.data.passwordChangeToken;

    // Restricted token cannot access ANY protected application API
    const blockedEndpoints = [
      '/api/v1/dashboards/household',
      '/api/v1/members',
      '/api/v1/transactions',
      '/api/v1/approvals',
      '/api/v1/auth/me'
    ];

    for (const endpoint of blockedEndpoints) {
      const res = await request(app)
        .get(endpoint)
        .set('Authorization', `Bearer ${restrictedToken}`);
      assert.equal(res.status, 401, `Expected 401 for restricted token on ${endpoint}`);
      assert.equal(res.body.error.code, 'AUTHENTICATION_ERROR');
    }

    // Defense-in-depth: even a forged/stale normal access token for a mustChangePassword=true user is blocked with 403
    const staleNormalToken = signAccessToken(
      {
        userId: memberUserId,
        householdId,
        membershipId: memberMembershipId,
        role: ROLES.MEMBER,
        tokenVersion: 0
      },
      testConfig.jwt
    );
    const dashRes = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${staleNormalToken}`);
    assert.equal(dashRes.status, 403);
    assert.equal(dashRes.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
  });

  it('3) Rejects incorrect current password, password mismatch, identical password, and weak password', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rahim@houseledger.test', password: 'TempPass123' });
    const restrictedToken = loginRes.body.data.passwordChangeToken;

    // Wrong current password
    const wrongCurrent = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'WrongTemp999',
        newPassword: 'MyNewPassword1',
        confirmPassword: 'MyNewPassword1'
      });
    assert.equal(wrongCurrent.status, 400);
    assert.match(wrongCurrent.body.error.message, /Current password is incorrect/i);

    // Password mismatch
    const mismatch = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'TempPass123',
        newPassword: 'MyNewPassword1',
        confirmPassword: 'DifferentPassword2'
      });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.body.error.code, 'VALIDATION_ERROR');

    // Identical new password
    const identical = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'TempPass123',
        newPassword: 'TempPass123',
        confirmPassword: 'TempPass123'
      });
    assert.equal(identical.status, 400);

    // Weak password (missing uppercase & number)
    const weak = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'TempPass123',
        newPassword: 'weakpassword',
        confirmPassword: 'weakpassword'
      });
    assert.equal(weak.status, 400);

    // Must still remain locked
    assert.equal(usersById.get(String(memberUserId)).mustChangePassword, true);
  });

  it('4) Successful mandatory password change clears flag, invalidates restricted token, issues full session, and enables normal subsequent logins', async () => {
    const firstLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rahim@houseledger.test', password: 'TempPass123' });
    const restrictedToken = firstLogin.body.data.passwordChangeToken;

    const changeRes = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'TempPass123',
        newPassword: 'RahimPrivate2026',
        confirmPassword: 'RahimPrivate2026'
      });

    assert.equal(changeRes.status, 200);
    assert.equal(changeRes.body.data.mustChangePassword, false);
    assert.equal(typeof changeRes.body.data.accessToken, 'string');
    assert.equal(typeof changeRes.body.data.refreshToken, 'string');
    assert.equal(changeRes.body.data.user.mustChangePassword, false);
    assert.equal(usersById.get(String(memberUserId)).mustChangePassword, false);

    // Restricted token is now permanently invalidated (replay rejected with 401)
    const replayRes = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedToken}`)
      .send({
        currentPassword: 'RahimPrivate2026',
        newPassword: 'AnotherPassword9',
        confirmPassword: 'AnotherPassword9'
      });
    assert.equal(replayRes.status, 401);

    // New normal access token now grants full access to /auth/me & household data
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${changeRes.body.data.accessToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.mustChangePassword, false);

    // Subsequent login with new password logs in normally without mandatory screen
    const nextLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rahim@houseledger.test', password: 'RahimPrivate2026' });
    assert.equal(nextLogin.status, 200);
    assert.equal(nextLogin.body.data.mustChangePassword, false);
    assert.equal(nextLogin.body.data.passwordChangeToken, null);
    assert.equal(typeof nextLogin.body.data.accessToken, 'string');
    assert.equal(typeof nextLogin.body.data.refreshToken, 'string');
  });

  it('5) Admin password reset revokes active sessions, sets mustChangePassword=true, hides password, and enforces mandatory change on next login', async () => {
    // First put member in normal active state
    const member = usersById.get(String(memberUserId));
    member.mustChangePassword = false;
    member.passwordHash = await bcrypt.hash('RahimPrivate2026', 10);

    const memberSessionBefore = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rahim@houseledger.test', password: 'RahimPrivate2026' });
    assert.equal(memberSessionBefore.status, 200);
    const oldMemberAccessToken = memberSessionBefore.body.data.accessToken;

    // Non-admin member cannot reset another member's password
    const forbiddenReset = await request(app)
      .post(`/api/v1/members/${memberMembershipId}/reset-password`)
      .set('Authorization', `Bearer ${oldMemberAccessToken}`)
      .send({ temporaryPassword: 'ResetTemp456' });
    assert.equal(forbiddenReset.status, 403);

    // Admin signs in normally and resets member password
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@houseledger.test', password: 'AdminPass123' });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.data.mustChangePassword, false);

    const resetRes = await request(app)
      .post(`/api/v1/members/${memberMembershipId}/reset-password`)
      .set('Authorization', `Bearer ${adminLogin.body.data.accessToken}`)
      .send({ temporaryPassword: 'ResetTemp456' });

    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.body.data.mustChangePassword, true);
    assert.equal(resetRes.body.data.temporaryPassword, undefined);
    assert.equal(resetRes.body.data.passwordHash, undefined);

    // Member's previous active session is immediately revoked
    const revokedRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldMemberAccessToken}`);
    assert.equal(revokedRes.status, 401);

    // Member's next login with Admin-issued temporary password forces mandatory password change
    const postResetLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rahim@houseledger.test', password: 'ResetTemp456' });
    assert.equal(postResetLogin.status, 200);
    assert.equal(postResetLogin.body.data.mustChangePassword, true);
    assert.equal(postResetLogin.body.data.accessToken, null);
    assert.equal(typeof postResetLogin.body.data.passwordChangeToken, 'string');

    // Member completes mandatory password change after reset
    const completeResetChange = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${postResetLogin.body.data.passwordChangeToken}`)
      .send({
        currentPassword: 'ResetTemp456',
        newPassword: 'RahimFinalPass99',
        confirmPassword: 'RahimFinalPass99'
      });
    assert.equal(completeResetChange.status, 200);
    assert.equal(completeResetChange.body.data.mustChangePassword, false);
    assert.equal(typeof completeResetChange.body.data.accessToken, 'string');

    // Audit trail recorded both reset and change without plaintext passwords
    const auditSerialized = JSON.stringify(auditLogs);
    assert.equal(auditSerialized.includes('ResetTemp456'), false);
    assert.equal(auditSerialized.includes('RahimFinalPass99'), false);
  });

  it('6) Rejects expired and tampered restricted password-change tokens with 401', async () => {
    const expiredRestricted = signPasswordChangeToken(
      { userId: memberUserId, tokenVersion: 0 },
      { ...testConfig.jwt, passwordChangeExpiresIn: '-5s' }
    );

    const expiredRes = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${expiredRestricted}`)
      .send({
        currentPassword: 'TempPass123',
        newPassword: 'RahimPrivate2026',
        confirmPassword: 'RahimPrivate2026'
      });
    assert.equal(expiredRes.status, 401);
    assert.match(expiredRes.body.error.message, /expired/i);

    const tamperedRes = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', 'Bearer tampered.invalid.jwt')
      .send({
        currentPassword: 'TempPass123',
        newPassword: 'RahimPrivate2026',
        confirmPassword: 'RahimPrivate2026'
      });
    assert.equal(tamperedRes.status, 401);
  });
});
