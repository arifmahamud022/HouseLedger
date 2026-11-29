import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import {
  AUDIT_ACTIONS,
  ApprovalRequest,
  AuditLog,
  Household,
  Membership,
  NOTIFICATION_TYPES,
  Notification,
  REQUEST_STATUSES,
  REQUEST_TYPES,
  ROLES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction,
  USER_STATUSES,
  User
} from '../src/models/index.js';
import {
  bootstrapInitialAdmin,
  bootstrapInitialAdminFromEnv
} from '../src/scripts/bootstrapAdmin.js';

const oid = () => new mongoose.Types.ObjectId();

function makeLeanQuery(result) {
  return {
    select() {
      return this;
    },
    lean() {
      return Promise.resolve(result);
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    }
  };
}

describe('Phase 13.2 — Mongoose Models, Indexes & Financial/Security Invariants', () => {
  it('enforces bcrypt-only passwordHash on User, defaults mustChangePassword=true, and strips secrets from JSON/Object', async () => {
    // Rejects plain-text password
    const plainTextUser = new User({
      name: 'Rahim Uddin',
      email: 'rahim@example.com',
      passwordHash: 'PlainTextPassword123!'
    });
    await assert.rejects(() => plainTextUser.validate(), /valid bcrypt hash/);

    // Hashes properly with User.hashPassword and verifies with comparePassword
    const hash = await User.hashPassword('TempPass#2026', 10);
    const householdId = oid();
    const member = new User({
      name: 'Rahim Uddin',
      email: 'RAHIM@EXAMPLE.COM',
      passwordHash: hash,
      householdId
    });
    await member.validate();

    assert.equal(member.fullName, 'Rahim Uddin');
    assert.equal(member.name, 'Rahim Uddin');
    assert.equal(member.email, 'rahim@example.com');
    assert.equal(member.role, ROLES.MEMBER);
    assert.equal(String(member.activeHouseholdId), String(householdId));
    assert.equal(String(member.householdId), String(householdId));
    assert.equal(member.status, USER_STATUSES.ACTIVE);
    assert.equal(member.isGlobalActive, true);
    assert.equal(member.mustChangePassword, true);
    assert.equal(member.lastLoginAt, null);

    assert.equal(await member.comparePassword('TempPass#2026'), true);
    assert.equal(await member.comparePassword('WrongPass#999'), false);

    // Secrets stripped in both toJSON and toObject
    const json = member.toJSON();
    const obj = member.toObject();
    assert.equal(json.passwordHash, undefined);
    assert.equal(json.refreshTokens, undefined);
    assert.equal(obj.passwordHash, undefined);
    assert.equal(obj.refreshTokens, undefined);

    // Syncs status <-> isGlobalActive
    member.status = USER_STATUSES.INACTIVE;
    await member.validate();
    assert.equal(member.isGlobalActive, false);
  });

  it('enforces safe integer paisa amounts, unique member shares, and deposit constraints on Transaction', async () => {
    const householdId = oid();
    const m1 = oid();
    const m2 = oid();
    const u1 = oid();
    const u2 = oid();

    // Rejects floating-point currency values
    const floatTx = new Transaction({
      householdId,
      type: TRANSACTION_TYPES.DEPOSIT,
      title: 'Monthly Pool',
      amountPaisa: 100.5,
      effectiveDate: '2026-04-01',
      targetMemberId: m1,
      targetMemberName: 'Arif',
      createdByUserId: u1,
      createdByMemberId: m1,
      createdByName: 'Arif'
    });
    await assert.rejects(() => floatTx.validate(), /integer value in paisa/);

    // Rejects duplicate memberId inside expense shares snapshot
    const duplicateShareTx = new Transaction({
      householdId,
      type: TRANSACTION_TYPES.EXPENSE,
      title: 'Utility Bill',
      amountPaisa: 20000,
      effectiveDate: '2026-04-02',
      paidByMemberId: m1,
      paidByName: 'Arif',
      createdByUserId: u1,
      createdByMemberId: m1,
      createdByName: 'Arif',
      eligibleMemberIds: [m1, m2],
      shares: [
        { memberId: m1, userId: u1, memberName: 'Arif', sharePaisa: 10000 },
        { memberId: m1, userId: u1, memberName: 'Arif', sharePaisa: 10000 }
      ]
    });
    await assert.rejects(() => duplicateShareTx.validate(), /Duplicate memberId/);

    // Rejects shares attached to a DEPOSIT
    const depositWithShares = new Transaction({
      householdId,
      type: TRANSACTION_TYPES.DEPOSIT,
      title: 'Deposit',
      amountPaisa: 50000,
      effectiveDate: '2026-04-03',
      targetMemberId: m1,
      targetMemberName: 'Arif',
      createdByUserId: u1,
      createdByMemberId: m1,
      createdByName: 'Arif',
      shares: [{ memberId: m1, userId: u1, memberName: 'Arif', sharePaisa: 50000 }]
    });
    await assert.rejects(() => depositWithShares.validate(), /cannot include expense split shares/);

    // Valid expense derives yearMonth and preserves exact integer split snapshot
    const validExpense = new Transaction({
      householdId,
      type: TRANSACTION_TYPES.EXPENSE,
      status: TRANSACTION_STATUSES.ACTIVE,
      title: 'Groceries',
      amountPaisa: 10001,
      effectiveDate: '2026-04-15',
      paidByMemberId: m1,
      paidByName: 'Arif',
      createdByUserId: u1,
      createdByMemberId: m1,
      createdByName: 'Arif',
      eligibleMemberIds: [m1, m2],
      shares: [
        { memberId: m1, userId: u1, memberName: 'Arif', sharePaisa: 5001 },
        { memberId: m2, userId: u2, memberName: 'Rahim', sharePaisa: 5000 }
      ],
      idempotencyKey: 'exp-2026-04-15-001'
    });
    await validExpense.validate();
    assert.equal(validExpense.yearMonth, '2026-04');
  });

  it('validates Notification and append-only AuditLog schemas and enforces AuditLog immutability', async () => {
    const householdId = oid();
    const actorUserId = oid();
    const refId = oid();

    const notification = new Notification({
      householdId,
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'New Expense Logged',
      message: 'Arif logged Groceries for ৳100.01',
      actorUserId,
      actorName: 'Arif',
      referenceType: 'TRANSACTION',
      referenceId: refId
    });
    await notification.validate();
    assert.ok(notification.eventId.length >= 16);

    const audit = new AuditLog({
      householdId,
      action: AUDIT_ACTIONS.HOUSEHOLD_CREATED,
      actorUserId,
      actorName: 'Arif',
      targetType: 'HOUSEHOLD',
      targetId: householdId,
      summary: 'Initial household created'
    });
    await audit.validate();

    // Verify immutability middleware rejects updates/deletes before touching DB
    await assert.rejects(() => AuditLog.updateOne({ _id: audit._id }, { summary: 'Tampered' }), /append-only/);
    await assert.rejects(() => AuditLog.deleteOne({ _id: audit._id }), /append-only/);
  });

  it('defines household-scoped compound indexes and unique constraints across all 7 models', () => {
    const hasIndex = (schema, expectedKeySubset, expectedOptions = {}) => {
      return schema.indexes().some(([fields, options]) => {
        const keysMatch = Object.entries(expectedKeySubset).every(([k, v]) => fields[k] === v);
        const optsMatch = Object.entries(expectedOptions).every(([k, v]) => options[k] === v);
        return keysMatch && optsMatch;
      });
    };

    // Household unique inviteCode
    assert.equal(Household.schema.path('inviteCode').options.unique, true);

    // User unique email + household/status compound index
    assert.equal(User.schema.path('email').options.unique, true);
    assert.equal(hasIndex(User.schema, { activeHouseholdId: 1, status: 1 }), true);

    // Membership unique (householdId, userId)
    assert.equal(hasIndex(Membership.schema, { householdId: 1, userId: 1 }, { unique: true }), true);

    // Transaction idempotency unique partial index + household ledger indexes
    assert.equal(hasIndex(Transaction.schema, { householdId: 1, idempotencyKey: 1 }, { unique: true }), true);
    assert.equal(hasIndex(Transaction.schema, { householdId: 1, yearMonth: 1, status: 1 }), true);
    assert.equal(hasIndex(Transaction.schema, { householdId: 1, 'shares.memberId': 1, status: 1 }), true);

    // ApprovalRequest single-PENDING-per-transaction unique partial index
    assert.equal(
      hasIndex(ApprovalRequest.schema, { householdId: 1, transactionId: 1 }, { unique: true }),
      true
    );
    assert.equal(hasIndex(ApprovalRequest.schema, { householdId: 1, status: 1, createdAt: -1 }), true);

    // Notification unique eventId + household feed index
    assert.equal(Notification.schema.path('eventId').options.unique, true);
    assert.equal(hasIndex(Notification.schema, { householdId: 1, createdAt: -1 }), true);

    // AuditLog household chronological + target indexes
    assert.equal(hasIndex(AuditLog.schema, { householdId: 1, createdAt: -1 }), true);
    assert.equal(hasIndex(AuditLog.schema, { householdId: 1, targetId: 1, createdAt: -1 }), true);
  });
});

describe('Phase 13.2 — One-Time Initial Admin Bootstrap', () => {
  const originals = {};
  let users;
  let households;
  let memberships;
  let auditLogs;
  let loggedEntries;

  const silentLogger = {
    info(payload, msg) {
      loggedEntries.push({ level: 'info', payload, msg });
    },
    warn(payload, msg) {
      loggedEntries.push({ level: 'warn', payload, msg });
    },
    error(payload, msg) {
      loggedEntries.push({ level: 'error', payload, msg });
    }
  };

  beforeEach(() => {
    users = [];
    households = [];
    memberships = [];
    auditLogs = [];
    loggedEntries = [];

    originals.membershipFindOne = Membership.findOne;
    originals.membershipCreate = Membership.create;
    originals.userFindOne = User.findOne;
    originals.userCreate = User.create;
    originals.householdCreate = Household.create;
    originals.auditLogCreate = AuditLog.create;

    Membership.findOne = (filter) => {
      const found = memberships.find((m) => (!filter.role || m.role === filter.role)) || null;
      return makeLeanQuery(found);
    };

    User.findOne = (filter) => {
      const found = users.find((u) => (!filter.email || u.email === filter.email)) || null;
      return makeLeanQuery(found);
    };

    User.create = async (docs) => {
      const created = [];
      for (const raw of docs) {
        const doc = new User(raw);
        await doc.validate();
        const stored = {
          ...doc.toObject({ transform: false }),
          async save() {
            const idx = users.findIndex((u) => String(u._id) === String(this._id));
            if (idx >= 0) users[idx] = { ...this };
            return this;
          }
        };
        users.push(stored);
        created.push(stored);
      }
      return created;
    };

    Household.create = async (docs) => {
      const created = [];
      for (const raw of docs) {
        const doc = new Household(raw);
        await doc.validate();
        const stored = doc.toObject();
        households.push(stored);
        created.push(stored);
      }
      return created;
    };

    Membership.create = async (docs) => {
      const created = [];
      for (const raw of docs) {
        const doc = new Membership(raw);
        await doc.validate();
        const stored = doc.toObject();
        memberships.push(stored);
        created.push(stored);
      }
      return created;
    };

    AuditLog.create = async (docs) => {
      const created = [];
      for (const raw of docs) {
        const doc = new AuditLog(raw);
        await doc.validate();
        const stored = doc.toObject();
        auditLogs.push(stored);
        created.push(stored);
      }
      return created;
    };
  });

  afterEach(() => {
    Membership.findOne = originals.membershipFindOne;
    Membership.create = originals.membershipCreate;
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
    Household.create = originals.householdCreate;
    AuditLog.create = originals.auditLogCreate;
  });

  const passthroughTx = async (work) => work(null);

  it('creates initial Admin + Household once with bcrypt hash, mustChangePassword=false, and zero leaked credentials', async () => {
    const secretPassword = 'InitialAdmin#Secret2026!';
    const result = await bootstrapInitialAdmin({
      householdName: 'Dhaka Home',
      adminName: 'Arif Mahamud',
      adminEmail: 'Admin@DhakaHome.org',
      adminPassword: secretPassword,
      saltRounds: 10,
      log: silentLogger,
      runTx: passthroughTx
    });

    assert.equal(result.created, true);
    assert.equal(result.mustChangePassword, false);
    assert.equal(users.length, 1);
    assert.equal(households.length, 1);
    assert.equal(memberships.length, 1);
    assert.equal(auditLogs.length, 1);

    const adminUser = users[0];
    assert.equal(adminUser.email, 'admin@dhakahome.org');
    assert.equal(adminUser.role, ROLES.ADMIN);
    assert.equal(adminUser.status, USER_STATUSES.ACTIVE);
    assert.equal(adminUser.mustChangePassword, false);
    assert.notEqual(adminUser.passwordHash, secretPassword);
    assert.match(adminUser.passwordHash, /^\$2[aby]\$10\$/);
    assert.equal(String(adminUser.activeHouseholdId), String(households[0]._id));

    assert.equal(memberships[0].role, ROLES.ADMIN);
    assert.equal(String(memberships[0].householdId), String(households[0]._id));
    assert.equal(auditLogs[0].action, AUDIT_ACTIONS.HOUSEHOLD_CREATED);

    // Ensure initial Admin password, hash, and email are NEVER leaked in return value or logs
    const serializedResult = JSON.stringify(result);
    const serializedLogs = JSON.stringify(loggedEntries);
    assert.equal(serializedResult.includes(secretPassword), false);
    assert.equal(serializedResult.includes(adminUser.passwordHash), false);
    assert.equal(serializedLogs.includes(secretPassword), false);
    assert.equal(serializedLogs.includes(adminUser.passwordHash), false);
    assert.equal(serializedLogs.includes('admin@dhakahome.org'), false);
  });

  it('prevents duplicate Admin creation across simulated server restarts even if env email changes', async () => {
    const first = await bootstrapInitialAdmin({
      householdName: 'Dhaka Home',
      adminName: 'Arif Mahamud',
      adminEmail: 'admin1@example.com',
      adminPassword: 'StrongPassword#1',
      saltRounds: 10,
      log: silentLogger,
      runTx: passthroughTx
    });
    assert.equal(first.created, true);

    // Simulate server restart with identical env vars
    const restartSame = await bootstrapInitialAdmin({
      householdName: 'Dhaka Home',
      adminName: 'Arif Mahamud',
      adminEmail: 'admin1@example.com',
      adminPassword: 'StrongPassword#1',
      saltRounds: 10,
      log: silentLogger,
      runTx: passthroughTx
    });
    assert.equal(restartSame.created, false);
    assert.equal(restartSame.reason, 'ADMIN_ALREADY_EXISTS');

    // Simulate server restart with different INITIAL_ADMIN_EMAIL
    const restartDifferent = await bootstrapInitialAdmin({
      householdName: 'Second Home',
      adminName: 'Another Admin',
      adminEmail: 'admin2@example.com',
      adminPassword: 'StrongPassword#2',
      saltRounds: 10,
      log: silentLogger,
      runTx: passthroughTx
    });
    assert.equal(restartDifferent.created, false);
    assert.equal(restartDifferent.reason, 'ADMIN_ALREADY_EXISTS');

    // Still strictly 1 User, 1 Household, 1 Admin Membership
    assert.equal(users.length, 1);
    assert.equal(households.length, 1);
    assert.equal(memberships.length, 1);
  });

  it('supports optional deliberate password rotation flag and validates missing/weak bootstrap env vars', async () => {
    await assert.rejects(
      () =>
        bootstrapInitialAdmin({
          householdName: 'Dhaka Home',
          adminName: 'Arif',
          adminEmail: 'admin@example.com',
          adminPassword: 'short',
          saltRounds: 10,
          log: silentLogger,
          runTx: passthroughTx
        }),
      /at least 8 characters/
    );

    const noEnvResult = await bootstrapInitialAdminFromEnv({ bcryptSaltRounds: 10 }, silentLogger, {});
    assert.equal(noEnvResult.created, false);
    assert.equal(noEnvResult.reason, 'NOT_CONFIGURED');

    const rotated = await bootstrapInitialAdmin({
      householdName: 'Dhaka Home',
      adminName: 'Arif Mahamud',
      adminEmail: 'admin@example.com',
      adminPassword: 'RotateMe#2026',
      saltRounds: 10,
      forcePasswordRotation: true,
      log: silentLogger,
      runTx: passthroughTx
    });
    assert.equal(rotated.created, true);
    assert.equal(rotated.mustChangePassword, true);
    assert.equal(users[0].mustChangePassword, true);
  });
});
