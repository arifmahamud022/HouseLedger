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
  REQUEST_STATUSES,
  REQUEST_TYPES,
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
  PORT: '5067',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_SECRET: 'phase13-7-access-secret-minimum-32-characters-0001',
  JWT_REFRESH_SECRET: 'phase13-7-refresh-secret-minimum-32-characters-0002',
  JWT_RESTRICTED_SECRET: 'phase13-7-restricted-secret-minimum-32-characters-0003',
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
        return Promise.resolve(result.map((item) => (typeof item.toObject === 'function' ? item.toObject() : { ...item })));
      }
      return Promise.resolve(typeof result.toObject === 'function' ? result.toObject() : { ...result });
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    }
  };
}

function wrapDoc(plain, store) {
  if (!plain) return null;
  const doc = {
    ...plain,
    toObject() {
      const { toObject: _to, save: _sv, ...rest } = this;
      return JSON.parse(JSON.stringify(rest));
    },
    async save() {
      const { toObject: _to, save: _sv, ...rest } = this;
      store.set(String(rest._id), { ...rest, updatedAt: new Date() });
      return this;
    }
  };
  return doc;
}

describe('Phase 13.7 — Transaction Edit & Delete Approval Workflow', () => {
  const originals = {};
  let usersById;
  let membershipsById;
  let householdsById;
  let transactionsById;
  let approvalRequestsById;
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
  let member3UserId;
  let member3MembershipId;
  let lateJoinerUserId;
  let lateJoinerMembershipId;
  let otherHouseUserId;
  let otherHouseMembershipId;

  function tokenFor(userId, householdId, membershipId, role) {
    return signAccessToken({ userId, householdId, membershipId, role, tokenVersion: 0 }, testConfig.jwt);
  }

  function seedTransaction(overrides) {
    const id = overrides._id || new mongoose.Types.ObjectId();
    const record = {
      _id: id,
      householdId: householdAId,
      type: TRANSACTION_TYPES.EXPENSE,
      status: TRANSACTION_STATUSES.ACTIVE,
      title: 'Weekly Groceries',
      description: 'Market run',
      amountPaisa: 300000, // ৳3,000
      effectiveDate: '2026-03-10',
      yearMonth: '2026-03',
      paidByMemberId: member1MembershipId,
      paidByName: 'Rahim Member',
      targetMemberId: null,
      targetMemberName: '',
      createdByUserId: member1UserId,
      createdByMemberId: member1MembershipId,
      createdByName: 'Rahim Member',
      eligibleMemberIds: [adminAMembershipId, member1MembershipId, member2MembershipId],
      shares: [
        { memberId: adminAMembershipId, userId: adminAUserId, memberName: 'Arif Admin', sharePaisa: 100000 },
        { memberId: member1MembershipId, userId: member1UserId, memberName: 'Rahim Member', sharePaisa: 100000 },
        { memberId: member2MembershipId, userId: member2UserId, memberName: 'Karim Member', sharePaisa: 100000 }
      ],
      revisionCount: 0,
      lastApprovalRequestId: null,
      reversedAt: null,
      reversedByRequestId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides
    };
    transactionsById.set(String(id), record);
    return record;
  }

  function seedDeposit(targetMemberId, targetMemberName, amountPaisa, effectiveDate = '2026-03-01') {
    const id = new mongoose.Types.ObjectId();
    const record = {
      _id: id,
      householdId: householdAId,
      type: TRANSACTION_TYPES.DEPOSIT,
      status: TRANSACTION_STATUSES.ACTIVE,
      title: 'Monthly Contribution',
      description: 'March pool',
      amountPaisa,
      effectiveDate,
      yearMonth: effectiveDate.slice(0, 7),
      paidByMemberId: null,
      paidByName: '',
      targetMemberId,
      targetMemberName,
      createdByUserId: adminAUserId,
      createdByMemberId: adminAMembershipId,
      createdByName: 'Arif Admin',
      eligibleMemberIds: [],
      shares: [],
      revisionCount: 0,
      lastApprovalRequestId: null,
      reversedAt: null,
      reversedByRequestId: null,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    transactionsById.set(String(id), record);
    return record;
  }

  beforeEach(async () => {
    usersById = new Map();
    membershipsById = new Map();
    householdsById = new Map();
    transactionsById = new Map();
    approvalRequestsById = new Map();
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
    member3UserId = new mongoose.Types.ObjectId();
    member3MembershipId = new mongoose.Types.ObjectId();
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
      name: 'Sylhet Villa',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'SYL12345',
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
    seedUser(member3UserId, 'Tariq Peer', 'tariq@dhaka.org', ROLES.MEMBER, householdAId);
    seedUser(lateJoinerUserId, 'Nadia Late', 'nadia@dhaka.org', ROLES.MEMBER, householdAId);
    seedUser(otherHouseUserId, 'Other Admin', 'other@sylhet.org', ROLES.ADMIN, householdBId);

    const seedMember = (id, hid, uid, name, role, joiningDate) => {
      membershipsById.set(String(id), {
        _id: id,
        householdId: hid,
        userId: uid,
        displayName: name,
        role,
        joiningDate,
        deactivatedDate: '',
        isActive: true,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        currentBalancePaisa: 0
      });
    };

    seedMember(adminAMembershipId, householdAId, adminAUserId, 'Arif Admin', ROLES.ADMIN, '2026-01-01');
    seedMember(member1MembershipId, householdAId, member1UserId, 'Rahim Member', ROLES.MEMBER, '2026-01-01');
    seedMember(member2MembershipId, householdAId, member2UserId, 'Karim Member', ROLES.MEMBER, '2026-01-01');
    seedMember(member3MembershipId, householdAId, member3UserId, 'Tariq Peer', ROLES.MEMBER, '2026-03-15');
    seedMember(lateJoinerMembershipId, householdAId, lateJoinerUserId, 'Nadia Late', ROLES.MEMBER, '2026-04-01');
    seedMember(otherHouseMembershipId, householdBId, otherHouseUserId, 'Other Admin', ROLES.ADMIN, '2026-01-01');

    // Save originals
    originals.startSession = mongoose.startSession;
    originals.userFindById = User.findById;
    originals.membershipFindOne = Membership.findOne;
    originals.membershipFind = Membership.find;
    originals.membershipBulkWrite = Membership.bulkWrite;
    originals.householdFindById = Household.findById;
    originals.txFindOne = Transaction.findOne;
    originals.txFind = Transaction.find;
    originals.approvalFindOne = ApprovalRequest.findOne;
    originals.approvalFind = ApprovalRequest.find;
    originals.approvalCount = ApprovalRequest.countDocuments;
    originals.approvalCreate = ApprovalRequest.create;
    originals.approvalFindOneAndUpdate = ApprovalRequest.findOneAndUpdate;
    originals.notificationCreate = Notification.create;
    originals.auditCreate = AuditLog.create;

    mongoose.startSession = async () => ({
      async withTransaction(work) {
        return work();
      },
      async endSession() {}
    });

    User.findById = (id) => makeQuery(usersById.get(String(id)) || null);

    Membership.findOne = (filter) => {
      for (const m of membershipsById.values()) {
        if (filter._id && String(m._id) !== String(filter._id)) continue;
        if (filter.householdId && String(m.householdId) !== String(filter.householdId)) continue;
        if (filter.userId && String(m.userId) !== String(filter.userId)) continue;
        return makeQuery(m);
      }
      return makeQuery(null);
    };

    Membership.find = (filter) => {
      const list = [];
      for (const m of membershipsById.values()) {
        if (filter.householdId && String(m.householdId) !== String(filter.householdId)) continue;
        list.push(m);
      }
      return makeQuery(list);
    };

    Membership.bulkWrite = async (ops) => {
      for (const op of ops) {
        const target = membershipsById.get(String(op.updateOne.filter._id));
        if (target && String(target.householdId) === String(op.updateOne.filter.householdId)) {
          Object.assign(target, op.updateOne.update.$set);
        }
      }
      return { modifiedCount: ops.length };
    };

    Household.findById = (id) => makeQuery(householdsById.get(String(id)) || null);

    Transaction.findOne = (filter) => {
      for (const tx of transactionsById.values()) {
        if (filter._id && String(tx._id) !== String(filter._id)) continue;
        if (filter.householdId && String(tx.householdId) !== String(filter.householdId)) continue;
        if (filter.status && tx.status !== filter.status) continue;
        return makeQuery(wrapDoc(tx, transactionsById));
      }
      return makeQuery(null);
    };

    Transaction.find = (filter = {}) => {
      const list = [];
      for (const tx of transactionsById.values()) {
        if (filter.householdId && String(tx.householdId) !== String(filter.householdId)) continue;
        if (filter.status && tx.status !== filter.status) continue;
        list.push(tx);
      }
      return makeQuery(list);
    };

    ApprovalRequest.findOne = (filter) => {
      for (const reqDoc of approvalRequestsById.values()) {
        if (filter._id && String(reqDoc._id) !== String(filter._id)) continue;
        if (filter.householdId && String(reqDoc.householdId) !== String(filter.householdId)) continue;
        if (filter.transactionId && String(reqDoc.transactionId) !== String(filter.transactionId)) continue;
        if (filter.status && reqDoc.status !== filter.status) continue;
        return makeQuery(wrapDoc(reqDoc, approvalRequestsById));
      }
      return makeQuery(null);
    };

    ApprovalRequest.find = (filter = {}) => {
      const list = [];
      for (const reqDoc of approvalRequestsById.values()) {
        if (filter.householdId && String(reqDoc.householdId) !== String(filter.householdId)) continue;
        if (filter.status && reqDoc.status !== filter.status) continue;
        list.push(reqDoc);
      }
      return makeQuery(list);
    };

    ApprovalRequest.countDocuments = async (filter = {}) => {
      let count = 0;
      for (const reqDoc of approvalRequestsById.values()) {
        if (filter.householdId && String(reqDoc.householdId) !== String(filter.householdId)) continue;
        if (filter.status && reqDoc.status !== filter.status) continue;
        count += 1;
      }
      return count;
    };

    ApprovalRequest.create = async (docs) => {
      const items = Array.isArray(docs) ? docs : [docs];
      const created = [];
      for (const item of items) {
        // Enforce partial unique index: only 1 PENDING request per (householdId, transactionId)
        for (const existing of approvalRequestsById.values()) {
          if (
            String(existing.householdId) === String(item.householdId) &&
            String(existing.transactionId) === String(item.transactionId) &&
            existing.status === REQUEST_STATUSES.PENDING &&
            (item.status || REQUEST_STATUSES.PENDING) === REQUEST_STATUSES.PENDING
          ) {
            const dupErr = new Error('E11000 duplicate key error collection: approvalrequests');
            dupErr.code = 11000;
            throw dupErr;
          }
        }
        const model = new ApprovalRequest(item);
        await model.validate();
        const plain = model.toObject();
        approvalRequestsById.set(String(plain._id), plain);
        created.push(wrapDoc(plain, approvalRequestsById));
      }
      return created;
    };

    ApprovalRequest.findOneAndUpdate = async (filter, update) => {
      for (const reqDoc of approvalRequestsById.values()) {
        if (filter._id && String(reqDoc._id) !== String(filter._id)) continue;
        if (filter.householdId && String(reqDoc.householdId) !== String(filter.householdId)) continue;
        if (filter.status && reqDoc.status !== filter.status) continue;
        const updated = { ...reqDoc, ...update.$set, updatedAt: new Date() };
        const model = new ApprovalRequest(updated);
        await model.validate();
        approvalRequestsById.set(String(updated._id), updated);
        return wrapDoc(updated, approvalRequestsById);
      }
      return null;
    };

    Notification.create = async (docs) => {
      const items = Array.isArray(docs) ? docs : [docs];
      return items.map((item) => {
        const record = { _id: new mongoose.Types.ObjectId(), eventId: `evt_${notifications.length + 1}`, ...item };
        notifications.push(record);
        return { ...record, toObject: () => ({ ...record }) };
      });
    };

    AuditLog.create = async (docs) => {
      const items = Array.isArray(docs) ? docs : [docs];
      for (const item of items) {
        auditLogs.push({ _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...item });
      }
      return items;
    };
  });

  afterEach(() => {
    mongoose.startSession = originals.startSession;
    User.findById = originals.userFindById;
    Membership.findOne = originals.membershipFindOne;
    Membership.find = originals.membershipFind;
    Membership.bulkWrite = originals.membershipBulkWrite;
    Household.findById = originals.householdFindById;
    Transaction.findOne = originals.txFindOne;
    Transaction.find = originals.txFind;
    ApprovalRequest.findOne = originals.approvalFindOne;
    ApprovalRequest.find = originals.approvalFind;
    ApprovalRequest.countDocuments = originals.approvalCount;
    ApprovalRequest.create = originals.approvalCreate;
    ApprovalRequest.findOneAndUpdate = originals.approvalFindOneAndUpdate;
    Notification.create = originals.notificationCreate;
    AuditLog.create = originals.auditCreate;
  });

  it('1. Preserves original transaction while PENDING, enforces mandatory reason, and blocks duplicate pending requests', async () => {
    const expense = seedTransaction({ amountPaisa: 300000, title: 'Original Grocery' });
    const requesterToken = tokenFor(member2UserId, householdAId, member2MembershipId, ROLES.MEMBER);

    // Missing/short reason rejected
    const badReason = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        transactionId: String(expense._id),
        reason: 'no',
        proposedChanges: { amountPaisa: 360000 }
      });
    assert.equal(badReason.status, 400);

    // Empty proposedChanges rejected
    const emptyChanges = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Receipt total mismatch',
        proposedChanges: {}
      });
    assert.equal(emptyChanges.status, 400);

    // Proposing an expense date before any member joined rejected immediately
    const badDate = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Wrong year entered',
        proposedChanges: { effectiveDate: '2025-12-01' }
      });
    assert.equal(badDate.status, 400);

    // Valid edit submission
    const res = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Receipt showed 3600 instead of 3000',
        proposedChanges: { title: 'Updated Grocery', amountPaisa: 360000 }
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, REQUEST_STATUSES.PENDING);
    assert.equal(res.body.data.originalSnapshot.amountPaisa, 300000);
    assert.equal(res.body.data.originalSnapshot.title, 'Original Grocery');
    assert.equal(res.body.data.proposedChanges.amountPaisa, 360000);

    // Original transaction MUST remain untouched until approved
    const storedTx = transactionsById.get(String(expense._id));
    assert.equal(storedTx.amountPaisa, 300000);
    assert.equal(storedTx.title, 'Original Grocery');
    assert.equal(storedTx.revisionCount, 0);

    // Duplicate pending request on same transaction blocked with 409
    const dupRes = await request(app)
      .post('/api/v1/approvals/delete')
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Try duplicate pending request'
      });
    assert.equal(dupRes.status, 409);
  });

  it('2. Blocks requester AND original transaction creator from approving/rejecting — even when Admin', async () => {
    // Admin is the ORIGINAL CREATOR of this expense
    const adminCreatedExpense = seedTransaction({
      createdByUserId: adminAUserId,
      createdByMemberId: adminAMembershipId,
      createdByName: 'Arif Admin'
    });

    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);
    const member1Token = tokenFor(member1UserId, householdAId, member1MembershipId, ROLES.MEMBER);
    const member2Token = tokenFor(member2UserId, householdAId, member2MembershipId, ROLES.MEMBER);

    // Member 1 submits an edit request on Admin's transaction
    const submitRes = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member1Token}`)
      .send({
        transactionId: String(adminCreatedExpense._id),
        reason: 'Fix typo in grocery amount',
        proposedChanges: { amountPaisa: 330000 }
      });
    assert.equal(submitRes.status, 201);
    const reqId = submitRes.body.data._id;

    // Requester (Member 1) CANNOT approve or reject their own request -> 403
    const selfApprove = await request(app)
      .post(`/api/v1/approvals/${reqId}/approve`)
      .set('Authorization', `Bearer ${member1Token}`)
      .send({ decisionNote: 'Self approve attempt' });
    assert.equal(selfApprove.status, 403);

    const selfReject = await request(app)
      .post(`/api/v1/approvals/${reqId}/reject`)
      .set('Authorization', `Bearer ${member1Token}`)
      .send({ decisionNote: 'Self reject attempt' });
    assert.equal(selfReject.status, 403);

    // Original Creator (EVEN AS ADMIN) CANNOT approve or reject -> 403
    const creatorAdminApprove = await request(app)
      .post(`/api/v1/approvals/${reqId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decisionNote: 'Admin override attempt' });
    assert.equal(creatorAdminApprove.status, 403);

    const creatorAdminReject = await request(app)
      .post(`/api/v1/approvals/${reqId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decisionNote: 'Admin reject attempt' });
    assert.equal(creatorAdminReject.status, 403);

    // Verify GET details exposes accurate viewerEligibility for each role
    const detailAsAdmin = await request(app)
      .get(`/api/v1/approvals/${reqId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(detailAsAdmin.status, 200);
    assert.equal(detailAsAdmin.body.data.request.viewerEligibility.eligible, false);
    assert.equal(detailAsAdmin.body.data.request.viewerEligibility.code, 'CREATOR_APPROVAL_FORBIDDEN');

    const detailAsPeer = await request(app)
      .get(`/api/v1/approvals/${reqId}`)
      .set('Authorization', `Bearer ${member2Token}`);
    assert.equal(detailAsPeer.status, 200);
    assert.equal(detailAsPeer.body.data.request.viewerEligibility.eligible, true);

    // Admin submitting their OWN request on Member 1's transaction also cannot self-approve
    const member1Tx = seedTransaction({
      createdByUserId: member1UserId,
      createdByMemberId: member1MembershipId,
      createdByName: 'Rahim Member'
    });
    const adminReqRes = await request(app)
      .post('/api/v1/approvals/delete')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionId: String(member1Tx._id), reason: 'Duplicate entry by mistake' });
    assert.equal(adminReqRes.status, 201);

    const adminSelfApprove = await request(app)
      .post(`/api/v1/approvals/${adminReqRes.body.data._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(adminSelfApprove.status, 403);
  });

  it('3. Approving an EDIT request recalculates shares preserving historical snapshot, updates balances, and records full audit metadata', async () => {
    // Seed deposits: Arif ৳2,000, Rahim ৳2,000, Karim ৳2,000
    seedDeposit(adminAMembershipId, 'Arif Admin', 200000);
    seedDeposit(member1MembershipId, 'Rahim Member', 200000);
    seedDeposit(member2MembershipId, 'Karim Member', 200000);

    // Expense on 2026-03-10 created by Member 1 — eligible snapshot has 3 members (Arif, Rahim, Karim).
    // Tariq (joined 2026-03-15) and Nadia (joined 2026-04-01) were NOT eligible on 2026-03-10.
    const expense = seedTransaction({
      amountPaisa: 300000,
      effectiveDate: '2026-03-10',
      createdByUserId: member1UserId,
      createdByMemberId: member1MembershipId,
      createdByName: 'Rahim Member'
    });

    const member2Token = tokenFor(member2UserId, householdAId, member2MembershipId, ROLES.MEMBER);
    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);

    // Member 2 submits amount-only edit: ৳3,000 -> ৳3,601 (360100 paisa -> indivisible by 3 to verify exact rounding)
    const submitRes = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member2Token}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Correct total per supermarket receipt',
        proposedChanges: { amountPaisa: 360100, title: 'Supermarket Receipt Corrected' }
      });
    assert.equal(submitRes.status, 201);
    const reqId = submitRes.body.data._id;

    // Admin (neither requester nor original creator) approves
    const approveRes = await request(app)
      .post(`/api/v1/approvals/${reqId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decisionNote: 'Verified against paper receipt' });

    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.approvalRequest.status, REQUEST_STATUSES.APPROVED);
    assert.equal(String(approveRes.body.data.approvalRequest.reviewerUserId), String(adminAUserId));
    assert.ok(approveRes.body.data.approvalRequest.decidedAt);

    // Updated transaction preserves the original 3-member historical snapshot (Nadia & Tariq still excluded!)
    const updatedTx = approveRes.body.data.transaction;
    assert.equal(updatedTx.title, 'Supermarket Receipt Corrected');
    assert.equal(updatedTx.amountPaisa, 360100);
    assert.equal(updatedTx.revisionCount, 1);
    assert.equal(updatedTx.shares.length, 3);
    const shareSum = updatedTx.shares.reduce((sum, s) => sum + s.sharePaisa, 0);
    assert.equal(shareSum, 360100);
    assert.equal(
      updatedTx.shares.some((s) => String(s.memberId) === String(lateJoinerMembershipId)),
      false
    );

    // Household & member balances recalculated accurately:
    // Total Deposits (600000) + Total Payer Credits (360100) - Total Expenses (360100) = 600000
    assert.equal(approveRes.body.data.summary.totalExpensePayerCreditsPaisa, 360100);
    assert.equal(approveRes.body.data.summary.totalHouseholdBalancePaisa, 600000);
    assert.equal(membershipsById.get(String(member1MembershipId)).totalExpensePayerCreditPaisa, 360100);
    assert.equal(membershipsById.get(String(lateJoinerMembershipId)).currentBalancePaisa, 0);

    // Audit log captured requester, approver, decision, timestamps, and before/after states
    const approveAudit = auditLogs.find((a) => a.action === AUDIT_ACTIONS.REQUEST_APPROVED);
    assert.ok(approveAudit);
    assert.equal(approveAudit.afterState.decision, REQUEST_STATUSES.APPROVED);
    assert.equal(String(approveAudit.afterState.requesterUserId), String(member2UserId));
    assert.equal(String(approveAudit.afterState.reviewerUserId), String(adminAUserId));
    assert.equal(approveAudit.afterState.decisionNote, 'Verified against paper receipt');
    assert.ok(approveAudit.afterState.decidedAt);
    assert.equal(approveAudit.beforeState.amountPaisa, 300000);
    assert.equal(approveAudit.afterState.amountPaisa, 360100);

    // Second approval or rejection attempt on already-APPROVED request MUST return 409
    const peer3Token = tokenFor(member3UserId, householdAId, member3MembershipId, ROLES.MEMBER);
    const reApprove = await request(app)
      .post(`/api/v1/approvals/${reqId}/approve`)
      .set('Authorization', `Bearer ${peer3Token}`)
      .send({});
    assert.equal(reApprove.status, 409);

    const reReject = await request(app)
      .post(`/api/v1/approvals/${reqId}/reject`)
      .set('Authorization', `Bearer ${peer3Token}`)
      .send({});
    assert.equal(reReject.status, 409);
  });

  it('4. Prevents concurrent duplicate approvals when two eligible peers approve simultaneously', async () => {
    seedDeposit(adminAMembershipId, 'Arif Admin', 500000);
    const expense = seedTransaction({
      amountPaisa: 300000,
      createdByUserId: member1UserId,
      createdByMemberId: member1MembershipId,
      createdByName: 'Rahim Member'
    });

    const member2Token = tokenFor(member2UserId, householdAId, member2MembershipId, ROLES.MEMBER);
    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);
    const member3Token = tokenFor(member3UserId, householdAId, member3MembershipId, ROLES.MEMBER);

    const submitRes = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member2Token}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Adjust amount to 2400',
        proposedChanges: { amountPaisa: 240000 }
      });
    assert.equal(submitRes.status, 201);
    const reqId = submitRes.body.data._id;

    // Two distinct eligible peers race to approve the exact same request concurrently
    const [resA, resB] = await Promise.all([
      request(app)
        .post(`/api/v1/approvals/${reqId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ decisionNote: 'Admin click' }),
      request(app)
        .post(`/api/v1/approvals/${reqId}/approve`)
        .set('Authorization', `Bearer ${member3Token}`)
        .send({ decisionNote: 'Tariq click' })
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    // Transaction revised strictly ONCE, balances exact (Deposits 500000 + Payer Credit 240000 - Expense Shares 240000 = 500000)
    const txAfter = transactionsById.get(String(expense._id));
    assert.equal(txAfter.revisionCount, 1);
    assert.equal(txAfter.amountPaisa, 240000);
    assert.equal(txAfter.payerCreditPaisa, 240000);
    const totalBalance = [...membershipsById.values()]
      .filter((m) => String(m.householdId) === String(householdAId))
      .reduce((sum, m) => sum + m.currentBalancePaisa, 0);
    assert.equal(totalBalance, 500000);
  });

  it('5. Soft-reverses deleted transactions (never hard-deletes), recalculates balances, and blocks further edits on REVERSED records', async () => {
    seedDeposit(adminAMembershipId, 'Arif Admin', 200000);
    seedDeposit(member1MembershipId, 'Rahim Member', 200000);
    seedDeposit(member2MembershipId, 'Karim Member', 200000);

    const expense = seedTransaction({
      amountPaisa: 300000,
      createdByUserId: member1UserId,
      createdByMemberId: member1MembershipId,
      createdByName: 'Rahim Member'
    });

    const member2Token = tokenFor(member2UserId, householdAId, member2MembershipId, ROLES.MEMBER);
    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);

    const deleteReqRes = await request(app)
      .post('/api/v1/approvals/delete')
      .set('Authorization', `Bearer ${member2Token}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Entered twice by mistake'
      });
    assert.equal(deleteReqRes.status, 201);
    assert.equal(deleteReqRes.body.data.requestType, REQUEST_TYPES.DELETE);

    // Still ACTIVE before approval
    assert.equal(transactionsById.get(String(expense._id)).status, TRANSACTION_STATUSES.ACTIVE);

    // Admin approves deletion -> soft-reversal
    const approveRes = await request(app)
      .post(`/api/v1/approvals/${deleteReqRes.body.data._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decisionNote: 'Confirmed duplicate' });

    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.transaction.status, TRANSACTION_STATUSES.REVERSED);
    assert.ok(approveRes.body.data.transaction.reversedAt);
    assert.equal(
      String(approveRes.body.data.transaction.reversedByRequestId),
      String(deleteReqRes.body.data._id)
    );

    // Record STILL EXISTS in DB (never silently hard-deleted)
    const persistedTx = transactionsById.get(String(expense._id));
    assert.ok(persistedTx);
    assert.equal(persistedTx.status, TRANSACTION_STATUSES.REVERSED);

    // Reversed expense excluded from balances: each member has full ৳2,000 deposit, household = ৳6,000
    assert.equal(approveRes.body.data.summary.totalExpensesPaisa, 0);
    assert.equal(approveRes.body.data.summary.totalHouseholdBalancePaisa, 600000);
    assert.equal(membershipsById.get(String(adminAMembershipId)).currentBalancePaisa, 200000);
    assert.equal(membershipsById.get(String(member1MembershipId)).currentBalancePaisa, 200000);
    assert.equal(membershipsById.get(String(member2MembershipId)).currentBalancePaisa, 200000);

    // Attempting to submit another edit/delete request on a REVERSED transaction is rejected (400)
    const editReversed = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member2Token}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Try editing reversed transaction',
        proposedChanges: { amountPaisa: 100000 }
      });
    assert.equal(editReversed.status, 400);
  });

  it('6. Rejecting a request preserves original transaction untouched, logs audit metadata, and allows a fresh request later', async () => {
    const expense = seedTransaction({
      amountPaisa: 300000,
      title: 'Electricity Bill',
      createdByUserId: member1UserId,
      createdByMemberId: member1MembershipId,
      createdByName: 'Rahim Member'
    });

    const member2Token = tokenFor(member2UserId, householdAId, member2MembershipId, ROLES.MEMBER);
    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);

    const submitRes = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member2Token}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Think bill was 2500',
        proposedChanges: { amountPaisa: 250000 }
      });
    assert.equal(submitRes.status, 201);
    const reqId = submitRes.body.data._id;

    // Eligible peer rejects request
    const rejectRes = await request(app)
      .post(`/api/v1/approvals/${reqId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decisionNote: 'DESCO receipt confirms 3000 BDT' });

    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.status, REQUEST_STATUSES.REJECTED);
    assert.equal(String(rejectRes.body.data.reviewerUserId), String(adminAUserId));
    assert.equal(rejectRes.body.data.decisionNote, 'DESCO receipt confirms 3000 BDT');
    assert.ok(rejectRes.body.data.decidedAt);

    // Transaction completely untouched
    const tx = transactionsById.get(String(expense._id));
    assert.equal(tx.amountPaisa, 300000);
    assert.equal(tx.status, TRANSACTION_STATUSES.ACTIVE);
    assert.equal(tx.revisionCount, 0);

    // Audit log recorded full rejection governance metadata
    const rejectAudit = auditLogs.find((a) => a.action === AUDIT_ACTIONS.REQUEST_REJECTED);
    assert.ok(rejectAudit);
    assert.equal(rejectAudit.afterState.decision, REQUEST_STATUSES.REJECTED);
    assert.equal(String(rejectAudit.afterState.requesterUserId), String(member2UserId));
    assert.equal(String(rejectAudit.afterState.reviewerUserId), String(adminAUserId));
    assert.ok(rejectAudit.afterState.decidedAt);

    // Cannot approve an already REJECTED request -> 409
    const approveRejected = await request(app)
      .post(`/api/v1/approvals/${reqId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(approveRejected.status, 409);

    // A new request CAN now be submitted for the still-ACTIVE transaction
    const retryRes = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member2Token}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Update title to DESCO March Bill',
        proposedChanges: { title: 'DESCO March Bill' }
      });
    assert.equal(retryRes.status, 201);
  });

  it('7. Enforces strict cross-household isolation across submission, viewing, approving, and rejecting', async () => {
    const expenseA = seedTransaction({
      amountPaisa: 300000,
      createdByUserId: member1UserId,
      createdByMemberId: member1MembershipId,
      createdByName: 'Rahim Member'
    });

    const member2Token = tokenFor(member2UserId, householdAId, member2MembershipId, ROLES.MEMBER);
    const otherHouseToken = tokenFor(otherHouseUserId, householdBId, otherHouseMembershipId, ROLES.ADMIN);

    const submitA = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member2Token}`)
      .send({
        transactionId: String(expenseA._id),
        reason: 'Adjust amount',
        proposedChanges: { amountPaisa: 270000 }
      });
    assert.equal(submitA.status, 201);
    const reqAId = submitA.body.data._id;

    // Household B Admin cannot list Household A requests
    const listB = await request(app)
      .get('/api/v1/approvals')
      .set('Authorization', `Bearer ${otherHouseToken}`);
    assert.equal(listB.status, 200);
    assert.equal(listB.body.data.length, 0);

    // Household B Admin cannot view Household A request details -> 404
    const getB = await request(app)
      .get(`/api/v1/approvals/${reqAId}`)
      .set('Authorization', `Bearer ${otherHouseToken}`);
    assert.equal(getB.status, 404);

    // Household B Admin cannot submit edit/delete against Household A transaction -> 404
    const editB = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${otherHouseToken}`)
      .send({
        transactionId: String(expenseA._id),
        reason: 'Cross-household tamper attempt',
        proposedChanges: { amountPaisa: 100 }
      });
    assert.equal(editB.status, 404);

    // Household B Admin cannot approve or reject Household A request -> 404
    const approveB = await request(app)
      .post(`/api/v1/approvals/${reqAId}/approve`)
      .set('Authorization', `Bearer ${otherHouseToken}`)
      .send({ decisionNote: 'Cross-household approve attempt' });
    assert.equal(approveB.status, 404);

    const rejectB = await request(app)
      .post(`/api/v1/approvals/${reqAId}/reject`)
      .set('Authorization', `Bearer ${otherHouseToken}`)
      .send({ decisionNote: 'Cross-household reject attempt' });
    assert.equal(rejectB.status, 404);

    // Request in Household A remains untouched and PENDING
    assert.equal(approvalRequestsById.get(String(reqAId)).status, REQUEST_STATUSES.PENDING);
  });

  it('8. Re-evaluates eligible members when an approved Expense EDIT changes effectiveDate and recalculates Deposit EDITs', async () => {
    const dep = seedDeposit(member1MembershipId, 'Rahim Member', 200000, '2026-03-01');
    const expense = seedTransaction({
      amountPaisa: 400000,
      effectiveDate: '2026-03-10', // 3 eligible: Arif, Rahim, Karim
      createdByUserId: member1UserId,
      createdByMemberId: member1MembershipId,
      createdByName: 'Rahim Member'
    });

    const member2Token = tokenFor(member2UserId, householdAId, member2MembershipId, ROLES.MEMBER);
    const adminToken = tokenFor(adminAUserId, householdAId, adminAMembershipId, ROLES.ADMIN);

    // 1) Move expense date from 2026-03-10 -> 2026-03-20 (Tariq joined 2026-03-15, so now 4 eligible members!)
    const dateEditRes = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member2Token}`)
      .send({
        transactionId: String(expense._id),
        reason: 'Actual purchase date was March 20',
        proposedChanges: { date: '2026-03-20' }
      });
    assert.equal(dateEditRes.status, 201);

    const approveDateEdit = await request(app)
      .post(`/api/v1/approvals/${dateEditRes.body.data._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decisionNote: 'Receipt date confirmed March 20' });
    assert.equal(approveDateEdit.status, 200);
    assert.equal(approveDateEdit.body.data.transaction.effectiveDate, '2026-03-20');
    assert.equal(approveDateEdit.body.data.transaction.shares.length, 4);
    for (const share of approveDateEdit.body.data.transaction.shares) {
      assert.equal(share.sharePaisa, 100000);
    }

    // 2) Edit Deposit amount (200000 -> 500000), created by Admin -> requested by Member 1 -> approved by Member 2
    const member1Token = tokenFor(member1UserId, householdAId, member1MembershipId, ROLES.MEMBER);
    const depEditRes = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${member1Token}`)
      .send({
        transactionId: String(dep._id),
        reason: 'Deposited 5000 not 2000',
        proposedChanges: { amountPaisa: 500000 }
      });
    assert.equal(depEditRes.status, 201);

    const approveDepEdit = await request(app)
      .post(`/api/v1/approvals/${depEditRes.body.data._id}/approve`)
      .set('Authorization', `Bearer ${member2Token}`)
      .send({ decisionNote: 'Confirmed bank transfer slip' });
    assert.equal(approveDepEdit.status, 200);
    assert.equal(approveDepEdit.body.data.summary.totalDepositsPaisa, 500000);
    assert.equal(approveDepEdit.body.data.summary.totalExpensePayerCreditsPaisa, 400000);
    assert.equal(approveDepEdit.body.data.summary.totalExpensesPaisa, 400000);
    assert.equal(approveDepEdit.body.data.summary.totalHouseholdBalancePaisa, 500000);
    // Rahim: Deposit 500000 + Payer Credit 400000 - Share 100000 = 800000
    assert.equal(membershipsById.get(String(member1MembershipId)).currentBalancePaisa, 800000);
  });
});
