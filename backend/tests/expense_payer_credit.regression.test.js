/**
 * HouseLedger — Critical Bug Fix Regression Suite:
 * Expense Payer Credit & Combined Member Balance
 *
 * Covers all 15 required financial regression scenarios across:
 *   - Normal 4-member household (A creates ৳4,000 Paid By B -> B=+৳3,000, A/C/D=-৳1,000)
 *   - Self-paid expense (A creates & pays ৳4,000 -> A=+৳3,000, B/C/D=-৳1,000)
 *   - Combined Group A+B with A or B as Paid By (Group=+৳2,000 [+৳4,000 credit - ৳2,000 shares], C/D=-৳1,000)
 *   - Combined Group charged 2 shares when normal member pays
 *   - Negative balances & unrestricted deficit operations
 *   - Odd-paisa deterministic rounding & zero drift
 *   - Peer-approved Edit (amount change & Paid By reassignment across normal <-> Combined Group)
 *   - Peer-approved Delete (soft-reversal preserving history & audit trail)
 *   - Combine & Uncombine compatibility (50/50 split, zero credit duplication, preserved attribution)
 *   - Duplicate submission / idempotency & concurrent double-approval protection
 *   - Accounting separation (Admin Deposit vs Expense Payer Credit vs Expense Share) & Mongoose schema guards
 *   - Monthly carry-forward continuity across Jan/Feb/Mar
 *   - Main Dashboard, Individual Member Dashboard, Combined Group Dashboard & Transaction Details API contracts
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';
import { signAccessToken } from '../src/services/token.service.js';
import {
  ROLES,
  USER_STATUSES,
  TRANSACTION_TYPES,
  TRANSACTION_STATUSES,
  COMBINED_GROUP_STATUSES,
  REQUEST_STATUSES,
  AUDIT_ACTIONS,
  User,
  Household,
  Membership,
  CombinedGroup,
  Transaction,
  ApprovalRequest,
  Notification,
  AuditLog
} from '../src/models/index.js';
import {
  verifyLedgerReconciliation,
  computeMonthlyCarryForwardReport
} from '../src/services/financialEngine.service.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5091',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_payer_credit_regression?replicaSet=rs0',
  JWT_SECRET: 'regression-access-secret-key-minimum-32-chars-01',
  JWT_REFRESH_SECRET: 'regression-refresh-secret-key-minimum-32-chars-02',
  JWT_RESTRICTED_SECRET: 'regression-restricted-secret-key-minimum-32-chars-03',
  BCRYPT_SALT_ROUNDS: '10',
  CORS_ORIGINS: '*'
});

function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or') {
      if (!cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$and') {
      if (!cond.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }

    let val = doc[key];
    if (key === 'shares.memberId') {
      const shareIds = (doc.shares || []).map((s) => String(s.memberId));
      if (cond && typeof cond === 'object' && cond.$in) {
        const set = new Set(cond.$in.map((x) => String(x)));
        if (!shareIds.some((id) => set.has(id))) return false;
      } else if (!shareIds.includes(String(cond))) {
        return false;
      }
      continue;
    }

    if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof RegExp)) {
      if (cond.$in) {
        const set = new Set(cond.$in.map((x) => String(x)));
        if (Array.isArray(val)) {
          if (!val.some((item) => set.has(String(item)))) return false;
        } else if (!set.has(String(val))) {
          return false;
        }
      }
      if (cond.$ne !== undefined && String(val) === String(cond.$ne)) return false;
      if (cond.$gte !== undefined && String(val) < String(cond.$gte)) return false;
      if (cond.$lte !== undefined && String(val) > String(cond.$lte)) return false;
      continue;
    }

    if (cond instanceof RegExp) {
      if (!cond.test(String(val || ''))) return false;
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

function makeQuery(resultFn) {
  let sortSpec = null;
  let skipCount = 0;
  let limitCount = null;
  let leanMode = false;

  const exec = async () => {
    let res = typeof resultFn === 'function' ? await resultFn() : resultFn;
    if (Array.isArray(res)) {
      res = [...res];
      if (sortSpec) {
        const entries = Object.entries(sortSpec);
        res.sort((a, b) => {
          for (const [field, dir] of entries) {
            const va = a[field] instanceof Date ? a[field].getTime() : String(a[field] ?? '');
            const vb = b[field] instanceof Date ? b[field].getTime() : String(b[field] ?? '');
            if (va < vb) return dir >= 0 ? -1 : 1;
            if (va > vb) return dir >= 0 ? 1 : -1;
          }
          return 0;
        });
      }
      if (skipCount) res = res.slice(skipCount);
      if (limitCount !== null) res = res.slice(0, limitCount);
      return leanMode ? res.map((item) => (item?.toObject ? item.toObject() : { ...item })) : res;
    }
    if (!res) return null;
    return leanMode ? (res?.toObject ? res.toObject() : { ...res }) : res;
  };

  return {
    session() { return this; },
    populate() { return this; },
    sort(s) { sortSpec = s; return this; },
    skip(n) { skipCount = n; return this; },
    limit(n) { limitCount = n; return this; },
    lean() { leanMode = true; return this; },
    then(resolve, reject) { return exec().then(resolve, reject); }
  };
}

describe('Critical Bug Fix Regression Suite — Expense Payer Credit & Combined Member Balance', () => {
  const originals = {};
  let app;
  let store;
  let householdId;

  let userA;
  let userB;
  let userC;
  let userD;
  let memA;
  let memB;
  let memC;
  let memD;
  let tokenA;
  let tokenB;
  let tokenC;
  let tokenD;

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

  function tokenFor(user, membership) {
    return signAccessToken(
      {
        userId: user._id,
        householdId,
        membershipId: membership._id,
        role: membership.role,
        tokenVersion: 0
      },
      testConfig.jwt
    );
  }

  function memberById(id) {
    return store.memberships.find((m) => String(m._id) === String(id));
  }

  beforeEach(() => {
    app = createApp(testConfig);
    householdId = new mongoose.Types.ObjectId();

    const makeUser = (name, email, role) => ({
      _id: new mongoose.Types.ObjectId(),
      fullName: name,
      email,
      role,
      status: USER_STATUSES.ACTIVE,
      isGlobalActive: true,
      activeHouseholdId: householdId,
      tokenVersion: 0,
      mustChangePassword: false
    });

    const makeMember = (user, role, avatarColorIndex) => ({
      _id: new mongoose.Types.ObjectId(),
      householdId,
      userId: user._id,
      displayName: user.fullName,
      role,
      isActive: true,
      joiningDate: '2026-01-01',
      deactivatedDate: '',
      avatarColorIndex,
      totalDepositsPaisa: 0,
      totalExpensePayerCreditPaisa: 0,
      totalExpenseSharePaisa: 0,
      netSettlementTransferPaisa: 0,
      currentBalancePaisa: 0,
      activeCombinedGroupId: null
    });

    userA = makeUser('Member A', 'a@house.test', ROLES.ADMIN);
    userB = makeUser('Member B', 'b@house.test', ROLES.MEMBER);
    userC = makeUser('Member C', 'c@house.test', ROLES.MEMBER);
    userD = makeUser('Member D', 'd@house.test', ROLES.MEMBER);

    memA = makeMember(userA, ROLES.ADMIN, 0);
    memB = makeMember(userB, ROLES.MEMBER, 1);
    memC = makeMember(userC, ROLES.MEMBER, 2);
    memD = makeMember(userD, ROLES.MEMBER, 3);

    tokenA = tokenFor(userA, memA);
    tokenB = tokenFor(userB, memB);
    tokenC = tokenFor(userC, memC);
    tokenD = tokenFor(userD, memD);

    store = {
      households: [
        {
          _id: householdId,
          name: 'HouseLedger Regression Flat',
          currencyCode: 'BDT',
          currencySymbol: '৳',
          inviteCode: 'HL-REG001',
          createdByUserId: userA._id
        }
      ],
      users: [userA, userB, userC, userD],
      memberships: [memA, memB, memC, memD],
      combinedGroups: [],
      transactions: [],
      approvalRequests: [],
      notifications: [],
      auditLogs: []
    };

    originals.startSession = mongoose.startSession;
    originals.userFindById = User.findById;
    originals.householdFindById = Household.findById;
    originals.membershipFind = Membership.find;
    originals.membershipFindOne = Membership.findOne;
    originals.membershipBulkWrite = Membership.bulkWrite;
    originals.membershipUpdateMany = Membership.updateMany;
    originals.cgFind = CombinedGroup.find;
    originals.cgFindOne = CombinedGroup.findOne;
    originals.cgCreate = CombinedGroup.create;
    originals.txFind = Transaction.find;
    originals.txFindOne = Transaction.findOne;
    originals.txCount = Transaction.countDocuments;
    originals.txCreate = Transaction.create;
    originals.approvalFind = ApprovalRequest.find;
    originals.approvalFindOne = ApprovalRequest.findOne;
    originals.approvalCount = ApprovalRequest.countDocuments;
    originals.approvalCreate = ApprovalRequest.create;
    originals.approvalFindOneAndUpdate = ApprovalRequest.findOneAndUpdate;
    originals.notifCreate = Notification.create;
    originals.notifCount = Notification.countDocuments;
    originals.auditCreate = AuditLog.create;

    mongoose.startSession = async () => ({
      async withTransaction(fn) {
        return fn();
      },
      async endSession() {}
    });

    User.findById = (id) => makeQuery(() => store.users.find((u) => String(u._id) === String(id)) || null);
    Household.findById = (id) => makeQuery(() => store.households.find((h) => String(h._id) === String(id)) || null);

    Membership.find = (filter) => makeQuery(() => store.memberships.filter((m) => matchesFilter(m, filter)));
    Membership.findOne = (filter) => makeQuery(() => store.memberships.find((m) => matchesFilter(m, filter)) || null);
    Membership.bulkWrite = async (ops) => {
      for (const op of ops) {
        const target = store.memberships.find((m) => String(m._id) === String(op.updateOne.filter._id));
        if (target) Object.assign(target, op.updateOne.update.$set);
      }
      return { modifiedCount: ops.length };
    };
    Membership.updateMany = async (filter, update) => {
      let modifiedCount = 0;
      for (const m of store.memberships) {
        if (matchesFilter(m, filter)) {
          Object.assign(m, update.$set || {});
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    };

    CombinedGroup.find = (filter) =>
      makeQuery(() => store.combinedGroups.filter((g) => matchesFilter(g, filter)).map((g) => wrapMutableDoc(g, 'combinedGroups')));
    CombinedGroup.findOne = (filter) =>
      makeQuery(() => {
        const found = store.combinedGroups.find((g) => matchesFilter(g, filter));
        return found ? wrapMutableDoc(found, 'combinedGroups') : null;
      });
    CombinedGroup.create = async (docs) => {
      const created = [];
      for (const raw of Array.isArray(docs) ? docs : [docs]) {
        const doc = new CombinedGroup(raw);
        await doc.validate();
        const plain = doc.toObject();
        store.combinedGroups.push(plain);
        created.push(wrapMutableDoc(plain, 'combinedGroups'));
      }
      return created;
    };

    Transaction.find = (filter) =>
      makeQuery(() => store.transactions.filter((t) => matchesFilter(t, filter)).map((t) => wrapMutableDoc(t, 'transactions')));
    Transaction.findOne = (filter) =>
      makeQuery(() => {
        const found = store.transactions.find((t) => matchesFilter(t, filter));
        return found ? wrapMutableDoc(found, 'transactions') : null;
      });
    Transaction.countDocuments = async (filter) => store.transactions.filter((t) => matchesFilter(t, filter)).length;
    Transaction.create = async (docs) => {
      const created = [];
      for (const raw of Array.isArray(docs) ? docs : [docs]) {
        const doc = new Transaction(raw);
        await doc.validate();
        const plain = doc.toObject();
        store.transactions.push(plain);
        created.push(wrapMutableDoc(plain, 'transactions'));
      }
      return created;
    };

    ApprovalRequest.find = (filter) =>
      makeQuery(() => store.approvalRequests.filter((r) => matchesFilter(r, filter)));
    ApprovalRequest.findOne = (filter) =>
      makeQuery(() => store.approvalRequests.find((r) => matchesFilter(r, filter)) || null);
    ApprovalRequest.countDocuments = async (filter) =>
      store.approvalRequests.filter((r) => matchesFilter(r, filter)).length;
    ApprovalRequest.create = async (docs) => {
      const created = [];
      for (const raw of Array.isArray(docs) ? docs : [docs]) {
        const plain = {
          _id: new mongoose.Types.ObjectId(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...raw
        };
        store.approvalRequests.push(plain);
        created.push(wrapMutableDoc(plain, 'approvalRequests'));
      }
      return created;
    };
    ApprovalRequest.findOneAndUpdate = (filter, update) =>
      makeQuery(() => {
        const found = store.approvalRequests.find((r) => matchesFilter(r, filter));
        if (!found) return null;
        Object.assign(found, update.$set || {}, { updatedAt: new Date() });
        return wrapMutableDoc(found, 'approvalRequests');
      });

    Notification.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      return list.map((n) => {
        const record = {
          _id: new mongoose.Types.ObjectId(),
          eventId: `evt_${store.notifications.length + 1}`,
          isRead: false,
          createdAt: new Date(),
          ...n
        };
        store.notifications.push(record);
        return { ...record, toObject: () => ({ ...record }) };
      });
    };
    Notification.countDocuments = async (filter) =>
      store.notifications.filter((n) => matchesFilter(n, filter)).length;

    AuditLog.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      for (const item of list) {
        store.auditLogs.push({ _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...item });
      }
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
    Membership.updateMany = originals.membershipUpdateMany;
    CombinedGroup.find = originals.cgFind;
    CombinedGroup.findOne = originals.cgFindOne;
    CombinedGroup.create = originals.cgCreate;
    Transaction.find = originals.txFind;
    Transaction.findOne = originals.txFindOne;
    Transaction.countDocuments = originals.txCount;
    Transaction.create = originals.txCreate;
    ApprovalRequest.find = originals.approvalFind;
    ApprovalRequest.findOne = originals.approvalFindOne;
    ApprovalRequest.countDocuments = originals.approvalCount;
    ApprovalRequest.create = originals.approvalCreate;
    ApprovalRequest.findOneAndUpdate = originals.approvalFindOneAndUpdate;
    Notification.create = originals.notifCreate;
    Notification.countDocuments = originals.notifCount;
    AuditLog.create = originals.auditCreate;
  });

  // =========================================================================
  // SCENARIO 1: Normal Member creates expense where ANOTHER member is Paid By
  // =========================================================================
  it('Scenario 1: Normal 4-member example (A creates ৳4,000 Paid By B -> B=+৳3,000, A/C/D=-৳1,000, separate from Admin Deposit)', async () => {
    const res = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-05',
        paidByMemberId: String(memB._id)
      })
      .expect(201);

    const tx = res.body.data;
    assert.equal(tx.amountPaisa, 400_000);
    assert.equal(tx.payerCreditPaisa, 400_000);
    assert.equal(tx.payerCombinedGroupId, null);
    assert.equal(tx.paidByName, 'Member B');
    assert.equal(tx.createdByName, 'Member A');
    assert.equal(tx.shares.length, 4);

    // Exact required table verification:
    // Member A (Creator, NOT Payer): 0 credit, -100,000 share => -100,000
    assert.equal(memberById(memA._id).totalDepositsPaisa, 0);
    assert.equal(memberById(memA._id).totalExpensePayerCreditPaisa, 0);
    assert.equal(memberById(memA._id).totalExpenseSharePaisa, 100_000);
    assert.equal(memberById(memA._id).currentBalancePaisa, -100_000);

    // Member B (Paid By): +400,000 payer credit, -100,000 share => +300,000; Admin Deposit stays 0!
    assert.equal(memberById(memB._id).totalDepositsPaisa, 0);
    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 400_000);
    assert.equal(memberById(memB._id).totalExpenseSharePaisa, 100_000);
    assert.equal(memberById(memB._id).currentBalancePaisa, 300_000);

    // Member C & D: 0 credit, -100,000 share => -100,000
    assert.equal(memberById(memC._id).currentBalancePaisa, -100_000);
    assert.equal(memberById(memD._id).currentBalancePaisa, -100_000);

    const rec = verifyLedgerReconciliation(store.memberships, store.transactions);
    assert.equal(rec.isBalanced, true);
    assert.equal(rec.computed.totalDepositsPaisa, 0);
    assert.equal(rec.computed.totalExpensePayerCreditsPaisa, 400_000);
    assert.equal(rec.computed.totalExpensesPaisa, 400_000);
    assert.equal(rec.computed.totalHouseholdBalancePaisa, 0);
  });

  // =========================================================================
  // SCENARIO 2: Normal Member creates expense where SAME member is Paid By
  // =========================================================================
  it('Scenario 2: Normal member self-paid expense (A creates & pays ৳4,000 -> A=+৳3,000, B/C/D=-৳1,000)', async () => {
    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Self-Paid Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-06',
        paidByMemberId: String(memA._id)
      })
      .expect(201);

    assert.equal(memberById(memA._id).totalExpensePayerCreditPaisa, 400_000);
    assert.equal(memberById(memA._id).totalExpenseSharePaisa, 100_000);
    assert.equal(memberById(memA._id).currentBalancePaisa, 300_000);
    assert.equal(memberById(memB._id).currentBalancePaisa, -100_000);
    assert.equal(memberById(memC._id).currentBalancePaisa, -100_000);
    assert.equal(memberById(memD._id).currentBalancePaisa, -100_000);
  });

  // =========================================================================
  // SCENARIO 3: Combined Group A+B — Member A is Paid By (Exact Prompt Example)
  // =========================================================================
  it('Scenario 3: Combined Group A+B example (C creates ৳4,000 Paid By A -> Group A+B=+৳2,000 [+৳4k credit - ৳2k shares], C=-৳1k, D=-৳1k, zero duplicate credit)', async () => {
    const cgRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [String(memA._id), String(memB._id)], name: 'Combined Group A+B' })
      .expect(201);
    const groupId = cgRes.body.data.id;

    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        title: 'Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-07',
        paidByMemberId: String(memA._id)
      })
      .expect(201);

    const tx = expRes.body.data;
    assert.equal(tx.payerCreditPaisa, 400_000);
    assert.equal(String(tx.payerCombinedGroupId), groupId);
    assert.equal(tx.paidByName, 'Member A');
    assert.equal(tx.createdByName, 'Member C');

    // Verify NO duplicate credit to Member B
    assert.equal(memberById(memA._id).totalExpensePayerCreditPaisa, 400_000);
    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 0);

    // Verify Main Household Dashboard shows Combined Group A+B = +200,000, C = -100,000, D = -100,000
    const dashRes = await request(app)
      .get('/api/v1/dashboards/household?yearMonth=2026-04')
      .set('Authorization', `Bearer ${tokenC}`)
      .expect(200);

    const dash = dashRes.body.data;
    assert.equal(dash.reconciliation.isBalanced, true);
    assert.equal(dash.financialSummary.totalDepositsPaisa, 0);
    assert.equal(dash.financialSummary.totalExpensePayerCreditsPaisa, 400_000);
    assert.equal(dash.financialSummary.totalExpensesPaisa, 400_000);
    assert.equal(dash.financialSummary.totalHouseholdBalancePaisa, 0);

    const groupRow = dash.displayBalances.find((row) => row.entityType === 'COMBINED_GROUP');
    assert.equal(groupRow.totalDepositsPaisa, 0);
    assert.equal(groupRow.totalExpensePayerCreditPaisa, 400_000);
    assert.equal(groupRow.totalExpenseSharePaisa, 200_000);
    assert.equal(groupRow.currentBalancePaisa, 200_000);

    const cRow = dash.displayBalances.find((row) => row.id === String(memC._id));
    const dRow = dash.displayBalances.find((row) => row.id === String(memD._id));
    assert.equal(cRow.currentBalancePaisa, -100_000);
    assert.equal(dRow.currentBalancePaisa, -100_000);
  });

  // =========================================================================
  // SCENARIO 4: Combined Group A+B — Second Member B is Paid By
  // =========================================================================
  it('Scenario 4: Combined Group second member B as Paid By credits Group A+B once and preserves Member B payer identity', async () => {
    const cgRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [String(memA._id), String(memB._id)], name: 'Combined Group A+B' })
      .expect(201);
    const groupId = cgRes.body.data.id;

    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenD}`)
      .send({
        title: 'Electricity Bill',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-08',
        paidByMemberId: String(memB._id)
      })
      .expect(201);

    assert.equal(expRes.body.data.paidByName, 'Member B');
    assert.equal(expRes.body.data.createdByName, 'Member D');
    assert.equal(String(expRes.body.data.payerCombinedGroupId), groupId);
    assert.equal(memberById(memA._id).totalExpensePayerCreditPaisa, 0);
    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 400_000);

    const groupDash = (
      await request(app)
        .get(`/api/v1/dashboards/combined-groups/${groupId}?yearMonth=2026-04`)
        .set('Authorization', `Bearer ${tokenB}`)
        .expect(200)
    ).body.data;

    assert.equal(groupDash.combinedGroup.totalExpensePayerCreditPaisa, 400_000);
    assert.equal(groupDash.combinedGroup.totalExpenseSharePaisa, 200_000);
    assert.equal(groupDash.combinedGroup.currentBalancePaisa, 200_000);
    assert.equal(groupDash.transactions.length, 1);
    assert.equal(groupDash.transactions[0].paidByName, 'Member B');
    assert.equal(groupDash.transactions[0].createdByName, 'Member D');
    assert.equal(groupDash.transactions[0].groupImpact.payerCreditPaisa, 400_000);
    assert.equal(groupDash.transactions[0].groupImpact.combinedSharePaisa, 200_000);
    assert.equal(groupDash.transactions[0].groupImpact.signedImpactPaisa, 200_000);
  });

  // =========================================================================
  // SCENARIO 5: Normal Member Pays While Combined Group A+B Exists
  // =========================================================================
  it('Scenario 5: Combined Group A+B receives 0 credit and -2 shares when normal Member C is Paid By', async () => {
    const cgRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [String(memA._id), String(memB._id)], name: 'Combined Group A+B' })
      .expect(201);
    const groupId = cgRes.body.data.id;

    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Water Bill',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-09',
        paidByMemberId: String(memC._id)
      })
      .expect(201);

    const groupDash = (
      await request(app)
        .get(`/api/v1/dashboards/combined-groups/${groupId}?yearMonth=2026-04`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200)
    ).body.data;

    assert.equal(groupDash.combinedGroup.totalExpensePayerCreditPaisa, 0);
    assert.equal(groupDash.combinedGroup.totalExpenseSharePaisa, 200_000);
    assert.equal(groupDash.combinedGroup.currentBalancePaisa, -200_000);
    assert.equal(groupDash.transactions[0].groupImpact.entryCategory, 'EXPENSE_SHARE_DEDUCTION');
    assert.equal(groupDash.transactions[0].groupImpact.signedImpactPaisa, -200_000);

    assert.equal(memberById(memC._id).currentBalancePaisa, 300_000);
    assert.equal(memberById(memD._id).currentBalancePaisa, -100_000);
  });

  // =========================================================================
  // SCENARIO 6: Negative Balances Remain Unrestricted & Recover Cleanly
  // =========================================================================
  it('Scenario 6: Negative-balance member can still log expenses, view dashboards, and recover via payer credit or deposit', async () => {
    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Initial Market',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-01',
        paidByMemberId: String(memA._id)
      })
      .expect(201);

    // Member D is now at -100,000 paisa
    assert.equal(memberById(memD._id).currentBalancePaisa, -100_000);

    // Member D can still submit a new expense paid by Member D to recover into positive territory
    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenD}`)
      .send({
        title: 'Recovery Market',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-02',
        paidByMemberId: String(memD._id)
      })
      .expect(201);

    // Member D: -100,000 + 400,000 - 100,000 = +200,000
    assert.equal(memberById(memD._id).currentBalancePaisa, 200_000);
    assert.equal(memberById(memA._id).currentBalancePaisa, 200_000);
    assert.equal(memberById(memB._id).currentBalancePaisa, -200_000);
    assert.equal(memberById(memC._id).currentBalancePaisa, -200_000);
  });

  // =========================================================================
  // SCENARIO 7: Odd-Paisa Deterministic Splitting & Zero Drift
  // =========================================================================
  it('Scenario 7: Odd-paisa expense (৳100.01 = 10,001 paisa) conserves every paisa with 0 net household drift', async () => {
    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        title: 'Odd Paisa Hardware',
        amountPaisa: 10_001,
        effectiveDate: '2026-04-10',
        paidByMemberId: String(memB._id)
      })
      .expect(201);

    const shares = expRes.body.data.shares;
    const shareValues = shares.map((s) => s.sharePaisa).sort((a, b) => b - a);
    assert.deepEqual(shareValues, [2501, 2500, 2500, 2500]);
    assert.equal(shareValues.reduce((s, x) => s + x, 0), 10_001);

    const bShare = shares.find((s) => String(s.memberId) === String(memB._id)).sharePaisa;
    assert.equal(memberById(memB._id).currentBalancePaisa, 10_001 - bShare);

    const rec = verifyLedgerReconciliation(store.memberships, store.transactions);
    assert.equal(rec.isBalanced, true);
    assert.equal(rec.computed.totalHouseholdBalancePaisa, 0);
  });

  // =========================================================================
  // SCENARIO 8: Approved Expense Edit — Amount Change
  // =========================================================================
  it('Scenario 8: Approved Expense Edit (৳4,000 -> ৳6,000) reverses original payer credit & shares and applies updated values', async () => {
    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-05',
        paidByMemberId: String(memB._id)
      })
      .expect(201);
    const txId = String(expRes.body.data._id);

    // Member C requests edit: 400,000 -> 600,000
    const editReq = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        transactionId: txId,
        reason: 'Actual receipt total was 6,000 BDT',
        proposedChanges: { amountPaisa: 600_000 }
      })
      .expect(201);

    // Member D (neither creator A nor requester C) approves
    const approveRes = await request(app)
      .post(`/api/v1/approvals/${editReq.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokenD}`)
      .send({ decisionNote: 'Verified receipt' })
      .expect(200);

    assert.equal(approveRes.body.data.transaction.amountPaisa, 600_000);
    assert.equal(approveRes.body.data.transaction.payerCreditPaisa, 600_000);
    assert.equal(approveRes.body.data.transaction.revisionCount, 1);

    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 600_000);
    assert.equal(memberById(memB._id).totalExpenseSharePaisa, 150_000);
    assert.equal(memberById(memB._id).currentBalancePaisa, 450_000);
    assert.equal(memberById(memA._id).currentBalancePaisa, -150_000);
    assert.equal(memberById(memC._id).currentBalancePaisa, -150_000);
    assert.equal(memberById(memD._id).currentBalancePaisa, -150_000);

    const audit = store.auditLogs.find((a) => a.action === AUDIT_ACTIONS.REQUEST_APPROVED);
    assert.equal(audit.beforeState.amountPaisa, 400_000);
    assert.equal(audit.beforeState.payerCreditPaisa, 400_000);
    assert.equal(audit.afterState.amountPaisa, 600_000);
    assert.equal(audit.afterState.payerCreditPaisa, 600_000);
  });

  // =========================================================================
  // SCENARIO 9: Approved Expense Edit — Paid By Reassignment (Normal <-> Combined Group)
  // =========================================================================
  it('Scenario 9: Approved Expense Edit reassigning Paid By between normal member and Combined Group member transfers credit cleanly with zero duplication', async () => {
    const cgRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [String(memA._id), String(memB._id)], name: 'Combined Group A+B' })
      .expect(201);
    const groupId = cgRes.body.data.id;

    // Step 1: Member A creates ৳4,000 expense Paid By Member C (normal member)
    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Kitchen Appliances',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-06',
        paidByMemberId: String(memC._id)
      })
      .expect(201);
    const txId = String(expRes.body.data._id);
    assert.equal(memberById(memC._id).totalExpensePayerCreditPaisa, 400_000);
    assert.equal(memberById(memA._id).totalExpensePayerCreditPaisa, 0);

    // Step 2: Member B requests edit: Paid By C -> Member A (in Combined Group A+B) AND amount ৳4,000 -> ৳8,000
    const editReq1 = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        transactionId: txId,
        reason: 'Member A actually paid 8,000 BDT at checkout',
        proposedChanges: { amountPaisa: 800_000, paidByMemberId: String(memA._id) }
      })
      .expect(201);

    // Member D approves
    const approve1 = await request(app)
      .post(`/api/v1/approvals/${editReq1.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokenD}`)
      .send({ decisionNote: 'Confirmed with Member A' })
      .expect(200);

    assert.equal(approve1.body.data.transaction.paidByName, 'Member A');
    assert.equal(String(approve1.body.data.transaction.payerCombinedGroupId), groupId);
    assert.equal(approve1.body.data.transaction.payerCreditPaisa, 800_000);

    // C's old credit completely reversed; Group A+B has +800k credit once and -400k (2 shares) = +400k
    assert.equal(memberById(memC._id).totalExpensePayerCreditPaisa, 0);
    assert.equal(memberById(memC._id).currentBalancePaisa, -200_000);
    assert.equal(memberById(memA._id).totalExpensePayerCreditPaisa, 800_000);
    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 0);
    assert.equal(
      memberById(memA._id).currentBalancePaisa + memberById(memB._id).currentBalancePaisa,
      400_000
    );

    // Step 3: Edit Paid By back from Combined Group member A to normal member D
    const editReq2 = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        transactionId: txId,
        reason: 'Actually reimbursed directly by Member D at store',
        proposedChanges: { paidByMemberId: String(memD._id) }
      })
      .expect(201);

    const approve2 = await request(app)
      .post(`/api/v1/approvals/${editReq2.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ decisionNote: 'Confirmed' })
      .expect(200);

    assert.equal(approve2.body.data.transaction.paidByName, 'Member D');
    assert.equal(approve2.body.data.transaction.payerCombinedGroupId, null);
    assert.equal(memberById(memA._id).totalExpensePayerCreditPaisa, 0);
    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 0);
    assert.equal(memberById(memD._id).totalExpensePayerCreditPaisa, 800_000);
    assert.equal(memberById(memD._id).currentBalancePaisa, 600_000);
    assert.equal(
      memberById(memA._id).currentBalancePaisa + memberById(memB._id).currentBalancePaisa,
      -400_000
    );
  });

  // =========================================================================
  // SCENARIO 10: Approved Expense Delete (Soft Reversal)
  // =========================================================================
  it('Scenario 10: Approved Expense Delete soft-reverses payer credit & shares while preserving transaction and audit history', async () => {
    const cgRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [String(memA._id), String(memB._id)], name: 'Combined Group A+B' })
      .expect(201);

    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        title: 'Duplicate Grocery Entry',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-07',
        paidByMemberId: String(memA._id)
      })
      .expect(201);
    const txId = String(expRes.body.data._id);

    const delReq = await request(app)
      .post('/api/v1/approvals/delete')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ transactionId: txId, reason: 'Accidental duplicate entry' })
      .expect(201);

    const approveDel = await request(app)
      .post(`/api/v1/approvals/${delReq.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokenD}`)
      .send({ decisionNote: 'Verified duplicate' })
      .expect(200);

    assert.equal(approveDel.body.data.transaction.status, TRANSACTION_STATUSES.REVERSED);
    // Record is preserved (never silently deleted)
    assert.equal(store.transactions.length, 1);
    assert.equal(store.transactions[0].status, TRANSACTION_STATUSES.REVERSED);

    // Every member's payer credit, share, and balance return cleanly to 0
    for (const m of store.memberships) {
      assert.equal(m.totalExpensePayerCreditPaisa, 0);
      assert.equal(m.totalExpenseSharePaisa, 0);
      assert.equal(m.currentBalancePaisa, 0);
    }

    // Duplicate approval on already-reversed request returns 409 (no double reversal)
    await request(app)
      .post(`/api/v1/approvals/${delReq.body.data._id}/approve`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(409);

    // Group balance also returned to 0
    const groupDash = (
      await request(app)
        .get(`/api/v1/dashboards/combined-groups/${cgRes.body.data.id}?yearMonth=2026-04`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200)
    ).body.data;
    assert.equal(groupDash.combinedGroup.currentBalancePaisa, 0);
    assert.equal(groupDash.transactions[0].groupImpact.signedImpactPaisa, 0);
  });

  // =========================================================================
  // SCENARIO 11: Combine & Uncombine Compatibility
  // =========================================================================
  it('Scenario 11: Combine -> Expense Paid By A -> Uncombine splits balance 50/50 with zero credit duplication & preserved attribution', async () => {
    const cgRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [String(memA._id), String(memB._id)], name: 'Combined Group A+B' })
      .expect(201);
    const groupId = cgRes.body.data.id;

    // Admin Deposit ৳1,000 (100,000 paisa) to Member A
    await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        targetMemberId: String(memA._id),
        amountPaisa: 100_000,
        effectiveDate: '2026-04-01',
        title: 'Admin Pool Deposit'
      })
      .expect(201);

    // Member C creates ৳4,000 (400,000 paisa) expense Paid By Member A
    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        title: 'Monthly Pantry',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-05',
        paidByMemberId: String(memA._id)
      })
      .expect(201);
    const expId = String(expRes.body.data._id);

    // Before uncombine:
    // A = 100k dep + 400k credit - 100k share = +400,000
    // B = 0 dep + 0 credit - 100k share = -100,000
    // Combined A+B = +300,000 -> Uncombine 50/50 split => +150,000 each (Transfer A -> B = 250,000)
    const uncombineRes = await request(app)
      .post(`/api/v1/combined-groups/${groupId}/uncombine`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);

    assert.equal(uncombineRes.body.data.combinedGroup.status, COMBINED_GROUP_STATUSES.UNCOMBINED);
    assert.equal(uncombineRes.body.data.settlementTransaction.amountPaisa, 250_000);
    assert.equal(memberById(memA._id).currentBalancePaisa, 150_000);
    assert.equal(memberById(memB._id).currentBalancePaisa, 150_000);
    assert.equal(memberById(memC._id).currentBalancePaisa, -100_000);
    assert.equal(memberById(memD._id).currentBalancePaisa, -100_000);

    // Zero credit duplication during uncombine; household balance still equals total Admin Deposits (100,000)
    const rec = verifyLedgerReconciliation(store.memberships, store.transactions);
    assert.equal(rec.isBalanced, true);
    assert.equal(rec.computed.totalDepositsPaisa, 100_000);
    assert.equal(rec.computed.totalExpensePayerCreditsPaisa, 400_000);
    assert.equal(rec.computed.totalExpensesPaisa, 400_000);
    assert.equal(rec.computed.totalHouseholdBalancePaisa, 100_000);

    // Historical expense retains original Paid By (Member A) & Created By (Member C)
    const detailRes = await request(app)
      .get(`/api/v1/transactions/${expId}`)
      .set('Authorization', `Bearer ${tokenC}`)
      .expect(200);
    assert.equal(detailRes.body.data.transaction.paidByName, 'Member A');
    assert.equal(detailRes.body.data.transaction.createdByName, 'Member C');
  });

  // =========================================================================
  // SCENARIO 12: Idempotency & Concurrent Double-Approval Protection
  // =========================================================================
  it('Scenario 12: Prevents duplicate payer credits via Idempotency-Key and concurrent double approval', async () => {
    const first = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', 'unique-grocery-key-01')
      .send({
        title: 'Idempotent Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-05',
        paidByMemberId: String(memB._id)
      })
      .expect(201);

    const retry = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', 'unique-grocery-key-01')
      .send({
        title: 'Idempotent Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-05',
        paidByMemberId: String(memB._id)
      })
      .expect(200);

    assert.equal(String(retry.body.data._id), String(first.body.data._id));
    assert.equal(store.transactions.length, 1);
    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 400_000);

    // Concurrent approval race on Edit request
    const editReq = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        transactionId: String(first.body.data._id),
        reason: 'Update to 5,000 BDT',
        proposedChanges: { amountPaisa: 500_000 }
      })
      .expect(201);

    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/v1/approvals/${editReq.body.data._id}/approve`)
        .set('Authorization', `Bearer ${tokenC}`)
        .send({ decisionNote: 'C approves' }),
      request(app)
        .post(`/api/v1/approvals/${editReq.body.data._id}/approve`)
        .set('Authorization', `Bearer ${tokenD}`)
        .send({ decisionNote: 'D approves' })
    ]);

    assert.deepEqual([r1.status, r2.status].sort((a, b) => a - b), [200, 409]);
    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 500_000);
  });

  // =========================================================================
  // SCENARIO 13: Accounting Separation & Schema Guards
  // =========================================================================
  it('Scenario 13: Keeps Admin Deposits strictly separate from Expense Payer Credits and enforces Mongoose schema invariants', async () => {
    // Mongoose schema guard: DEPOSIT cannot carry payerCreditPaisa > 0
    const badDeposit = new Transaction({
      householdId,
      type: TRANSACTION_TYPES.DEPOSIT,
      status: TRANSACTION_STATUSES.ACTIVE,
      title: 'Invalid Deposit With Payer Credit',
      amountPaisa: 100_000,
      payerCreditPaisa: 100_000,
      effectiveDate: '2026-04-01',
      yearMonth: '2026-04',
      targetMemberId: memA._id,
      targetMemberName: 'Member A',
      createdByUserId: userA._id,
      createdByMemberId: memA._id,
      createdByName: 'Member A'
    });
    await assert.rejects(() => badDeposit.validate(), /must not have payerCreditPaisa/);

    // Real Deposit + Real Expense
    await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        targetMemberId: String(memA._id),
        amountPaisa: 250_000,
        effectiveDate: '2026-04-01',
        title: 'Admin Deposit A'
      })
      .expect(201);

    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Shared Rent Supplies',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-02',
        paidByMemberId: String(memB._id)
      })
      .expect(201);

    const dash = (
      await request(app)
        .get('/api/v1/dashboards/household?yearMonth=2026-04')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200)
    ).body.data;

    // Admin Deposits strictly 250,000 (NOT 650,000!)
    assert.equal(dash.financialSummary.totalDepositsPaisa, 250_000);
    assert.equal(dash.financialSummary.totalExpensePayerCreditsPaisa, 400_000);
    assert.equal(dash.financialSummary.totalExpensesPaisa, 400_000);
    assert.equal(dash.financialSummary.totalHouseholdBalancePaisa, 250_000);
    assert.equal(dash.reconciliation.expenseNetImpactPaisa, 0);
    assert.equal(dash.reconciliation.isBalanced, true);
    // Deposit history list ONLY contains actual Admin Deposits
    assert.equal(dash.depositHistory.length, 1);
    assert.equal(dash.depositHistory[0].title, 'Admin Deposit A');
  });

  // =========================================================================
  // SCENARIO 14: Monthly Carry-Forward Continuity Across Consecutive Months
  // =========================================================================
  it('Scenario 14: Maintains exact Opening(M+1) === Closing(M) carry-forward across Jan, Feb & Mar with payer credits', async () => {
    await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        targetMemberId: String(memA._id),
        amountPaisa: 200_000,
        effectiveDate: '2026-01-05',
        title: 'Jan Deposit'
      })
      .expect(201);

    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Jan Expense',
        amountPaisa: 400_000,
        effectiveDate: '2026-01-15',
        paidByMemberId: String(memB._id)
      })
      .expect(201);

    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        title: 'Feb Expense',
        amountPaisa: 200_000,
        effectiveDate: '2026-02-10',
        paidByMemberId: String(memC._id)
      })
      .expect(201);

    const jan = computeMonthlyCarryForwardReport('2026-01', store.memberships, store.transactions);
    const feb = computeMonthlyCarryForwardReport('2026-02', store.memberships, store.transactions);
    const mar = computeMonthlyCarryForwardReport('2026-03', store.memberships, store.transactions);

    assert.equal(jan.openingBalancePaisa, 0);
    assert.equal(jan.monthlyDepositsPaisa, 200_000);
    assert.equal(jan.monthlyExpensePayerCreditsPaisa, 400_000);
    assert.equal(jan.monthlyExpensesPaisa, 400_000);
    assert.equal(jan.closingBalancePaisa, 200_000);

    assert.equal(feb.openingBalancePaisa, jan.closingBalancePaisa);
    assert.equal(feb.monthlyExpensePayerCreditsPaisa, 200_000);
    assert.equal(feb.monthlyExpensesPaisa, 200_000);
    assert.equal(feb.closingBalancePaisa, 200_000);

    assert.equal(mar.openingBalancePaisa, feb.closingBalancePaisa);
    assert.equal(mar.closingBalancePaisa, 200_000);

    // Member-level carry-forward for Member B (Jan: +400k - 100k = +300k; Feb: +300k - 50k = +250k)
    const janB = jan.memberStatements.find((s) => s.memberId === String(memB._id));
    const febB = feb.memberStatements.find((s) => s.memberId === String(memB._id));
    assert.equal(janB.monthlyExpensePayerCreditPaisa, 400_000);
    assert.equal(janB.closingBalancePaisa, 300_000);
    assert.equal(febB.openingBalancePaisa, 300_000);
    assert.equal(febB.closingBalancePaisa, 250_000);
  });

  // =========================================================================
  // SCENARIO 15: Transaction Details & Member/Group Dashboard Breakdowns
  // =========================================================================
  it('Scenario 15: Exposes distinct Admin Deposit, Expense Payer Credit, and Expense Share categories in Details & Dashboards', async () => {
    const cgRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [String(memA._id), String(memB._id)], name: 'Combined Group A+B' })
      .expect(201);
    const groupId = cgRes.body.data.id;

    await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        targetMemberId: String(memA._id),
        amountPaisa: 100_000,
        effectiveDate: '2026-04-01',
        title: 'April Pool Deposit'
      })
      .expect(201);

    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        title: 'April Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-03',
        paidByMemberId: String(memA._id)
      })
      .expect(201);
    const expId = String(expRes.body.data._id);

    // 1. Transaction Details financialBreakdown
    const detail = (
      await request(app)
        .get(`/api/v1/transactions/${expId}`)
        .set('Authorization', `Bearer ${tokenC}`)
        .expect(200)
    ).body.data;

    assert.equal(detail.financialBreakdown.entryCategory, 'EXPENSE_WITH_PAYER_CREDIT');
    assert.equal(detail.financialBreakdown.payerCreditPaisa, 400_000);
    assert.equal(detail.financialBreakdown.payerCombinedGroupId, groupId);
    assert.equal(detail.financialBreakdown.payerCombinedGroupName, 'Combined Group A+B');
    assert.equal(detail.financialBreakdown.netHouseholdImpactPaisa, 0);
    assert.equal(detail.financialBreakdown.memberImpacts.length, 4);

    const impactA = detail.financialBreakdown.memberImpacts.find((i) => i.memberId === String(memA._id));
    const impactC = detail.financialBreakdown.memberImpacts.find((i) => i.memberId === String(memC._id));
    assert.equal(impactA.isPayer, true);
    assert.equal(impactA.payerCreditPaisa, 400_000);
    assert.equal(impactA.sharePaisa, 100_000);
    assert.equal(impactA.netImpactPaisa, 300_000);
    assert.equal(impactC.isPayer, false);
    assert.equal(impactC.payerCreditPaisa, 0);
    assert.equal(impactC.sharePaisa, 100_000);
    assert.equal(impactC.netImpactPaisa, -100_000);

    // 2. Individual Member Dashboard for Member A distinguishes Admin Deposit vs Expense Payer Credit
    const memberADash = (
      await request(app)
        .get(`/api/v1/dashboards/members/${memA._id}?yearMonth=2026-04`)
        .set('Authorization', `Bearer ${tokenC}`)
        .expect(200)
    ).body.data;
    const depItem = memberADash.transactions.find((t) => t.type === TRANSACTION_TYPES.DEPOSIT);
    const expItem = memberADash.transactions.find((t) => t.type === TRANSACTION_TYPES.EXPENSE);
    assert.equal(depItem.memberImpact.entryCategory, 'ADMIN_DEPOSIT');
    assert.equal(depItem.memberImpact.signedImpactPaisa, 100_000);
    assert.equal(expItem.memberImpact.entryCategory, 'EXPENSE_PAYER_CREDIT_AND_SHARE');
    assert.equal(expItem.memberImpact.payerCreditPaisa, 400_000);
    assert.equal(expItem.memberImpact.sharePaisa, 100_000);
    assert.equal(expItem.memberImpact.signedImpactPaisa, 300_000);

    // 3. Individual Member Dashboard for Member C shows EXPENSE_SHARE_DEDUCTION
    const memberCDash = (
      await request(app)
        .get(`/api/v1/dashboards/members/${memC._id}?yearMonth=2026-04`)
        .set('Authorization', `Bearer ${tokenC}`)
        .expect(200)
    ).body.data;
    assert.equal(memberCDash.transactions[0].memberImpact.entryCategory, 'EXPENSE_SHARE_DEDUCTION');
    assert.equal(memberCDash.transactions[0].memberImpact.payerCreditPaisa, 0);
    assert.equal(memberCDash.transactions[0].memberImpact.signedImpactPaisa, -100_000);

    // 4. Combined Group Dashboard clearly separates Admin Deposit vs Expense Payer Credit + 2 Shares
    const groupDash = (
      await request(app)
        .get(`/api/v1/dashboards/combined-groups/${groupId}?yearMonth=2026-04`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200)
    ).body.data;
    const grpDep = groupDash.transactions.find((t) => t.type === TRANSACTION_TYPES.DEPOSIT);
    const grpExp = groupDash.transactions.find((t) => t.type === TRANSACTION_TYPES.EXPENSE);
    assert.equal(grpDep.groupImpact.entryCategory, 'ADMIN_DEPOSIT');
    assert.equal(grpExp.groupImpact.entryCategory, 'EXPENSE_PAYER_CREDIT_AND_SHARE');
    assert.equal(grpExp.groupImpact.payerCreditPaisa, 400_000);
    assert.equal(grpExp.groupImpact.combinedSharePaisa, 200_000);
    assert.equal(grpExp.groupImpact.signedImpactPaisa, 200_000);
  });

  // =========================================================================
  // SCENARIO 16: /members & /members/:id Live Ledger Consistency (Stale Cache Proof)
  // =========================================================================
  it('Scenario 16: GET /members and GET /members/:id compute live 100% payer credit balances matching all dashboards even if cached Membership fields are stale', async () => {
    // Grocery ৳4,000 paid by B across A, B, C, D
    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-05',
        paidByMemberId: String(memB._id)
      })
      .expect(201);
    const expId = String(expRes.body.data._id);

    // Simulate legacy/stale cached Membership documents in MongoDB where payer credit was never materialized
    for (const m of store.memberships) {
      m.totalExpensePayerCreditPaisa = 0;
      m.currentBalancePaisa = -100_000;
    }

    const [membersRes, memberBRes, dashRes, memberBDashRes, txDetailRes] = await Promise.all([
      request(app).get('/api/v1/members').set('Authorization', `Bearer ${tokenA}`).expect(200),
      request(app).get(`/api/v1/members/${memB._id}`).set('Authorization', `Bearer ${tokenA}`).expect(200),
      request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenA}`).expect(200),
      request(app).get(`/api/v1/dashboards/members/${memB._id}`).set('Authorization', `Bearer ${tokenA}`).expect(200),
      request(app).get(`/api/v1/transactions/${expId}`).set('Authorization', `Bearer ${tokenA}`).expect(200)
    ]);

    const listMembers = membersRes.body.data;
    const listA = listMembers.find((m) => m.id === String(memA._id));
    const listB = listMembers.find((m) => m.id === String(memB._id));
    const listC = listMembers.find((m) => m.id === String(memC._id));
    const listD = listMembers.find((m) => m.id === String(memD._id));

    // Exact 4-member Grocery ৳4,000 Paid By B result across /members
    assert.equal(listA.totalExpensePayerCreditPaisa, 0);
    assert.equal(listA.totalExpenseSharePaisa, 100_000);
    assert.equal(listA.currentBalancePaisa, -100_000);

    assert.equal(listB.totalExpensePayerCreditPaisa, 400_000);
    assert.equal(listB.totalExpenseSharePaisa, 100_000);
    assert.equal(listB.currentBalancePaisa, 300_000);

    assert.equal(listC.totalExpensePayerCreditPaisa, 0);
    assert.equal(listC.totalExpenseSharePaisa, 100_000);
    assert.equal(listC.currentBalancePaisa, -100_000);

    assert.equal(listD.totalExpensePayerCreditPaisa, 0);
    assert.equal(listD.totalExpenseSharePaisa, 100_000);
    assert.equal(listD.currentBalancePaisa, -100_000);

    // /members/:id matches /members, household dashboard, member dashboard, and transaction details
    assert.equal(memberBRes.body.data.totalExpensePayerCreditPaisa, 400_000);
    assert.equal(memberBRes.body.data.currentBalancePaisa, 300_000);
    assert.equal(memberBDashRes.body.data.memberSummary.currentBalancePaisa, 300_000);
    assert.equal(memberBDashRes.body.data.memberSummary.totalExpensePayerCreditPaisa, 400_000);

    const dashB = dashRes.body.data.financialSummary.memberSummaries.find(
      (m) => m.memberId === String(memB._id)
    );
    assert.equal(dashB.currentBalancePaisa, listB.currentBalancePaisa);
    assert.equal(dashB.totalExpensePayerCreditPaisa, listB.totalExpensePayerCreditPaisa);
    assert.equal(txDetailRes.body.data.financialBreakdown.payerCreditPaisa, 400_000);
  });

  // =========================================================================
  // SCENARIO 17: Approval Date-Edit Re-Validates Unchanged Paid By Eligibility
  // =========================================================================
  it('Scenario 17: Approval of expense effectiveDate edit re-validates existing Paid By eligibility inside transaction', async () => {
    const expRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Water Utility',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-10',
        paidByMemberId: String(memB._id)
      })
      .expect(201);
    const expId = String(expRes.body.data._id);

    // Member C proposes moving effectiveDate to 2026-04-05 (valid at submission time)
    const editReq = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        transactionId: expId,
        reason: 'Bill date was April 5',
        proposedChanges: { effectiveDate: '2026-04-05' }
      })
      .expect(201);
    const requestId = String(editReq.body.data._id);

    // Before approval, Member B's eligibility window starts later (e.g., 2026-04-08)
    memberById(memB._id).joiningDate = '2026-04-08';

    await request(app)
      .post(`/api/v1/approvals/${requestId}/approve`)
      .set('Authorization', `Bearer ${tokenD}`)
      .send({ decisionNote: 'Attempt approve' })
      .expect(400);

    // Original expense & balances remain intact
    const tx = store.transactions.find((t) => String(t._id) === expId);
    assert.equal(tx.effectiveDate, '2026-04-10');
    assert.equal(memberById(memB._id).totalExpensePayerCreditPaisa, 400_000);
    assert.equal(memberById(memB._id).currentBalancePaisa, 300_000);
  });

  // =========================================================================
  // SCENARIO 18: Combined Group Idempotency & payerCombinedGroupId Filter
  // =========================================================================
  it('Scenario 18: Repeated identical expense requests with Idempotency-Key credit Combined Group once and match combinedGroupId filter', async () => {
    const cgRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [String(memA._id), String(memB._id)], name: 'A+B Household Pair' })
      .expect(201);
    const groupId = cgRes.body.data.id;

    const payload = {
      title: 'Bulk Rice Bag',
      amountPaisa: 400_000,
      effectiveDate: '2026-04-12',
      paidByMemberId: String(memB._id)
    };

    const first = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .set('Idempotency-Key', 'cg-idem-grocery-4000')
      .send(payload)
      .expect(201);

    const retry = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .set('Idempotency-Key', 'cg-idem-grocery-4000')
      .send(payload)
      .expect(200);

    assert.equal(String(retry.body.data._id), String(first.body.data._id));

    const groupDash = (
      await request(app)
        .get(`/api/v1/dashboards/combined-groups/${groupId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200)
    ).body.data;

    // Credited ONCE (+400k), deducted 2 shares (-200k) => +200k net
    assert.equal(groupDash.combinedGroup.totalExpensePayerCreditPaisa, 400_000);
    assert.equal(groupDash.combinedGroup.totalExpenseSharePaisa, 200_000);
    assert.equal(groupDash.combinedGroup.currentBalancePaisa, 200_000);

    // Transaction history filter by combinedGroupId returns the expense
    const txList = (
      await request(app)
        .get(`/api/v1/transactions?combinedGroupId=${groupId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200)
    ).body.data;
    assert.equal(txList.length, 1);
    assert.equal(String(txList[0].payerCombinedGroupId), groupId);
  });
});
