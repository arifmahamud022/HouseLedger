import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';
import {
  AUDIT_ACTIONS,
  ApprovalRequest,
  AuditLog,
  COMBINED_GROUP_STATUSES,
  CombinedGroup,
  Household,
  Membership,
  NOTIFICATION_TYPES,
  Notification,
  ROLES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction,
  USER_STATUSES,
  User
} from '../src/models/index.js';
import {
  computeBalancesFromLedger,
  computeMonthlyCarryForwardReport,
  splitCombinedBalanceDeterministically,
  verifyLedgerReconciliation
} from '../src/services/financialEngine.service.js';
import { signAccessToken } from '../src/services/token.service.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5071',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_SECRET: 'phase13-11-access-secret-minimum-32-characters-01',
  JWT_REFRESH_SECRET: 'phase13-11-refresh-secret-minimum-32-characters-02',
  JWT_RESTRICTED_SECRET: 'phase13-11-restricted-secret-minimum-32-characters-03',
  BCRYPT_SALT_ROUNDS: '10',
  RATE_LIMIT_MAX_REQUESTS: '500',
  AUTH_RATE_LIMIT_MAX_REQUESTS: '200',
  MUTATION_RATE_LIMIT_MAX_REQUESTS: '200'
});

const app = createApp(testConfig);

function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$and') {
      if (!cond.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$or') {
      if (!cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (key === 'shares.memberId') {
      const shares = doc.shares || [];
      if (cond && typeof cond === 'object' && Array.isArray(cond.$in)) {
        const set = new Set(cond.$in.map(String));
        if (!shares.some((s) => set.has(String(s.memberId)))) return false;
      } else if (!shares.some((s) => String(s.memberId) === String(cond))) {
        return false;
      }
      continue;
    }
    const val = doc[key];
    if (cond instanceof RegExp) {
      if (!cond.test(String(val || ''))) return false;
      continue;
    }
    if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !Array.isArray(cond)) {
      if ('$in' in cond) {
        const set = new Set(cond.$in.map(String));
        if (Array.isArray(val)) {
          if (!val.some((item) => set.has(String(item)))) return false;
        } else if (!set.has(String(val))) {
          return false;
        }
      }
      if ('$gte' in cond && !(String(val) >= String(cond.$gte))) return false;
      if ('$lte' in cond && !(String(val) <= String(cond.$lte))) return false;
      if ('$ne' in cond) {
        if (Array.isArray(val)) {
          if (val.some((item) => String(item) === String(cond.$ne))) return false;
        } else if (String(val) === String(cond.$ne)) {
          return false;
        }
      }
      continue;
    }
    if (Array.isArray(val)) {
      if (!val.some((item) => String(item) === String(cond))) return false;
      continue;
    }
    if (String(val) !== String(cond)) return false;
  }
  return true;
}

function makeQuery(itemsOrDoc, wrapDocFn = null) {
  let sortSpec = null;
  let skipCount = 0;
  let limitCount = null;
  let isLean = false;

  const evaluate = () => {
    if (!Array.isArray(itemsOrDoc)) {
      if (!itemsOrDoc) return null;
      return isLean || !wrapDocFn ? { ...itemsOrDoc } : wrapDocFn(itemsOrDoc);
    }
    let list = itemsOrDoc.map((item) => (isLean || !wrapDocFn ? { ...item } : wrapDocFn(item)));
    if (sortSpec) {
      const entries = Object.entries(sortSpec);
      list.sort((a, b) => {
        for (const [field, dir] of entries) {
          const av = a[field] ?? '';
          const bv = b[field] ?? '';
          if (av < bv) return dir < 0 ? 1 : -1;
          if (av > bv) return dir < 0 ? -1 : 1;
        }
        return 0;
      });
    }
    if (skipCount > 0) list = list.slice(skipCount);
    if (limitCount !== null) list = list.slice(0, limitCount);
    return list;
  };

  const query = {
    select() { return query; },
    populate() { return query; },
    session() { return query; },
    sort(spec) { sortSpec = spec; return query; },
    skip(n) { skipCount = n; return query; },
    limit(n) { limitCount = n; return query; },
    lean() { isLean = true; return query; },
    then(resolve, reject) {
      return Promise.resolve(evaluate()).then(resolve, reject);
    }
  };
  return query;
}

describe('Phase 13.11 — Combined Member Management (Unit + API Integration)', () => {
  describe('Pure Financial Engine — Deterministic Split & Zero-Sum Settlement', () => {
    it('splits positive, zero, and negative even/odd combined balances with exact paisa conservation', () => {
      const mA = new mongoose.Types.ObjectId().toHexString();
      const mB = new mongoose.Types.ObjectId().toHexString();
      const [firstId, secondId] = [mA, mB].sort((a, b) => a.localeCompare(b));

      const cases = [
        { combined: 1_000_000, expFirst: 500_000, expSecond: 500_000 },
        { combined: 101, expFirst: 51, expSecond: 50 },
        { combined: 0, expFirst: 0, expSecond: 0 },
        { combined: -1_000_000, expFirst: -500_000, expSecond: -500_000 },
        { combined: -10_001, expFirst: -5_000, expSecond: -5_001 },
        { combined: -1, expFirst: 0, expSecond: -1 }
      ];

      for (const tc of cases) {
        // Order-independent (passing [mB, mA] yields same canonical result)
        const res = splitCombinedBalanceDeterministically(tc.combined, [mB, mA]);
        assert.equal(res[0].memberId, firstId);
        assert.equal(res[1].memberId, secondId);
        assert.equal(res[0].targetBalancePaisa, tc.expFirst);
        assert.equal(res[1].targetBalancePaisa, tc.expSecond);
        assert.equal(res[0].targetBalancePaisa + res[1].targetBalancePaisa, tc.combined);
      }
    });

    it('preserves household deposits, expenses, historical months, and reconciliation with BALANCE_TRANSFER', () => {
      const idA = new mongoose.Types.ObjectId();
      const idB = new mongoose.Types.ObjectId();
      const members = [
        {
          _id: idA,
          displayName: 'Member A',
          role: ROLES.MEMBER,
          isActive: true,
          joiningDate: '2026-01-01',
          totalDepositsPaisa: 500_000,
          totalExpensePayerCreditPaisa: 200_000,
          totalExpenseSharePaisa: 100_000,
          netSettlementTransferPaisa: -300_000,
          currentBalancePaisa: 300_000
        },
        {
          _id: idB,
          displayName: 'Member B',
          role: ROLES.MEMBER,
          isActive: true,
          joiningDate: '2026-01-01',
          totalDepositsPaisa: 100_000,
          totalExpensePayerCreditPaisa: 0,
          totalExpenseSharePaisa: 100_000,
          netSettlementTransferPaisa: 300_000,
          currentBalancePaisa: 300_000
        }
      ];
      const txs = [
        { type: TRANSACTION_TYPES.DEPOSIT, status: TRANSACTION_STATUSES.ACTIVE, amountPaisa: 500_000, effectiveDate: '2026-01-10', yearMonth: '2026-01', targetMemberId: idA },
        { type: TRANSACTION_TYPES.DEPOSIT, status: TRANSACTION_STATUSES.ACTIVE, amountPaisa: 100_000, effectiveDate: '2026-01-10', yearMonth: '2026-01', targetMemberId: idB },
        {
          type: TRANSACTION_TYPES.EXPENSE,
          status: TRANSACTION_STATUSES.ACTIVE,
          amountPaisa: 200_000,
          effectiveDate: '2026-01-15',
          yearMonth: '2026-01',
          paidByMemberId: idA,
          shares: [
            { memberId: idA, sharePaisa: 100_000 },
            { memberId: idB, sharePaisa: 100_000 }
          ]
        },
        {
          type: TRANSACTION_TYPES.BALANCE_TRANSFER,
          status: TRANSACTION_STATUSES.ACTIVE,
          amountPaisa: 300_000,
          effectiveDate: '2026-02-05',
          yearMonth: '2026-02',
          fromMemberId: idA,
          toMemberId: idB
        }
      ];

      const summary = computeBalancesFromLedger(members, txs);
      assert.equal(summary.totalDepositsPaisa, 600_000);
      assert.equal(summary.totalExpensePayerCreditsPaisa, 200_000);
      assert.equal(summary.totalExpensesPaisa, 200_000);
      assert.equal(summary.totalHouseholdBalancePaisa, 600_000);

      const rec = verifyLedgerReconciliation(members, txs);
      assert.equal(rec.isBalanced, true);
      assert.equal(rec.householdBalanceMatchesNet, true);

      // January historical report is completely unaffected by February uncombine transfer
      const jan = computeMonthlyCarryForwardReport('2026-01', members, txs);
      const janA = jan.memberStatements.find((s) => s.memberId === String(idA));
      const janB = jan.memberStatements.find((s) => s.memberId === String(idB));
      assert.equal(janA.closingBalancePaisa, 600_000);
      assert.equal(janB.closingBalancePaisa, 0);

      // February opens with Jan closing and closes at 50/50 split (300_000 each)
      const feb = computeMonthlyCarryForwardReport('2026-02', members, txs);
      const febA = feb.memberStatements.find((s) => s.memberId === String(idA));
      const febB = feb.memberStatements.find((s) => s.memberId === String(idB));
      assert.equal(febA.openingBalancePaisa, 600_000);
      assert.equal(febA.monthlyNetTransfersPaisa, -300_000);
      assert.equal(febA.closingBalancePaisa, 300_000);
      assert.equal(febB.openingBalancePaisa, 0);
      assert.equal(febB.monthlyNetTransfersPaisa, 300_000);
      assert.equal(febB.closingBalancePaisa, 300_000);
    });
  });

  describe('API Integration — Combine, 2-Share Expense Math, Dashboards, Uncombine & Negative Balances', () => {
    const originals = {};
    let store;
    let householdId;
    let otherHouseholdId;
    let adminUser;
    let userA;
    let userB;
    let userC;
    let userInactive;
    let memAdmin;
    let memA;
    let memB;
    let memC;
    let memInactive;
    let memOther;
    let adminToken;
    let memberCToken;

    function wrapMutableDoc(raw, collectionName) {
      const proxy = {
        ...raw,
        toObject() {
          const copy = { ...proxy };
          delete copy.save;
          delete copy.toObject;
          return copy;
        },
        async save() {
          const clean = proxy.toObject();
          const arr = store[collectionName];
          const idx = arr.findIndex((item) => String(item._id) === String(clean._id));
          if (idx >= 0) arr[idx] = clean;
          else arr.push(clean);
          return proxy;
        }
      };
      return proxy;
    }

    beforeEach(() => {
      householdId = new mongoose.Types.ObjectId();
      otherHouseholdId = new mongoose.Types.ObjectId();

      const household = {
        _id: householdId,
        name: 'Combined Test House',
        currencyCode: 'BDT',
        currencySymbol: '৳',
        inviteCode: 'HL-COMBINE1'
      };

      adminUser = {
        _id: new mongoose.Types.ObjectId(),
        fullName: 'Admin Rafi',
        email: 'admin@combine.test',
        role: ROLES.ADMIN,
        status: USER_STATUSES.ACTIVE,
        isGlobalActive: true,
        activeHouseholdId: householdId,
        tokenVersion: 0,
        mustChangePassword: false
      };
      userA = {
        _id: new mongoose.Types.ObjectId(),
        fullName: 'Member A',
        email: 'a@combine.test',
        role: ROLES.MEMBER,
        status: USER_STATUSES.ACTIVE,
        isGlobalActive: true,
        activeHouseholdId: householdId,
        tokenVersion: 0,
        mustChangePassword: false
      };
      userB = {
        _id: new mongoose.Types.ObjectId(),
        fullName: 'Member B',
        email: 'b@combine.test',
        role: ROLES.MEMBER,
        status: USER_STATUSES.ACTIVE,
        isGlobalActive: true,
        activeHouseholdId: householdId,
        tokenVersion: 0,
        mustChangePassword: false
      };
      userC = {
        _id: new mongoose.Types.ObjectId(),
        fullName: 'Member C',
        email: 'c@combine.test',
        role: ROLES.MEMBER,
        status: USER_STATUSES.ACTIVE,
        isGlobalActive: true,
        activeHouseholdId: householdId,
        tokenVersion: 0,
        mustChangePassword: false
      };
      userInactive = {
        _id: new mongoose.Types.ObjectId(),
        fullName: 'Inactive Member',
        email: 'inactive@combine.test',
        role: ROLES.MEMBER,
        status: USER_STATUSES.INACTIVE,
        isGlobalActive: false,
        activeHouseholdId: householdId,
        tokenVersion: 0,
        mustChangePassword: false
      };

      memAdmin = {
        _id: new mongoose.Types.ObjectId(),
        householdId,
        userId: adminUser._id,
        displayName: 'Admin Rafi',
        role: ROLES.ADMIN,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        avatarColorIndex: 0,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0,
        activeCombinedGroupId: null
      };
      memA = {
        _id: new mongoose.Types.ObjectId(),
        householdId,
        userId: userA._id,
        displayName: 'Member A',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        avatarColorIndex: 1,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0,
        activeCombinedGroupId: null
      };
      memB = {
        _id: new mongoose.Types.ObjectId(),
        householdId,
        userId: userB._id,
        displayName: 'Member B',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        avatarColorIndex: 2,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0,
        activeCombinedGroupId: null
      };
      memC = {
        _id: new mongoose.Types.ObjectId(),
        householdId,
        userId: userC._id,
        displayName: 'Member C',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        avatarColorIndex: 3,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0,
        activeCombinedGroupId: null
      };
      memInactive = {
        _id: new mongoose.Types.ObjectId(),
        householdId,
        userId: userInactive._id,
        displayName: 'Inactive Member',
        role: ROLES.MEMBER,
        isActive: false,
        joiningDate: '2026-01-01',
        deactivatedDate: '2026-01-05',
        avatarColorIndex: 4,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0,
        activeCombinedGroupId: null
      };
      memOther = {
        _id: new mongoose.Types.ObjectId(),
        householdId: otherHouseholdId,
        userId: new mongoose.Types.ObjectId(),
        displayName: 'Outsider',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        avatarColorIndex: 5,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0,
        activeCombinedGroupId: null
      };

      store = {
        households: [household],
        users: [adminUser, userA, userB, userC, userInactive],
        memberships: [memAdmin, memA, memB, memC, memInactive, memOther],
        combinedGroups: [],
        transactions: [],
        approvalRequests: [],
        notifications: [],
        auditLogs: []
      };

      adminToken = signAccessToken(
        {
          userId: adminUser._id,
          householdId,
          membershipId: memAdmin._id,
          role: ROLES.ADMIN,
          tokenVersion: 0
        },
        testConfig.jwt
      );
      memberCToken = signAccessToken(
        {
          userId: userC._id,
          householdId,
          membershipId: memC._id,
          role: ROLES.MEMBER,
          tokenVersion: 0
        },
        testConfig.jwt
      );

      // Stub Mongoose methods cleanly for deterministic fast execution
      originals.startSession = mongoose.startSession;
      mongoose.startSession = async () => ({
        async withTransaction(fn) { return fn(); },
        async endSession() {}
      });

      originals.UserFindById = User.findById;
      User.findById = (id) => makeQuery(store.users.find((u) => String(u._id) === String(id)) || null, (d) => wrapMutableDoc(d, 'users'));

      originals.HouseholdFindById = Household.findById;
      Household.findById = (id) => makeQuery(store.households.find((h) => String(h._id) === String(id)) || null);

      originals.MembershipFindOne = Membership.findOne;
      originals.MembershipFind = Membership.find;
      originals.MembershipUpdateMany = Membership.updateMany;
      originals.MembershipBulkWrite = Membership.bulkWrite;
      originals.MembershipCountDocuments = Membership.countDocuments;
      Membership.findOne = (filter) => makeQuery(store.memberships.find((m) => matchesFilter(m, filter)) || null, (d) => wrapMutableDoc(d, 'memberships'));
      Membership.find = (filter) => makeQuery(store.memberships.filter((m) => matchesFilter(m, filter)));
      Membership.updateMany = async (filter, update) => {
        for (const m of store.memberships) {
          if (matchesFilter(m, filter)) {
            Object.assign(m, update.$set || {});
          }
        }
        return { modifiedCount: 1 };
      };
      Membership.bulkWrite = async (ops) => {
        for (const op of ops) {
          const { filter, update } = op.updateOne;
          const m = store.memberships.find((item) => matchesFilter(item, filter));
          if (m && update.$set) Object.assign(m, update.$set);
        }
        return { ok: 1 };
      };
      Membership.countDocuments = (filter) => Promise.resolve(store.memberships.filter((m) => matchesFilter(m, filter)).length);

      originals.CombinedGroupFind = CombinedGroup.find;
      originals.CombinedGroupFindOne = CombinedGroup.findOne;
      originals.CombinedGroupCreate = CombinedGroup.create;
      CombinedGroup.find = (filter) => makeQuery(store.combinedGroups.filter((g) => matchesFilter(g, filter)));
      CombinedGroup.findOne = (filter) => makeQuery(store.combinedGroups.find((g) => matchesFilter(g, filter)) || null, (d) => wrapMutableDoc(d, 'combinedGroups'));
      CombinedGroup.create = async (docs) => {
        const list = Array.isArray(docs) ? docs : [docs];
        const created = [];
        for (const raw of list) {
          const doc = new CombinedGroup(raw);
          await doc.validate();
          const obj = doc.toObject();
          // Enforce partial unique active index in stub
          if (obj.status === COMBINED_GROUP_STATUSES.ACTIVE) {
            const clash = store.combinedGroups.find(
              (g) =>
                g.status === COMBINED_GROUP_STATUSES.ACTIVE &&
                String(g.householdId) === String(obj.householdId) &&
                g.memberIds.some((id) => obj.memberIds.map(String).includes(String(id)))
            );
            if (clash) {
              const dupErr = new Error('Duplicate active combined member');
              dupErr.code = 11000;
              throw dupErr;
            }
          }
          store.combinedGroups.push(obj);
          created.push(wrapMutableDoc(obj, 'combinedGroups'));
        }
        return created;
      };

      originals.TransactionFind = Transaction.find;
      originals.TransactionFindOne = Transaction.findOne;
      originals.TransactionCountDocuments = Transaction.countDocuments;
      originals.TransactionCreate = Transaction.create;
      Transaction.find = (filter) => makeQuery(store.transactions.filter((t) => matchesFilter(t, filter)));
      Transaction.findOne = (filter) => makeQuery(store.transactions.find((t) => matchesFilter(t, filter)) || null, (d) => wrapMutableDoc(d, 'transactions'));
      Transaction.countDocuments = (filter) => Promise.resolve(store.transactions.filter((t) => matchesFilter(t, filter)).length);
      Transaction.create = async (docs) => {
        const list = Array.isArray(docs) ? docs : [docs];
        const created = [];
        for (const raw of list) {
          const doc = new Transaction(raw);
          await doc.validate();
          const obj = { ...doc.toObject(), createdAt: new Date() };
          store.transactions.push(obj);
          created.push(wrapMutableDoc(obj, 'transactions'));
        }
        return created;
      };

      originals.ApprovalRequestFind = ApprovalRequest.find;
      originals.ApprovalRequestFindOne = ApprovalRequest.findOne;
      originals.ApprovalRequestCountDocuments = ApprovalRequest.countDocuments;
      ApprovalRequest.find = (filter) => makeQuery(store.approvalRequests.filter((r) => matchesFilter(r, filter)));
      ApprovalRequest.findOne = (filter) => makeQuery(store.approvalRequests.find((r) => matchesFilter(r, filter)) || null);
      ApprovalRequest.countDocuments = (filter) => Promise.resolve(store.approvalRequests.filter((r) => matchesFilter(r, filter)).length);

      originals.NotificationCreate = Notification.create;
      originals.NotificationCountDocuments = Notification.countDocuments;
      Notification.create = async (docs) => {
        const list = Array.isArray(docs) ? docs : [docs];
        const created = list.map((raw) => {
          const doc = new Notification(raw);
          const obj = doc.toObject();
          store.notifications.push(obj);
          return wrapMutableDoc(obj, 'notifications');
        });
        return created;
      };
      Notification.countDocuments = (filter) => Promise.resolve(store.notifications.filter((n) => matchesFilter(n, filter)).length);

      originals.AuditLogCreate = AuditLog.create;
      AuditLog.create = async (docs) => {
        const list = Array.isArray(docs) ? docs : [docs];
        const created = list.map((raw) => {
          const doc = new AuditLog(raw);
          const obj = doc.toObject();
          store.auditLogs.push(obj);
          return wrapMutableDoc(obj, 'auditLogs');
        });
        return created;
      };
    });

    afterEach(() => {
      mongoose.startSession = originals.startSession;
      User.findById = originals.UserFindById;
      Household.findById = originals.HouseholdFindById;
      Membership.findOne = originals.MembershipFindOne;
      Membership.find = originals.MembershipFind;
      Membership.updateMany = originals.MembershipUpdateMany;
      Membership.bulkWrite = originals.MembershipBulkWrite;
      Membership.countDocuments = originals.MembershipCountDocuments;
      CombinedGroup.find = originals.CombinedGroupFind;
      CombinedGroup.findOne = originals.CombinedGroupFindOne;
      CombinedGroup.create = originals.CombinedGroupCreate;
      Transaction.find = originals.TransactionFind;
      Transaction.findOne = originals.TransactionFindOne;
      Transaction.countDocuments = originals.TransactionCountDocuments;
      Transaction.create = originals.TransactionCreate;
      ApprovalRequest.find = originals.ApprovalRequestFind;
      ApprovalRequest.findOne = originals.ApprovalRequestFindOne;
      ApprovalRequest.countDocuments = originals.ApprovalRequestCountDocuments;
      Notification.create = originals.NotificationCreate;
      Notification.countDocuments = originals.NotificationCountDocuments;
      AuditLog.create = originals.AuditLogCreate;
    });

    it('enforces Admin-only RBAC and rejects self-combine, inactive, cross-household, and overlapping combinations', async () => {
      // Member C cannot combine
      const forbidRes = await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${memberCToken}`)
        .send({ memberIds: [String(memA._id), String(memB._id)] });
      assert.equal(forbidRes.status, 403);

      // Self-combine blocked
      const selfRes = await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ memberIds: [String(memA._id), String(memA._id)] });
      assert.equal(selfRes.status, 400);

      // Inactive member blocked
      const inactiveRes = await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ memberIds: [String(memA._id), String(memInactive._id)] });
      assert.equal(inactiveRes.status, 400);

      // Cross-household member blocked
      const outsiderRes = await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ memberIds: [String(memA._id), String(memOther._id)] });
      assert.equal(outsiderRes.status, 404);

      // Valid Admin combine succeeds
      const okRes = await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ memberIds: [String(memA._id), String(memB._id)], name: 'Team A+B' });
      assert.equal(okRes.status, 201);
      assert.equal(okRes.body.data.name, 'Team A+B');
      assert.equal(okRes.body.data.memberCount, 2);

      // Duplicate / overlapping combination blocked (409)
      const overlapRes = await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ memberIds: [String(memA._id), String(memC._id)] });
      assert.equal(overlapRes.status, 409);

      // Deactivating a grouped member blocked until uncombined (409)
      const deactivateRes = await request(app)
        .post(`/api/v1/members/${memA._id}/deactivate`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ effectiveDate: '2026-03-01' });
      assert.equal(deactivateRes.status, 409);
    });

    it('runs the full 4-member lifecycle: combine A+B, deposit, ৳4,000 expense (2 shares), dashboards, and exact 50/50 uncombine', async () => {
      // 1. Combine Member A & Member B
      const combineRes = await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ memberIds: [String(memA._id), String(memB._id)] });
      assert.equal(combineRes.status, 201);
      const groupId = combineRes.body.data.id;

      // 2. Admin deposits ৳12,000 (1,200,000 paisa) to Member A
      const depRes = await request(app)
        .post('/api/v1/transactions/deposits')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          targetMemberId: String(memA._id),
          amountPaisa: 1_200_000,
          effectiveDate: '2026-03-05',
          title: 'Monthly Pool Deposit'
        });
      assert.equal(depRes.status, 201);

      // 3. Member C records a ৳4,000 (400,000 paisa) expense Paid By Member A
      // 4 active members (Admin, A, B, C) => ৳1,000 (100,000 paisa) each; A+B share = ৳2,000 (200,000 paisa)
      const expRes = await request(app)
        .post('/api/v1/transactions/expenses')
        .set('Authorization', `Bearer ${memberCToken}`)
        .send({
          title: 'Weekly Groceries',
          amountPaisa: 400_000,
          effectiveDate: '2026-03-06',
          paidByMemberId: String(memA._id)
        });
      assert.equal(expRes.status, 201);
      assert.equal(expRes.body.data.shares.length, 4);
      for (const share of expRes.body.data.shares) {
        assert.equal(share.sharePaisa, 100_000);
      }

      // 4. Verify Main Household Dashboard exposes Combined Group A+B cleanly
      const mainDashRes = await request(app)
        .get('/api/v1/dashboards/household')
        .set('Authorization', `Bearer ${memberCToken}`);
      assert.equal(mainDashRes.status, 200);
      assert.equal(mainDashRes.body.data.financialSummary.activeMembersCount, 4);
      assert.equal(mainDashRes.body.data.reconciliation.isBalanced, true);
      assert.equal(mainDashRes.body.data.combinedGroups.length, 1);
      assert.equal(mainDashRes.body.data.combinedGroups[0].totalDepositsPaisa, 1_200_000);
      assert.equal(mainDashRes.body.data.combinedGroups[0].totalExpensePayerCreditPaisa, 400_000);
      assert.equal(mainDashRes.body.data.combinedGroups[0].totalExpenseSharePaisa, 200_000);
      assert.equal(mainDashRes.body.data.combinedGroups[0].currentBalancePaisa, 1_400_000); // +12k + 4k credit - 2k shares = +৳14,000

      // 5. Verify Combined Group Dashboard & deduplicated unified history preserve Created By & Paid By
      const groupDashRes = await request(app)
        .get(`/api/v1/dashboards/combined-groups/${groupId}`)
        .set('Authorization', `Bearer ${memberCToken}`);
      assert.equal(groupDashRes.status, 200);
      const gd = groupDashRes.body.data;
      assert.equal(gd.combinedGroup.currentBalancePaisa, 1_400_000);
      assert.equal(gd.transactions.length, 2); // 1 deposit + 1 shared expense (NOT duplicated!)
      const unifiedExpense = gd.transactions.find((t) => t.type === TRANSACTION_TYPES.EXPENSE);
      assert.equal(unifiedExpense.createdByName, 'Member C');
      assert.equal(unifiedExpense.paidByName, 'Member A');
      assert.equal(unifiedExpense.groupImpact.payerCreditPaisa, 400_000);
      assert.equal(unifiedExpense.groupImpact.combinedSharePaisa, 200_000);
      assert.equal(unifiedExpense.groupImpact.signedImpactPaisa, 200_000);

      // 6. Verify /transactions?combinedGroupId filter returns same 2 deduplicated items
      const txListRes = await request(app)
        .get(`/api/v1/transactions?combinedGroupId=${groupId}`)
        .set('Authorization', `Bearer ${memberCToken}`);
      assert.equal(txListRes.status, 200);
      assert.equal(txListRes.body.data.length, 2);

      // 7. Uncombine preview (Admin-only; Member C forbidden)
      const previewForbid = await request(app)
        .get(`/api/v1/combined-groups/${groupId}/uncombine-preview`)
        .set('Authorization', `Bearer ${memberCToken}`);
      assert.equal(previewForbid.status, 403);

      const previewRes = await request(app)
        .get(`/api/v1/combined-groups/${groupId}/uncombine-preview`)
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(previewRes.status, 200);
      assert.equal(previewRes.body.data.combinedBalancePaisa, 1_400_000);
      assert.equal(previewRes.body.data.afterBalances[0].balancePaisa, 700_000);
      assert.equal(previewRes.body.data.afterBalances[1].balancePaisa, 700_000);
      assert.equal(previewRes.body.data.transferAmountPaisa, 800_000); // A (+15k) -> B (-1k) transfers 8k

      // 8. Execute Uncombine
      const uncombineRes = await request(app)
        .post(`/api/v1/combined-groups/${groupId}/uncombine`)
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(uncombineRes.status, 200);
      assert.equal(uncombineRes.body.data.combinedGroup.status, COMBINED_GROUP_STATUSES.UNCOMBINED);
      assert.equal(uncombineRes.body.data.settlementTransaction.type, TRANSACTION_TYPES.BALANCE_TRANSFER);
      assert.equal(uncombineRes.body.data.settlementTransaction.amountPaisa, 800_000);

      // Exact post-uncombine balances: A = +700_000 (+৳7,000), B = +700_000 (+৳7,000), Household unchanged!
      assert.equal(memA.currentBalancePaisa, 700_000);
      assert.equal(memB.currentBalancePaisa, 700_000);
      assert.equal(memA.activeCombinedGroupId, null);
      assert.equal(memB.activeCombinedGroupId, null);
      assert.equal(uncombineRes.body.data.householdSummary.totalDepositsPaisa, 1_200_000);
      assert.equal(uncombineRes.body.data.householdSummary.totalExpensePayerCreditsPaisa, 400_000);
      assert.equal(uncombineRes.body.data.householdSummary.totalExpensesPaisa, 400_000);
      assert.equal(uncombineRes.body.data.householdSummary.totalHouseholdBalancePaisa, 1_200_000);

      // Double-uncombine rejected (409)
      const doubleUncombine = await request(app)
        .post(`/api/v1/combined-groups/${groupId}/uncombine`)
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(doubleUncombine.status, 409);

      // System BALANCE_TRANSFER cannot be edited or deleted via approval requests
      const settlementId = String(uncombineRes.body.data.settlementTransaction._id);
      const editTransferRes = await request(app)
        .post('/api/v1/approvals/edit')
        .set('Authorization', `Bearer ${memberCToken}`)
        .send({
          transactionId: settlementId,
          reason: 'Trying to edit system settlement',
          proposedChanges: { amountPaisa: 100 }
        });
      assert.equal(editTransferRes.status, 400);

      const deleteTransferRes = await request(app)
        .post('/api/v1/approvals/delete')
        .set('Authorization', `Bearer ${memberCToken}`)
        .send({
          transactionId: settlementId,
          reason: 'Trying to delete system settlement'
        });
      assert.equal(deleteTransferRes.status, 400);

      // Audit logs & notifications recorded for both combine & uncombine
      assert.ok(store.auditLogs.some((a) => a.action === AUDIT_ACTIONS.MEMBERS_COMBINED));
      assert.ok(store.auditLogs.some((a) => a.action === AUDIT_ACTIONS.MEMBERS_UNCOMBINED));
      assert.ok(store.notifications.some((n) => n.type === NOTIFICATION_TYPES.MEMBERS_COMBINED));
      assert.ok(store.notifications.some((n) => n.type === NOTIFICATION_TYPES.MEMBERS_UNCOMBINED));
    });

    it('handles odd negative combined balance uncombine accurately and keeps negative-balance access unrestricted', async () => {
      // Combine A & B (starting from 0 balance)
      const combineRes = await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ memberIds: [String(memA._id), String(memB._id)] });
      assert.equal(combineRes.status, 201);
      const groupId = combineRes.body.data.id;

      // Record an expense of 20,002 paisa across 4 active members => shares are [5001, 5001, 5000, 5000]
      // Wait: to guarantee an odd combined balance for A+B regardless of ObjectId sort order,
      // add a 1-paisa deposit to A and a 40,004-paisa expense (10,001 each -> A+B share = 20,002 => combined = -20,001 paisa!)
      const depRes = await request(app)
        .post('/api/v1/transactions/deposits')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          targetMemberId: String(memA._id),
          amountPaisa: 1,
          effectiveDate: '2026-03-10',
          title: 'Tiny 1-paisa deposit'
        });
      assert.equal(depRes.status, 201);

      const expRes = await request(app)
        .post('/api/v1/transactions/expenses')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: 'Shared Utility Bill',
          amountPaisa: 40_004,
          effectiveDate: '2026-03-11',
          // Paid by Member C (outside Combined Group A+B) so A+B receives 2 shares (-20,002) and 0 payer credit
          paidByMemberId: String(memC._id)
        });
      assert.equal(expRes.status, 201);

      // Combined balance of A+B = 1 - 10,001 - 10,001 = -20,001 paisa (odd negative!)
      const uncombineRes = await request(app)
        .post(`/api/v1/combined-groups/${groupId}/uncombine`)
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(uncombineRes.status, 200);

      // Exact conservation: A + B === -20,001, individual balances are -10,000 and -10,001
      const pairBalances = [memA.currentBalancePaisa, memB.currentBalancePaisa].sort((x, y) => x - y);
      assert.deepEqual(pairBalances, [-10_001, -10_000]);
      assert.equal(memA.currentBalancePaisa + memB.currentBalancePaisa, -20_001);

      // Verify negative balance does NOT restrict member A from logging in / creating a new expense
      const memberAToken = signAccessToken(
        {
          userId: userA._id,
          householdId,
          membershipId: memA._id,
          role: ROLES.MEMBER,
          tokenVersion: 0
        },
        testConfig.jwt
      );
      const afterExpRes = await request(app)
        .post('/api/v1/transactions/expenses')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          title: 'Post-Uncombine Tea',
          amountPaisa: 400,
          effectiveDate: '2026-03-12',
          paidByMemberId: String(memA._id)
        });
      assert.equal(afterExpRes.status, 201);
    });
  });
});
