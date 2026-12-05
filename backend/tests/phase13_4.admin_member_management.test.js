import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';
import {
  AUDIT_ACTIONS,
  AuditLog,
  Household,
  Membership,
  Notification,
  ROLES,
  Transaction,
  USER_STATUSES,
  User
} from '../src/models/index.js';
import { signAccessToken } from '../src/services/token.service.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5064',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_SECRET: 'phase13-4-access-secret-minimum-32-characters-0001',
  JWT_REFRESH_SECRET: 'phase13-4-refresh-secret-minimum-32-characters-0002',
  JWT_RESTRICTED_SECRET: 'phase13-4-restricted-secret-minimum-32-characters-0003',
  BCRYPT_SALT_ROUNDS: '10',
  RATE_LIMIT_MAX_REQUESTS: '500',
  AUTH_RATE_LIMIT_MAX_REQUESTS: '200',
  MUTATION_RATE_LIMIT_MAX_REQUESTS: '200'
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

describe('Phase 13.4 — Admin & Member Account Management APIs, RBAC & Household Isolation', () => {
  const originals = {};
  let usersById;
  let membershipsById;
  let householdsById;
  let notifications;
  let auditLogs;

  let householdAId;
  let householdBId;
  let adminAUserId;
  let adminAMembershipId;
  let memberAUserId;
  let memberAMembershipId;
  let memberBUserId;
  let memberBMembershipId;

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

  function tokenFor(userId, householdId, membershipId, role, tokenVersion = 0) {
    return signAccessToken(
      { userId, householdId, membershipId, role, tokenVersion },
      testConfig.jwt
    );
  }

  beforeEach(async () => {
    usersById = new Map();
    membershipsById = new Map();
    householdsById = new Map();
    notifications = [];
    auditLogs = [];

    householdAId = new mongoose.Types.ObjectId();
    householdBId = new mongoose.Types.ObjectId();
    adminAUserId = new mongoose.Types.ObjectId();
    adminAMembershipId = new mongoose.Types.ObjectId();
    memberAUserId = new mongoose.Types.ObjectId();
    memberAMembershipId = new mongoose.Types.ObjectId();
    memberBUserId = new mongoose.Types.ObjectId();
    memberBMembershipId = new mongoose.Types.ObjectId();

    const adminHash = await bcrypt.hash('AdminPass123', 10);
    const memberHash = await bcrypt.hash('MemberPass123', 10);

    householdsById.set(String(householdAId), {
      _id: householdAId,
      name: 'Household A',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'HOUSEAAA',
      createdByUserId: adminAUserId
    });
    householdsById.set(String(householdBId), {
      _id: householdBId,
      name: 'Household B',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'HOUSEBBB',
      createdByUserId: memberBUserId
    });

    usersById.set(String(adminAUserId), {
      _id: adminAUserId,
      fullName: 'Arif Admin',
      email: 'admin@householda.org',
      passwordHash: adminHash,
      role: ROLES.ADMIN,
      status: USER_STATUSES.ACTIVE,
      isGlobalActive: true,
      mustChangePassword: false,
      tokenVersion: 0,
      refreshTokens: [],
      phone: '01700000001',
      avatarColorIndex: 0,
      activeHouseholdId: householdAId
    });

    usersById.set(String(memberAUserId), {
      _id: memberAUserId,
      fullName: 'Rahim Member',
      email: 'rahim@householda.org',
      passwordHash: memberHash,
      role: ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
      isGlobalActive: true,
      mustChangePassword: false,
      tokenVersion: 0,
      refreshTokens: [],
      phone: '01700000002',
      avatarColorIndex: 1,
      activeHouseholdId: householdAId
    });

    usersById.set(String(memberBUserId), {
      _id: memberBUserId,
      fullName: 'Karim OtherHouse',
      email: 'karim@householdb.org',
      passwordHash: memberHash,
      role: ROLES.ADMIN,
      status: USER_STATUSES.ACTIVE,
      isGlobalActive: true,
      mustChangePassword: false,
      tokenVersion: 0,
      refreshTokens: [],
      phone: '01700000003',
      avatarColorIndex: 2,
      activeHouseholdId: householdBId
    });

    membershipsById.set(String(adminAMembershipId), {
      _id: adminAMembershipId,
      householdId: householdAId,
      userId: adminAUserId,
      displayName: 'Arif Admin',
      role: ROLES.ADMIN,
      isActive: true,
      joiningDate: '2026-01-01',
      deactivatedDate: '',
      avatarColorIndex: 0,
      totalDepositsPaisa: 500000,
      totalExpenseSharePaisa: 200000,
      currentBalancePaisa: 300000
    });

    membershipsById.set(String(memberAMembershipId), {
      _id: memberAMembershipId,
      householdId: householdAId,
      userId: memberAUserId,
      displayName: 'Rahim Member',
      role: ROLES.MEMBER,
      isActive: true,
      joiningDate: '2026-01-01',
      deactivatedDate: '',
      avatarColorIndex: 1,
      totalDepositsPaisa: 250000,
      totalExpenseSharePaisa: 200000,
      currentBalancePaisa: 50000
    });

    membershipsById.set(String(memberBMembershipId), {
      _id: memberBMembershipId,
      householdId: householdBId,
      userId: memberBUserId,
      displayName: 'Karim OtherHouse',
      role: ROLES.ADMIN,
      isActive: true,
      joiningDate: '2026-01-01',
      deactivatedDate: '',
      avatarColorIndex: 2,
      totalDepositsPaisa: 100000,
      totalExpenseSharePaisa: 0,
      currentBalancePaisa: 100000
    });

    originals.startSession = mongoose.startSession;
    originals.userFindOne = User.findOne;
    originals.userFindById = User.findById;
    originals.userCreate = User.create;
    originals.membershipFind = Membership.find;
    originals.membershipFindOne = Membership.findOne;
    originals.membershipFindById = Membership.findById;
    originals.membershipCreate = Membership.create;
    originals.membershipCountDocuments = Membership.countDocuments;
    originals.householdFindById = Household.findById;
    originals.transactionFind = Transaction.find;
    originals.notificationCreate = Notification.create;
    originals.auditLogCreate = AuditLog.create;

    mongoose.startSession = async () => ({
      async withTransaction(fn) {
        await fn();
      },
      async endSession() {}
    });

    User.findOne = (filter) => {
      const found = Array.from(usersById.values()).find((u) => {
        if (filter.email && u.email !== filter.email) return false;
        if (filter._id?.$ne && String(u._id) === String(filter._id.$ne)) return false;
        return true;
      });
      return makeQuery(found ? wrapDoc(usersById, found) : null);
    };
    User.findById = (id) => {
      const found = usersById.get(String(id));
      return makeQuery(found ? wrapDoc(usersById, found) : null);
    };
    User.create = async (docs) => {
      const created = [];
      for (const raw of docs) {
        const doc = {
          _id: new mongoose.Types.ObjectId(),
          tokenVersion: 0,
          refreshTokens: [],
          ...raw
        };
        usersById.set(String(doc._id), doc);
        created.push(wrapDoc(usersById, doc));
      }
      return created;
    };

    Membership.find = (filter) => {
      const matches = Array.from(membershipsById.values())
        .filter((m) => {
          if (filter.householdId && String(m.householdId) !== String(filter.householdId)) return false;
          if (filter.userId && String(m.userId) !== String(filter.userId)) return false;
          return true;
        })
        .map((m) => {
          const user = usersById.get(String(m.userId));
          const household = householdsById.get(String(m.householdId));
          return {
            ...m,
            userId: user ? { _id: user._id, fullName: user.fullName, email: user.email, phone: user.phone, mustChangePassword: user.mustChangePassword } : m.userId,
            householdId: filter.userId && !filter.householdId ? household : m.householdId
          };
        });
      return makeQuery(matches);
    };

    Membership.findOne = (filter) => {
      const found = Array.from(membershipsById.values()).find((m) => {
        if (filter._id && String(m._id) !== String(filter._id)) return false;
        if (filter.householdId && String(m.householdId) !== String(filter.householdId)) return false;
        if (filter.userId && String(m.userId) !== String(filter.userId)) return false;
        return true;
      });
      if (!found) return makeQuery(null);
      return makeQuery(wrapDoc(membershipsById, found));
    };

    Membership.findById = (id) => {
      const found = membershipsById.get(String(id));
      return makeQuery(found ? wrapDoc(membershipsById, found) : null);
    };

    Membership.create = async (docs) => {
      const created = [];
      for (const raw of docs) {
        const doc = {
          _id: new mongoose.Types.ObjectId(),
          totalDepositsPaisa: 0,
          totalExpenseSharePaisa: 0,
          currentBalancePaisa: 0,
          ...raw
        };
        membershipsById.set(String(doc._id), doc);
        created.push(wrapDoc(membershipsById, doc));
      }
      return created;
    };

    Membership.countDocuments = (filter) => {
      const count = Array.from(membershipsById.values()).filter((m) => {
        if (filter.householdId && String(m.householdId) !== String(filter.householdId)) return false;
        if (filter.role && m.role !== filter.role) return false;
        if (filter.isActive !== undefined && m.isActive !== filter.isActive) return false;
        if (filter._id?.$ne && String(m._id) === String(filter._id.$ne)) return false;
        return true;
      }).length;
      return makeQuery(count);
    };

    Household.findById = (id) => makeQuery(householdsById.get(String(id)) || null);
    Transaction.find = () => makeQuery([]);
    Notification.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      return list.map((n) => {
        const stored = { _id: new mongoose.Types.ObjectId(), eventId: `evt-${notifications.length + 1}`, ...n };
        notifications.push(stored);
        return { ...stored, toObject: () => ({ ...stored }) };
      });
    };
    AuditLog.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      auditLogs.push(...list);
      return list;
    };
  });

  afterEach(() => {
    mongoose.startSession = originals.startSession;
    User.findOne = originals.userFindOne;
    User.findById = originals.userFindById;
    User.create = originals.userCreate;
    Membership.find = originals.membershipFind;
    Membership.findOne = originals.membershipFindOne;
    Membership.findById = originals.membershipFindById;
    Membership.create = originals.membershipCreate;
    Membership.countDocuments = originals.membershipCountDocuments;
    Household.findById = originals.householdFindById;
    Transaction.find = originals.transactionFind;
    Notification.create = originals.notificationCreate;
    AuditLog.create = originals.auditLogCreate;
  });

  it('allows Admin to create, edit, deactivate, reactivate, and reset password of household members without exposing passwords', async () => {
    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);

    // 1. Create member with name, email & initialPassword -> mustChangePassword = true, bcrypt hashed
    const createRes = await request(app)
      .post('/api/v1/members')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Nadia Sultana',
        email: 'nadia@householda.org',
        initialPassword: 'InitialTemp#99'
      });

    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.displayName, 'Nadia Sultana');
    assert.equal(createRes.body.data.email, 'nadia@householda.org');
    assert.equal(createRes.body.data.mustChangePassword, true);
    assert.equal(JSON.stringify(createRes.body).includes('InitialTemp#99'), false);
    assert.equal(JSON.stringify(createRes.body).includes('passwordHash'), false);

    const newMemberId = createRes.body.data.id;
    const newUserId = createRes.body.data.userId;
    const storedNewUser = usersById.get(newUserId);
    assert.equal(storedNewUser.mustChangePassword, true);
    assert.equal(await bcrypt.compare('InitialTemp#99', storedNewUser.passwordHash), true);

    // 2. Edit member info (name & email)
    const editRes = await request(app)
      .patch(`/api/v1/members/${newMemberId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Nadia Rahman',
        email: 'nadia.rahman@householda.org'
      });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.body.data.displayName, 'Nadia Rahman');
    assert.equal(editRes.body.data.email, 'nadia.rahman@householda.org');

    // 3. Deactivate member -> revokes active sessions and blocks member login/access
    const deactivateRes = await request(app)
      .post(`/api/v1/members/${newMemberId}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ effectiveDate: '2026-04-10' });
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateRes.body.data.isActive, false);
    assert.equal(usersById.get(newUserId).tokenVersion, 1);

    // Deactivated member cannot log in
    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'nadia.rahman@householda.org',
      password: 'InitialTemp#99'
    });
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.body.error.code, 'ACCOUNT_DEACTIVATED');

    // 4. Reactivate member
    const reactivateRes = await request(app)
      .post(`/api/v1/members/${newMemberId}/reactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(reactivateRes.status, 200);
    assert.equal(reactivateRes.body.data.isActive, true);

    // 5. Admin resets member password -> bcrypt hash saved, mustChangePassword=true, temporary password NOT returned
    const resetRes = await request(app)
      .post(`/api/v1/members/${memberAMembershipId}/reset-password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ temporaryPassword: 'ResetTemp#2026' });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.body.data.mustChangePassword, true);
    assert.equal(JSON.stringify(resetRes.body).includes('ResetTemp#2026'), false);
    assert.equal(JSON.stringify(resetRes.body).includes('passwordHash'), false);

    const resetUser = usersById.get(String(memberAUserId));
    assert.equal(resetUser.mustChangePassword, true);
    assert.equal(resetUser.tokenVersion, 1);
    assert.equal(await bcrypt.compare('ResetTemp#2026', resetUser.passwordHash), true);

    // Audit trail recorded all actions with zero plaintext passwords
    const actions = auditLogs.map((a) => a.action);
    assert.ok(actions.includes(AUDIT_ACTIONS.MEMBER_CREATED));
    assert.ok(actions.includes(AUDIT_ACTIONS.MEMBER_UPDATED));
    assert.ok(actions.includes(AUDIT_ACTIONS.MEMBER_DEACTIVATED));
    assert.ok(actions.includes(AUDIT_ACTIONS.MEMBER_REACTIVATED));
    assert.ok(actions.includes(AUDIT_ACTIONS.MEMBER_PASSWORD_RESET));
    assert.equal(JSON.stringify(auditLogs).includes('InitialTemp#99'), false);
    assert.equal(JSON.stringify(auditLogs).includes('ResetTemp#2026'), false);
  });

  it('allows Members to view profile, update own name/email, and view household members, while blocking all Admin-only actions and privilege escalation', async () => {
    const memberToken = tokenFor(memberAUserId, householdAId, memberAMembershipId, ROLES.MEMBER);

    // 1. View own profile via GET /api/v1/profile
    const getProfileRes = await request(app)
      .get('/api/v1/profile')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(getProfileRes.status, 200);
    assert.equal(getProfileRes.body.data.email, 'rahim@householda.org');
    assert.equal(getProfileRes.body.data.membership.role, ROLES.MEMBER);
    assert.equal(JSON.stringify(getProfileRes.body).includes('passwordHash'), false);

    // 2. Update own name and email via PATCH /api/v1/profile (attempting to escalate role/householdId must be ignored)
    const updateProfileRes = await request(app)
      .patch('/api/v1/profile')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        name: 'Rahim Updated',
        email: 'rahim.new@householda.org',
        role: ROLES.ADMIN,
        householdId: String(householdBId),
        activeHouseholdId: String(householdBId),
        isActive: false
      });
    assert.equal(updateProfileRes.status, 200);
    assert.equal(updateProfileRes.body.data.fullName, 'Rahim Updated');
    assert.equal(updateProfileRes.body.data.email, 'rahim.new@householda.org');

    // Role and household association MUST remain unchanged
    assert.equal(usersById.get(String(memberAUserId)).role, ROLES.MEMBER);
    assert.equal(String(usersById.get(String(memberAUserId)).activeHouseholdId), String(householdAId));
    assert.equal(membershipsById.get(String(memberAMembershipId)).role, ROLES.MEMBER);

    // Duplicate email rejected with 409
    const dupEmailRes = await request(app)
      .patch('/api/v1/profile')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ email: 'admin@householda.org' });
    assert.equal(dupEmailRes.status, 409);

    // 3. View household members (permitted, scoped to Household A only — zero password hashes)
    const listMembersRes = await request(app)
      .get('/api/v1/members')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(listMembersRes.status, 200);
    assert.equal(listMembersRes.body.data.length, 2);
    assert.equal(listMembersRes.body.data.every((m) => m.householdId === String(householdAId)), true);
    assert.equal(JSON.stringify(listMembersRes.body).includes('passwordHash'), false);

    // 4. Member CANNOT create accounts, edit others, deactivate/reactivate others, or reset passwords (all 403)
    const createAttempt = await request(app)
      .post('/api/v1/members')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ name: 'Rogue User', email: 'rogue@householda.org', initialPassword: 'RoguePass#1' });
    assert.equal(createAttempt.status, 403);

    const editAttempt = await request(app)
      .patch(`/api/v1/members/${adminAMembershipId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ name: 'Hacked Admin', role: ROLES.MEMBER });
    assert.equal(editAttempt.status, 403);

    const deactivateAttempt = await request(app)
      .post(`/api/v1/members/${adminAMembershipId}/deactivate`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({});
    assert.equal(deactivateAttempt.status, 403);

    const reactivateAttempt = await request(app)
      .post(`/api/v1/members/${adminAMembershipId}/reactivate`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({});
    assert.equal(reactivateAttempt.status, 403);

    const resetAttempt = await request(app)
      .post(`/api/v1/members/${adminAMembershipId}/reset-password`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ temporaryPassword: 'HijackPass#1' });
    assert.equal(resetAttempt.status, 403);
  });

  it('strictly enforces household isolation so Admin of Household A cannot view, edit, deactivate, or reset members of Household B', async () => {
    const adminAToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);

    const getOtherRes = await request(app)
      .get(`/api/v1/members/${memberBMembershipId}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    assert.equal(getOtherRes.status, 404);

    const editOtherRes = await request(app)
      .patch(`/api/v1/members/${memberBMembershipId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ name: 'Cross Tenant Tamper' });
    assert.equal(editOtherRes.status, 404);

    const deactivateOtherRes = await request(app)
      .post(`/api/v1/members/${memberBMembershipId}/deactivate`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({});
    assert.equal(deactivateOtherRes.status, 404);

    const resetOtherRes = await request(app)
      .post(`/api/v1/members/${memberBMembershipId}/reset-password`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ temporaryPassword: 'CrossHouse#99' });
    assert.equal(resetOtherRes.status, 404);

    // Household B member remains untouched
    assert.equal(membershipsById.get(String(memberBMembershipId)).displayName, 'Karim OtherHouse');
    assert.equal(membershipsById.get(String(memberBMembershipId)).isActive, true);
    assert.equal(usersById.get(String(memberBUserId)).mustChangePassword, false);
  });
});
