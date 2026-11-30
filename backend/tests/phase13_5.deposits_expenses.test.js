import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';
import {
  AUDIT_ACTIONS,
  ApprovalRequest,
  AuditLog,
  Household,
  Membership,
  Notification,
  ROLES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction,
  USER_STATUSES,
  User
} from '../src/models/index.js';
import { signAccessToken } from '../src/services/token.service.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5065',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_SECRET: 'phase13-5-access-secret-minimum-32-characters-0001',
  JWT_REFRESH_SECRET: 'phase13-5-refresh-secret-minimum-32-characters-0002',
  JWT_RESTRICTED_SECRET: 'phase13-5-restricted-secret-minimum-32-characters-0003',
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
    skip() {
      return this;
    },
    limit() {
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

describe('Phase 13.5 — Deposit & Expense Management APIs, Financial Rules & Idempotency', () => {
  const originals = {};
  let usersById;
  let membershipsById;
  let householdsById;
  let transactionsById;
  let notifications;
  let auditLogs;

  let householdAId;
  let householdBId;
  let adminAUserId;
  let adminAMembershipId;
  let member1UserId;
  let member1MembershipId;
  let member2UserId;
  let member2MembershipId;
  let lateJoinerUserId;
  let lateJoinerMembershipId;
  let otherHouseUserId;
  let otherHouseMembershipId;

  function tokenFor(userId, householdId, membershipId, role) {
    return signAccessToken({ userId, householdId, membershipId, role, tokenVersion: 0 }, testConfig.jwt);
  }

  beforeEach(async () => {
    usersById = new Map();
    membershipsById = new Map();
    householdsById = new Map();
    transactionsById = new Map();
    notifications = [];
    auditLogs = [];

    householdAId = new mongoose.Types.ObjectId();
    householdBId = new mongoose.Types.ObjectId();
    adminAUserId = new mongoose.Types.ObjectId();
    adminAMembershipId = new mongoose.Types.ObjectId();
    member1UserId = new mongoose.Types.ObjectId();
    member1MembershipId = new mongoose.Types.ObjectId();
    member2UserId = new mongoose.Types.ObjectId();
    member2MembershipId = new mongoose.Types.ObjectId();
    lateJoinerUserId = new mongoose.Types.ObjectId();
    lateJoinerMembershipId = new mongoose.Types.ObjectId();
    otherHouseUserId = new mongoose.Types.ObjectId();
    otherHouseMembershipId = new mongoose.Types.ObjectId();

    const hash = await bcrypt.hash('Pass1234', 10);

    householdsById.set(String(householdAId), {
      _id: householdAId,
      name: 'Dhaka Residence',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'DHAKA123',
      createdByUserId: adminAUserId
    });
    householdsById.set(String(householdBId), {
      _id: householdBId,
      name: 'Chittagong Villa',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'CTG12345',
      createdByUserId: otherHouseUserId
    });

    const seedUser = (id, name, email, role, hid) => {
      usersById.set(String(id), {
        _id: id,
        fullName: name,
        email,
        passwordHash: hash,
        role,
        status: USER_STATUSES.ACTIVE,
        isGlobalActive: true,
        mustChangePassword: false,
        tokenVersion: 0,
        activeHouseholdId: hid
      });
    };

    seedUser(adminAUserId, 'Arif Admin', 'arif@dhaka.org', ROLES.ADMIN, householdAId);
    seedUser(member1UserId, 'Rahim Member', 'rahim@dhaka.org', ROLES.MEMBER, householdAId);
    seedUser(member2UserId, 'Karim Member', 'karim@dhaka.org', ROLES.MEMBER, householdAId);
    seedUser(lateJoinerUserId, 'Nadia Late', 'nadia@dhaka.org', ROLES.MEMBER, householdAId);
    seedUser(otherHouseUserId, 'Other Admin', 'other@ctg.org', ROLES.ADMIN, householdBId);

    const seedMember = (id, hid, uid, name, role, joiningDate, balance = 0) => {
      membershipsById.set(String(id), {
        _id: id,
        householdId: hid,
        userId: uid,
        displayName: name,
        role,
        isActive: true,
        joiningDate,
        deactivatedDate: '',
        avatarColorIndex: 0,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        currentBalancePaisa: balance
      });
    };

    seedMember(adminAMembershipId, householdAId, adminAUserId, 'Arif Admin', ROLES.ADMIN, '2026-01-01');
    seedMember(member1MembershipId, householdAId, member1UserId, 'Rahim Member', ROLES.MEMBER, '2026-01-01', -25000);
    seedMember(member2MembershipId, householdAId, member2UserId, 'Karim Member', ROLES.MEMBER, '2026-01-01');
    // Joined AFTER 2026-03-15 — must NOT share expenses dated 2026-03-10!
    seedMember(lateJoinerMembershipId, householdAId, lateJoinerUserId, 'Nadia Late', ROLES.MEMBER, '2026-03-20');
    seedMember(otherHouseMembershipId, householdBId, otherHouseUserId, 'Other Admin', ROLES.ADMIN, '2026-01-01');

    originals.startSession = mongoose.startSession;
    originals.userFindById = User.findById;
    originals.householdFindById = Household.findById;
    originals.membershipFind = Membership.find;
    originals.membershipFindOne = Membership.findOne;
    originals.membershipBulkWrite = Membership.bulkWrite;
    originals.txFindOne = Transaction.findOne;
    originals.txFind = Transaction.find;
    originals.txCountDocuments = Transaction.countDocuments;
    originals.txCreate = Transaction.create;
    originals.approvalFind = ApprovalRequest.find;
    originals.notificationCreate = Notification.create;
    originals.auditLogCreate = AuditLog.create;

    mongoose.startSession = async () => ({
      async withTransaction(fn) {
        await fn();
      },
      async endSession() {}
    });

    User.findById = (id) => makeQuery(usersById.get(String(id)) || null);
    Household.findById = (id) => makeQuery(householdsById.get(String(id)) || null);

    Membership.find = (filter) => {
      const list = Array.from(membershipsById.values()).filter(
        (m) => !filter.householdId || String(m.householdId) === String(filter.householdId)
      );
      return makeQuery(list);
    };
    Membership.findOne = (filter) => {
      const found = Array.from(membershipsById.values()).find((m) => {
        if (filter._id && String(m._id) !== String(filter._id)) return false;
        if (filter.householdId && String(m.householdId) !== String(filter.householdId)) return false;
        if (filter.userId && String(m.userId) !== String(filter.userId)) return false;
        return true;
      });
      return makeQuery(found || null);
    };
    Membership.bulkWrite = async (ops) => {
      for (const op of ops) {
        const id = String(op.updateOne.filter._id);
        const existing = membershipsById.get(id);
        if (existing) {
          Object.assign(existing, op.updateOne.update.$set);
        }
      }
      return { modifiedCount: ops.length };
    };

    Transaction.findOne = (filter) => {
      const found = Array.from(transactionsById.values()).find((tx) => {
        if (filter._id && String(tx._id) !== String(filter._id)) return false;
        if (filter.householdId && String(tx.householdId) !== String(filter.householdId)) return false;
        if (filter.idempotencyKey && tx.idempotencyKey !== filter.idempotencyKey) return false;
        return true;
      });
      return makeQuery(found || null);
    };
    Transaction.find = (filter) => {
      const list = Array.from(transactionsById.values()).filter((tx) => {
        if (filter.householdId && String(tx.householdId) !== String(filter.householdId)) return false;
        if (filter.type && tx.type !== filter.type) return false;
        if (filter.status && tx.status !== filter.status) return false;
        if (filter.yearMonth && tx.yearMonth !== filter.yearMonth) return false;
        return true;
      });
      return makeQuery(list);
    };
    Transaction.countDocuments = (filter) => {
      const list = Array.from(transactionsById.values()).filter((tx) => {
        if (filter.householdId && String(tx.householdId) !== String(filter.householdId)) return false;
        if (filter.type && tx.type !== filter.type) return false;
        if (filter.status && tx.status !== filter.status) return false;
        if (filter.yearMonth && tx.yearMonth !== filter.yearMonth) return false;
        return true;
      });
      return makeQuery(list.length);
    };
    Transaction.create = async (docs) => {
      const created = [];
      for (const raw of docs) {
        // Validate against real Mongoose schema!
        const doc = new Transaction(raw);
        await doc.validate();
        const plain = doc.toObject();
        if (plain.idempotencyKey) {
          const dup = Array.from(transactionsById.values()).find(
            (t) => String(t.householdId) === String(plain.householdId) && t.idempotencyKey === plain.idempotencyKey
          );
          if (dup) {
            const err = new Error('E11000 duplicate key');
            err.code = 11000;
            throw err;
          }
        }
        transactionsById.set(String(plain._id), plain);
        created.push({ ...plain, toObject: () => ({ ...plain }) });
      }
      return created;
    };

    ApprovalRequest.find = () => makeQuery([]);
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
    User.findById = originals.userFindById;
    Household.findById = originals.householdFindById;
    Membership.find = originals.membershipFind;
    Membership.findOne = originals.membershipFindOne;
    Membership.bulkWrite = originals.membershipBulkWrite;
    Transaction.findOne = originals.txFindOne;
    Transaction.find = originals.txFind;
    Transaction.countDocuments = originals.txCountDocuments;
    Transaction.create = originals.txCreate;
    ApprovalRequest.find = originals.approvalFind;
    Notification.create = originals.notificationCreate;
    AuditLog.create = originals.auditLogCreate;
  });

  it('allows only Admin to add deposits, auto-assigns Created By, updates member balance atomically, and blocks Members with 403', async () => {
    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);
    const memberToken = tokenFor(member1UserId, householdAId, member1MembershipId, ROLES.MEMBER);

    // Non-admin member CANNOT create deposit
    const memberAttempt = await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        memberId: String(member1MembershipId),
        amountPaisa: 100000,
        date: '2026-03-05',
        description: 'Unauthorized self-deposit'
      });
    assert.equal(memberAttempt.status, 403);

    // Admin adds deposit for Rahim (spoofed createdBy fields in body MUST be ignored)
    const depositRes = await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'dep-key-20260305-001')
      .send({
        memberId: String(member1MembershipId),
        amountPaisa: 100000,
        date: '2026-03-05',
        description: 'March house fund contribution',
        createdByUserId: String(member1UserId),
        createdByMemberId: String(member1MembershipId)
      });

    assert.equal(depositRes.status, 201);
    assert.equal(depositRes.body.data.type, TRANSACTION_TYPES.DEPOSIT);
    assert.equal(depositRes.body.data.amountPaisa, 100000);
    assert.equal(depositRes.body.data.targetMemberId, String(member1MembershipId));
    assert.equal(depositRes.body.data.createdByUserId, String(adminAUserId));
    assert.equal(depositRes.body.data.createdByMemberId, String(adminAMembershipId));
    assert.equal(depositRes.body.data.createdByName, 'Arif Admin');

    // Member 1's materialized balance increased to +100000 paisa
    assert.equal(membershipsById.get(String(member1MembershipId)).totalDepositsPaisa, 100000);
    assert.equal(membershipsById.get(String(member1MembershipId)).currentBalancePaisa, 100000);

    // Duplicate deposit retry with same Idempotency-Key returns 200 without double-crediting
    const duplicateRetry = await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'dep-key-20260305-001')
      .send({
        memberId: String(member1MembershipId),
        amountPaisa: 100000,
        date: '2026-03-05',
        description: 'March house fund contribution'
      });
    assert.equal(duplicateRetry.status, 200);
    assert.equal(duplicateRetry.body.data._id, depositRes.body.data._id);
    assert.equal(membershipsById.get(String(member1MembershipId)).totalDepositsPaisa, 100000);

    // Retrieval via GET /api/v1/transactions/deposits
    const listDepositsRes = await request(app)
      .get('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(listDepositsRes.status, 200);
    assert.equal(listDepositsRes.body.data.length, 1);

    // Audit log captured DEPOSIT_CREATED
    assert.equal(auditLogs.some((a) => a.action === AUDIT_ACTIONS.DEPOSIT_CREATED), true);
  });

  it('allows active Member to create expense, preserves Paid By vs Created By, credits Paid By full amount separately from Admin Deposits, splits equally across eligible snapshot, and ignores client-supplied shares', async () => {
    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);
    const member1Token = tokenFor(member1UserId, householdAId, member1MembershipId, ROLES.MEMBER);

    // Seed initial deposit of ৳500 (50000 paisa) for Karim (member2)
    await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetMemberId: String(member2MembershipId),
        amountPaisa: 50000,
        effectiveDate: '2026-03-01'
      });

    // Rahim (member1, even with 0/negative balance!) logs an expense paid physically by Karim (member2)
    // Date is 2026-03-10 -> ONLY Arif, Rahim, Karim are eligible (Nadia joined 2026-03-20!)
    // Amount is 10001 paisa (৳100.01) -> exact integer split: 3334 + 3334 + 3333 = 10001
    // Client attempts to spoof `shares` and `createdByMemberId` -> backend MUST ignore them!
    const expenseRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${member1Token}`)
      .set('Idempotency-Key', 'exp-key-20260310-001')
      .send({
        title: 'Weekly Groceries',
        amountPaisa: 10001,
        effectiveDate: '2026-03-10',
        description: 'Vegetables and rice',
        paidByMemberId: String(member2MembershipId),
        createdByMemberId: String(adminAMembershipId),
        shares: [{ memberId: String(member2MembershipId), sharePaisa: 10001 }]
      });

    assert.equal(expenseRes.status, 201);
    const tx = expenseRes.body.data;
    assert.equal(tx.type, TRANSACTION_TYPES.EXPENSE);
    assert.equal(tx.title, 'Weekly Groceries');
    assert.equal(tx.amountPaisa, 10001);
    assert.equal(tx.payerCreditPaisa, 10001);
    // Paid By is Karim, Created By is Rahim (authenticated user)
    assert.equal(tx.paidByMemberId, String(member2MembershipId));
    assert.equal(tx.paidByName, 'Karim Member');
    assert.equal(tx.createdByUserId, String(member1UserId));
    assert.equal(tx.createdByMemberId, String(member1MembershipId));
    assert.equal(tx.createdByName, 'Rahim Member');

    // Historical eligible snapshot has strictly 3 members (Nadia excluded!)
    assert.equal(tx.eligibleMemberIds.length, 3);
    assert.equal(tx.eligibleMemberIds.includes(String(lateJoinerMembershipId)), false);
    assert.equal(tx.shares.length, 3);

    // Exact integer paisa conservation (zero drift)
    const shareSum = tx.shares.reduce((sum, s) => sum + s.sharePaisa, 0);
    assert.equal(shareSum, 10001);
    const shareAmounts = tx.shares.map((s) => s.sharePaisa).sort((a, b) => b - a);
    assert.deepEqual(shareAmounts, [3334, 3334, 3333]);

    // Paid By (Karim) receives full Expense Payer Credit (+10001, distinct from Admin Deposit 50000) minus own share!
    const karimShare = tx.shares.find((s) => s.memberId === String(member2MembershipId)).sharePaisa;
    const karimMember = membershipsById.get(String(member2MembershipId));
    assert.equal(karimMember.totalDepositsPaisa, 50000);
    assert.equal(karimMember.totalExpensePayerCreditPaisa, 10001);
    assert.equal(karimMember.totalExpenseSharePaisa, karimShare);
    assert.equal(karimMember.currentBalancePaisa, 50000 + 10001 - karimShare);

    // Rahim (0 deposit, creator NOT payer) receives 0 credit and now has a negative balance (-rahimShare)
    const rahimShare = tx.shares.find((s) => s.memberId === String(member1MembershipId)).sharePaisa;
    assert.equal(membershipsById.get(String(member1MembershipId)).totalExpensePayerCreditPaisa, 0);
    assert.equal(membershipsById.get(String(member1MembershipId)).currentBalancePaisa, -rahimShare);

    // Nadia (joined 2026-03-20) still has 0 expense share
    assert.equal(membershipsById.get(String(lateJoinerMembershipId)).totalExpenseSharePaisa, 0);

    // Duplicate expense retry does NOT double-charge
    const dupExpenseRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${member1Token}`)
      .set('Idempotency-Key', 'exp-key-20260310-001')
      .send({
        title: 'Weekly Groceries',
        amountPaisa: 10001,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(member2MembershipId)
      });
    assert.equal(dupExpenseRes.status, 200);
    assert.equal(membershipsById.get(String(member2MembershipId)).totalExpenseSharePaisa, karimShare);

    // Retrieval via GET /api/v1/transactions/expenses and GET /api/v1/transactions/:id
    const listExpRes = await request(app)
      .get('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(listExpRes.status, 200);
    assert.equal(listExpRes.body.data.length, 1);

    const detailRes = await request(app)
      .get(`/api/v1/transactions/${tx._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.transaction.shares.length, 3);

    // Audit log captured EXPENSE_CREATED
    assert.equal(auditLogs.some((a) => a.action === AUDIT_ACTIONS.EXPENSE_CREATED), true);
  });

  it('rejects non-integer amounts, enforces cross-household isolation, and blocks direct edit/delete bypasses', async () => {
    const adminAToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);
    const otherHouseToken = tokenFor(otherHouseUserId, householdBId, otherHouseMembershipId, ROLES.ADMIN);

    // Rejects floating-point & zero amounts
    const floatRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        title: 'Bad Float',
        amountPaisa: 125.5,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(adminAMembershipId)
      });
    assert.equal(floatRes.status, 400);

    const zeroRes = await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        targetMemberId: String(member1MembershipId),
        amountPaisa: 0,
        effectiveDate: '2026-03-10'
      });
    assert.equal(zeroRes.status, 400);

    // Cross-household deposit / paidBy rejected with 404
    const crossDeposit = await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        targetMemberId: String(otherHouseMembershipId),
        amountPaisa: 50000,
        effectiveDate: '2026-03-10'
      });
    assert.equal(crossDeposit.status, 404);

    const crossPaidBy = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        title: 'Cross-house test',
        amountPaisa: 3000,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(otherHouseMembershipId)
      });
    assert.equal(crossPaidBy.status, 404);

    // Create valid expense in Household A, confirm Household B cannot view it (404)
    const created = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        title: 'Internet Bill',
        amountPaisa: 9000,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(adminAMembershipId)
      });
    assert.equal(created.status, 201);
    const txId = created.body.data._id;

    const crossView = await request(app)
      .get(`/api/v1/transactions/${txId}`)
      .set('Authorization', `Bearer ${otherHouseToken}`);
    assert.equal(crossView.status, 404);

    // Direct edit / hard delete bypasses do NOT exist (must use Peer Approval workflow)
    const directPatch = await request(app)
      .patch(`/api/v1/transactions/${txId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ amountPaisa: 100 });
    assert.equal(directPatch.status, 404);

    const directDelete = await request(app)
      .delete(`/api/v1/transactions/${txId}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    assert.equal(directDelete.status, 404);
  });
});
