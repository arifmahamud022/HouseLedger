/**
 * HouseLedger — Regression Suite:
 * Main Dashboard `viewerBalance`, Combined Dashboard-Only Metadata,
 * Financial Examples 1-4, Negative Balances, and `sanitizeFilter: true` Query Safety.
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
  User,
  Household,
  Membership,
  CombinedGroup,
  Transaction,
  ApprovalRequest,
  Notification,
  AuditLog
} from '../src/models/index.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5092',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_viewer_combined_test?replicaSet=rs0',
  JWT_SECRET: 'viewer-combined-access-secret-key-min-32-chars-01',
  JWT_REFRESH_SECRET: 'viewer-combined-refresh-secret-key-min-32-chars-02',
  JWT_RESTRICTED_SECRET: 'viewer-combined-restricted-secret-key-min-32-chars-03',
  BCRYPT_SALT_ROUNDS: '10',
  CORS_ORIGINS: '*'
});

function unwrapTrusted(value) {
  if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '$trusted')) {
    return value;
  }
  return value;
}

function matchesFilter(doc, filter = {}) {
  for (const [key, rawCond] of Object.entries(filter)) {
    const cond = unwrapTrusted(rawCond);
    if (key === '$or') {
      if (!cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$and') {
      if (!cond.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }

    const val = doc[key];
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

    if (
      cond &&
      typeof cond === 'object' &&
      !(cond instanceof mongoose.Types.ObjectId) &&
      !(cond instanceof RegExp)
    ) {
      if (cond.$in) {
        const set = new Set(cond.$in.map((x) => String(x)));
        if (Array.isArray(val)) {
          if (!val.some((item) => set.has(String(item)))) return false;
        } else if (!set.has(String(val))) {
          return false;
        }
      }
      if (cond.$ne !== undefined) {
        if (Array.isArray(val)) {
          if (val.some((item) => String(item) === String(cond.$ne))) return false;
        } else if (String(val) === String(cond.$ne)) {
          return false;
        }
      }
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
    if (res && leanMode && res.toObject) return res.toObject();
    return res;
  };

  const query = {
    sort(s) {
      sortSpec = s;
      return query;
    },
    skip(n) {
      skipCount = n;
      return query;
    },
    limit(n) {
      limitCount = n;
      return query;
    },
    select() {
      return query;
    },
    session() {
      return query;
    },
    lean() {
      leanMode = true;
      return query;
    },
    exec,
    then(resolve, reject) {
      return exec().then(resolve, reject);
    }
  };
  return query;
}

describe('Dashboard Viewer Balance, Combined Dashboard-Only Mode, Financial Examples & SanitizeFilter Safety', () => {
  const originals = {};
  let prevSanitizeFilter;
  let app;
  let store;
  let household;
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

  beforeEach(() => {
    prevSanitizeFilter = mongoose.get('sanitizeFilter');
    mongoose.set('sanitizeFilter', true);

    store = {
      users: [],
      households: [],
      memberships: [],
      combinedGroups: [],
      transactions: [],
      approvalRequests: [],
      notifications: [],
      auditLogs: []
    };

    const models = [
      ['User', User, 'users'],
      ['Household', Household, 'households'],
      ['Membership', Membership, 'memberships'],
      ['CombinedGroup', CombinedGroup, 'combinedGroups'],
      ['Transaction', Transaction, 'transactions'],
      ['ApprovalRequest', ApprovalRequest, 'approvalRequests'],
      ['Notification', Notification, 'notifications'],
      ['AuditLog', AuditLog, 'auditLogs']
    ];

    originals.startSession = mongoose.startSession;
    mongoose.startSession = async () => ({
      async withTransaction(fn) {
        return fn();
      },
      async endSession() {}
    });

    for (const [name, Model, key] of models) {
      originals[name] = {
        find: Model.find,
        findOne: Model.findOne,
        findById: Model.findById,
        countDocuments: Model.countDocuments,
        create: Model.create,
        updateOne: Model.updateOne,
        updateMany: Model.updateMany,
        bulkWrite: Model.bulkWrite
      };

      const castSanitizedFilter = (filter = {}) => {
        const sanitized = mongoose.sanitizeFilter({ ...filter });
        // Exercise real Mongoose schema casting on Notification / Transaction filters
        if (Model === Notification && sanitized.readByUserIds && typeof sanitized.readByUserIds === 'object') {
          const cast = Model.schema.path('readByUserIds').castForQuery('$ne', sanitized.readByUserIds.$ne);
          assert.ok(cast !== undefined);
        }
        return sanitized;
      };

      Model.find = (filter = {}) =>
        makeQuery(() => {
          const safeFilter = castSanitizedFilter(filter);
          return store[key].filter((d) => matchesFilter(d, safeFilter));
        });

      Model.findOne = (filter = {}) =>
        makeQuery(() => {
          const safeFilter = castSanitizedFilter(filter);
          return store[key].find((d) => matchesFilter(d, safeFilter)) || null;
        });

      Model.findById = (id) =>
        makeQuery(() => store[key].find((d) => String(d._id) === String(id)) || null);

      Model.countDocuments = (filter = {}) =>
        makeQuery(() => {
          const safeFilter = castSanitizedFilter(filter);
          return store[key].filter((d) => matchesFilter(d, safeFilter)).length;
        });

      Model.create = async (input) => {
        const docs = Array.isArray(input) ? input : [input];
        const created = docs.map((raw) => {
          const doc = new Model(raw);
          const err = doc.validateSync();
          if (err) throw err;
          const obj = doc.toObject();
          obj.toObject = () => ({ ...obj });
          obj.save = async () => obj;
          store[key].push(obj);
          return obj;
        });
        return Array.isArray(input) ? created : created[0];
      };

      Model.updateOne = async (filter, update) => {
        const safeFilter = castSanitizedFilter(filter);
        const doc = store[key].find((d) => matchesFilter(d, safeFilter));
        if (!doc) return { modifiedCount: 0 };
        if (update.$set) Object.assign(doc, update.$set);
        if (update.$addToSet) {
          for (const [k, v] of Object.entries(update.$addToSet)) {
            if (!Array.isArray(doc[k])) doc[k] = [];
            if (!doc[k].some((x) => String(x) === String(v))) doc[k].push(v);
          }
        }
        return { modifiedCount: 1 };
      };

      Model.updateMany = async (filter, update) => {
        const safeFilter = castSanitizedFilter(filter);
        const docs = store[key].filter((d) => matchesFilter(d, safeFilter));
        for (const doc of docs) {
          if (update.$set) Object.assign(doc, update.$set);
          if (update.$addToSet) {
            for (const [k, v] of Object.entries(update.$addToSet)) {
              if (!Array.isArray(doc[k])) doc[k] = [];
              if (!doc[k].some((x) => String(x) === String(v))) doc[k].push(v);
            }
          }
        }
        return { modifiedCount: docs.length };
      };

      Model.bulkWrite = async (ops) => {
        for (const op of ops) {
          if (op.updateOne) {
            const safeFilter = castSanitizedFilter(op.updateOne.filter);
            const doc = store[key].find((d) => matchesFilter(d, safeFilter));
            if (doc && op.updateOne.update?.$set) {
              Object.assign(doc, op.updateOne.update.$set);
            }
          }
        }
        return { ok: 1 };
      };
    }

    const hhId = new mongoose.Types.ObjectId();
    household = {
      _id: hhId,
      name: 'Dhaka Flat 8C',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'HL-TEST9'
    };
    store.households.push(household);

    const makeMember = (name, email, role) => {
      const uid = new mongoose.Types.ObjectId();
      const mid = new mongoose.Types.ObjectId();
      const user = {
        _id: uid,
        fullName: name,
        email,
        phone: '',
        status: USER_STATUSES.ACTIVE,
        mustChangePassword: false,
        avatarColorIndex: 0
      };
      const membership = {
        _id: mid,
        householdId: hhId,
        userId: uid,
        displayName: name,
        role,
        isActive: true,
        joiningDate: '2026-01-01',
        activeCombinedGroupId: null,
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0
      };
      store.users.push(user);
      store.memberships.push(membership);
      const token = signAccessToken(
        {
          userId: String(uid),
          householdId: String(hhId),
          membershipId: String(mid),
          role,
          tokenVersion: 0
        },
        testConfig.jwt
      );
      return { user, membership, token };
    };

    ({ user: userA, membership: memA, token: tokenA } = makeMember('Member A', 'a@hl.test', ROLES.ADMIN));
    ({ user: userB, membership: memB, token: tokenB } = makeMember('Member B', 'b@hl.test', ROLES.MEMBER));
    ({ user: userC, membership: memC, token: tokenC } = makeMember('Member C', 'c@hl.test', ROLES.MEMBER));
    ({ user: userD, membership: memD, token: tokenD } = makeMember('Member D', 'd@hl.test', ROLES.MEMBER));

    app = createApp(testConfig);
  });

  afterEach(() => {
    mongoose.set('sanitizeFilter', prevSanitizeFilter);
    mongoose.startSession = originals.startSession;
    const models = [
      ['User', User],
      ['Household', Household],
      ['Membership', Membership],
      ['CombinedGroup', CombinedGroup],
      ['Transaction', Transaction],
      ['ApprovalRequest', ApprovalRequest],
      ['Notification', Notification],
      ['AuditLog', AuditLog]
    ];
    for (const [name, Model] of models) {
      Object.assign(Model, originals[name]);
    }
  });

  it('Examples 1, 2 & 3: credits 100% of expense to Paid By, supports negative balances, and exposes viewerBalance + all member balances to every authorized member', async () => {
    // Example 1: Grocery ৳4,000 Paid By B (created by A)
    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-05',
        paidByMemberId: String(memB._id)
      })
      .expect(201);

    // Check Main Dashboard as Member B (positive balance +৳3,000) and Member D (negative balance -৳1,000)
    const [dashB, dashD] = await Promise.all([
      request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenB}`).expect(200),
      request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenD}`).expect(200)
    ]);

    // Every authorized member sees ALL 4 members' balances
    assert.equal(dashB.body.data.displayBalances.length, 4);
    assert.equal(dashD.body.data.displayBalances.length, 4);

    const byId = Object.fromEntries(dashD.body.data.displayBalances.map((e) => [e.id, e]));
    assert.equal(byId[String(memA._id)].currentBalancePaisa, -100_000);
    assert.equal(byId[String(memB._id)].currentBalancePaisa, 300_000);
    assert.equal(byId[String(memC._id)].currentBalancePaisa, -100_000);
    assert.equal(byId[String(memD._id)].currentBalancePaisa, -100_000);

    // viewerBalance matches each logged-in user accurately (positive & negative)
    assert.equal(dashB.body.data.viewerBalance.entityType, 'MEMBER');
    assert.equal(dashB.body.data.viewerBalance.isCombined, false);
    assert.equal(dashB.body.data.viewerBalance.id, String(memB._id));
    assert.equal(dashB.body.data.viewerBalance.currentBalancePaisa, 300_000);
    assert.equal(dashB.body.data.viewerBalance.totalExpensePayerCreditPaisa, 400_000);

    assert.equal(dashD.body.data.viewerBalance.entityType, 'MEMBER');
    assert.equal(dashD.body.data.viewerBalance.id, String(memD._id));
    assert.equal(dashD.body.data.viewerBalance.currentBalancePaisa, -100_000);

    // Example 2: A creates Electricity Bill ৳2,000 Paid By C (C gets +৳2,000 credit, each deducted ৳500)
    // Even though A is currently negative (-৳1,000), creating an expense is NOT blocked!
    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Electricity Bill',
        amountPaisa: 200_000,
        effectiveDate: '2026-04-06',
        paidByMemberId: String(memC._id)
      })
      .expect(201);

    const dashC = (
      await request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenC}`).expect(200)
    ).body.data;
    // Member C: -৳1,000 (from Grocery) + ৳2,000 (payer credit) - ৳500 (share) = +৳500
    assert.equal(dashC.viewerBalance.currentBalancePaisa, 50_000);
    assert.equal(dashC.viewerBalance.totalExpensePayerCreditPaisa, 200_000);
    assert.equal(dashC.reconciliation.isBalanced, true);

    // Example 3: Member with +৳500 balance incurs ৳1,000 share -> -৳500 balance
    // Add ৳4,000 expense paid by D -> C share is -৳1,000 => C balance: +৳500 - ৳1,000 = -৳500
    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        title: 'Water & Maintenance',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-07',
        paidByMemberId: String(memD._id)
      })
      .expect(201);

    const dashCAfter = (
      await request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenC}`).expect(200)
    ).body.data;
    assert.equal(dashCAfter.viewerBalance.currentBalancePaisa, -50_000);
  });

  it('Example 4 & Combined Dashboard-Only Rules: Group AB appears once, both A & B receive Group AB as viewerBalance, member dashboard flags combinedDashboardOnly, and uncombine splits 50/50 cleanly', async () => {
    // Combine Member A and Member B into Group AB
    const groupRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        memberIds: [String(memA._id), String(memB._id)],
        name: 'Group AB'
      })
      .expect(201);
    const groupId = String(groupRes.body.data.id || groupRes.body.data._id);

    // Expense ৳4,000 Paid By A (among 4 active individuals: A, B, C, D)
    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        title: 'Household Grocery',
        amountPaisa: 400_000,
        effectiveDate: '2026-04-10',
        paidByMemberId: String(memA._id)
      })
      .expect(201);

    // Both A and B fetch Main Dashboard -> BOTH get Group AB as viewerBalance (+৳2,000 = +৳4,000 credit - ৳2,000 shares)
    const [dashA, dashB, dashC] = await Promise.all([
      request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenA}`).expect(200),
      request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenB}`).expect(200),
      request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenC}`).expect(200)
    ]);

    // Main Dashboard displayBalances has ONLY 3 entries: Group AB (once), Member C, Member D (zero duplicate A/B entries)
    assert.equal(dashA.body.data.displayBalances.length, 3);
    assert.equal(
      dashA.body.data.displayBalances.filter((e) => e.entityType === 'COMBINED_GROUP').length,
      1
    );
    assert.equal(
      dashA.body.data.displayBalances.some((e) => e.id === String(memA._id) || e.id === String(memB._id)),
      false
    );

    // Viewer balance for BOTH A and B is Group AB (+৳2,000)
    for (const resp of [dashA, dashB]) {
      const vb = resp.body.data.viewerBalance;
      assert.equal(vb.entityType, 'COMBINED_GROUP');
      assert.equal(vb.isCombined, true);
      assert.equal(vb.id, groupId);
      assert.equal(vb.name, 'Group AB');
      assert.equal(vb.totalExpensePayerCreditPaisa, 400_000);
      assert.equal(vb.totalExpenseSharePaisa, 200_000);
      assert.equal(vb.currentBalancePaisa, 200_000);
    }

    // Member C sees Group AB (+৳2,000), Member C (-৳1,000), Member D (-৳1,000)
    assert.equal(dashC.body.data.viewerBalance.entityType, 'MEMBER');
    assert.equal(dashC.body.data.viewerBalance.currentBalancePaisa, -100_000);

    // Individual Member Dashboard for A and B signals Combined Dashboard-only redirect
    const [memADash, memBDash, memCDash] = await Promise.all([
      request(app).get(`/api/v1/dashboards/members/${memA._id}`).set('Authorization', `Bearer ${tokenA}`).expect(200),
      request(app).get(`/api/v1/dashboards/members/${memB._id}`).set('Authorization', `Bearer ${tokenB}`).expect(200),
      request(app).get(`/api/v1/dashboards/members/${memC._id}`).set('Authorization', `Bearer ${tokenC}`).expect(200)
    ]);

    assert.equal(memADash.body.data.isCombined, true);
    assert.equal(memADash.body.data.combinedDashboardOnly, true);
    assert.equal(memADash.body.data.redirectToCombinedGroupId, groupId);
    assert.equal(memBDash.body.data.isCombined, true);
    assert.equal(memBDash.body.data.combinedDashboardOnly, true);
    assert.equal(memBDash.body.data.redirectToCombinedGroupId, groupId);
    assert.equal(memCDash.body.data.isCombined, false);
    assert.equal(memCDash.body.data.combinedDashboardOnly, false);
    assert.equal(memCDash.body.data.redirectToCombinedGroupId, null);

    // Uncombine Group AB -> +৳2,000 splits 50/50 (+৳1,000 each) and restores personal dashboards
    await request(app)
      .post(`/api/v1/combined-groups/${groupId}/uncombine`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const [postUncombineDashA, postUncombineMemADash] = await Promise.all([
      request(app).get('/api/v1/dashboards/household').set('Authorization', `Bearer ${tokenA}`).expect(200),
      request(app).get(`/api/v1/dashboards/members/${memA._id}`).set('Authorization', `Bearer ${tokenA}`).expect(200)
    ]);

    assert.equal(postUncombineDashA.body.data.displayBalances.length, 4);
    assert.equal(postUncombineDashA.body.data.viewerBalance.entityType, 'MEMBER');
    assert.equal(postUncombineDashA.body.data.viewerBalance.isCombined, false);
    assert.equal(postUncombineDashA.body.data.viewerBalance.currentBalancePaisa, 100_000);
    assert.equal(postUncombineMemADash.body.data.isCombined, false);
    assert.equal(postUncombineMemADash.body.data.combinedDashboardOnly, false);
    assert.equal(postUncombineMemADash.body.data.redirectToCombinedGroupId, null);
  });

  it('SanitizeFilter Safety: Dashboard, malformed readByUserIds notifications, and multi-filter transactions all succeed cleanly under mongoose.set("sanitizeFilter", true)', async () => {
    // Seed notifications including legacy missing, null, and valid readByUserIds shapes
    store.notifications.push(
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: household._id,
        type: 'EXPENSE_CREATED',
        title: 'Legacy Missing',
        message: 'No readByUserIds field',
        createdAt: new Date()
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: household._id,
        type: 'EXPENSE_CREATED',
        title: 'Legacy Null',
        message: 'Null readByUserIds field',
        readByUserIds: null,
        createdAt: new Date()
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: household._id,
        type: 'EXPENSE_CREATED',
        title: 'Valid Unread',
        message: 'Empty array',
        readByUserIds: [],
        createdAt: new Date()
      }
    );

    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Internet Fiber',
        amountPaisa: 120_000,
        effectiveDate: '2026-04-12',
        paidByMemberId: String(memB._id)
      })
      .expect(201);

    const dashRes = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    assert.ok(dashRes.body.data.unreadNotificationsCount >= 3);

    const txListRes = await request(app)
      .get(
        `/api/v1/transactions?memberId=${memB._id}&search=Internet&startDate=2026-04-01&endDate=2026-04-30`
      )
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    assert.equal(txListRes.body.data.length, 1);
    assert.equal(txListRes.body.data[0].title, 'Internet Fiber');

    await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const dashAfterReadAll = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    assert.equal(dashAfterReadAll.body.data.unreadNotificationsCount, 0);
  });
});
