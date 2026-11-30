import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';
import {
  ApprovalRequest,
  CombinedGroup,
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
  PORT: '5068',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_SECRET: 'phase13-8-access-secret-minimum-32-characters-0001',
  JWT_REFRESH_SECRET: 'phase13-8-refresh-secret-minimum-32-characters-0002',
  JWT_RESTRICTED_SECRET: 'phase13-8-restricted-secret-minimum-32-characters-0003',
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
      const hasShare = (doc.shares || []).some((s) => String(s.memberId) === String(cond));
      if (!hasShare) return false;
      continue;
    }
    const val = doc[key];
    if (cond instanceof RegExp) {
      if (!cond.test(String(val || ''))) return false;
      continue;
    }
    if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !Array.isArray(cond)) {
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
    if (String(val) !== String(cond)) return false;
  }
  return true;
}

function makeQuery(itemsOrDoc) {
  let sortSpec = null;
  let skipCount = 0;
  let limitCount = null;

  const evaluate = () => {
    if (!Array.isArray(itemsOrDoc)) {
      return itemsOrDoc ? { ...itemsOrDoc } : null;
    }
    let list = itemsOrDoc.map((item) => ({ ...item }));
    if (sortSpec) {
      const entries = Object.entries(sortSpec);
      list.sort((a, b) => {
        for (const [field, dir] of entries) {
          const av = a[field];
          const bv = b[field];
          let cmp = 0;
          if (av instanceof Date && bv instanceof Date) {
            cmp = av.getTime() - bv.getTime();
          } else if (typeof av === 'number' && typeof bv === 'number') {
            cmp = av - bv;
          } else if (typeof av === 'boolean' && typeof bv === 'boolean') {
            cmp = Number(av) - Number(bv);
          } else {
            cmp = String(av || '').localeCompare(String(bv || ''));
          }
          if (cmp !== 0) return dir < 0 ? -cmp : cmp;
        }
        return 0;
      });
    }
    if (skipCount > 0) list = list.slice(skipCount);
    if (limitCount !== null) list = list.slice(0, limitCount);
    return list;
  };

  return {
    select() {
      return this;
    },
    session() {
      return this;
    },
    sort(spec) {
      sortSpec = spec;
      return this;
    },
    skip(n) {
      skipCount = n;
      return this;
    },
    limit(n) {
      limitCount = n;
      return this;
    },
    lean() {
      return Promise.resolve(evaluate());
    },
    then(resolve, reject) {
      return Promise.resolve(evaluate()).then(resolve, reject);
    }
  };
}

describe('Phase 13.8 — Main Dashboard, Individual Member Dashboard & Transaction History APIs', () => {
  const originals = {};
  let usersById;
  let membershipsById;
  let householdsById;
  let transactionsList;
  let approvalRequestsList;
  let notificationsList;

  let householdAId;
  let householdBId;
  let adminUserId;
  let adminMemberId;
  let rahimUserId;
  let rahimMemberId;
  let karimUserId;
  let karimMemberId;
  let inactiveUserId;
  let inactiveMemberId;
  let otherHouseUserId;
  let otherHouseMemberId;

  function tokenFor(userId, householdId, membershipId, role) {
    return signAccessToken({ userId, householdId, membershipId, role, tokenVersion: 0 }, testConfig.jwt);
  }

  beforeEach(async () => {
    usersById = new Map();
    membershipsById = new Map();
    householdsById = new Map();
    transactionsList = [];
    approvalRequestsList = [];
    notificationsList = [];

    householdAId = new mongoose.Types.ObjectId();
    householdBId = new mongoose.Types.ObjectId();
    adminUserId = new mongoose.Types.ObjectId();
    adminMemberId = new mongoose.Types.ObjectId();
    rahimUserId = new mongoose.Types.ObjectId();
    rahimMemberId = new mongoose.Types.ObjectId();
    karimUserId = new mongoose.Types.ObjectId();
    karimMemberId = new mongoose.Types.ObjectId();
    inactiveUserId = new mongoose.Types.ObjectId();
    inactiveMemberId = new mongoose.Types.ObjectId();
    otherHouseUserId = new mongoose.Types.ObjectId();
    otherHouseMemberId = new mongoose.Types.ObjectId();

    const hash = await bcrypt.hash('Pass1234', 10);

    householdsById.set(String(householdAId), {
      _id: householdAId,
      name: 'Uttara Flat 4B',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'SECRETINVITE99',
      createdByUserId: adminUserId
    });
    householdsById.set(String(householdBId), {
      _id: householdBId,
      name: 'Mirpur Flat 2A',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'OTHERSECRET88',
      createdByUserId: otherHouseUserId
    });

    const addUser = (id, name, email, role, hid) => {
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

    addUser(adminUserId, 'Arif Admin', 'arif@uttara.org', ROLES.ADMIN, householdAId);
    addUser(rahimUserId, 'Rahim Member', 'rahim@uttara.org', ROLES.MEMBER, householdAId);
    addUser(karimUserId, 'Karim Member', 'karim@uttara.org', ROLES.MEMBER, householdAId);
    addUser(inactiveUserId, 'Sadia Former', 'sadia@uttara.org', ROLES.MEMBER, householdAId);
    addUser(otherHouseUserId, 'Other Admin', 'other@mirpur.org', ROLES.ADMIN, householdBId);

    const addMember = (id, hid, uid, name, role, joiningDate, isActive = true, deactivatedDate = '') => {
      membershipsById.set(String(id), {
        _id: id,
        householdId: hid,
        userId: uid,
        displayName: name,
        role,
        joiningDate,
        deactivatedDate,
        isActive,
        avatarColorIndex: 1,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        currentBalancePaisa: 0
      });
    };

    addMember(adminMemberId, householdAId, adminUserId, 'Arif Admin', ROLES.ADMIN, '2026-01-01', true);
    addMember(rahimMemberId, householdAId, rahimUserId, 'Rahim Member', ROLES.MEMBER, '2026-01-01', true);
    addMember(karimMemberId, householdAId, karimUserId, 'Karim Member', ROLES.MEMBER, '2026-01-01', true);
    // Sadia was active in Feb 2026, deactivated on 2026-03-01 (excluded from March expenses!)
    addMember(inactiveMemberId, householdAId, inactiveUserId, 'Sadia Former', ROLES.MEMBER, '2026-01-01', false, '2026-03-01');
    addMember(otherHouseMemberId, householdBId, otherHouseUserId, 'Other Admin', ROLES.ADMIN, '2026-01-01', true);

    // Seed Household A transactions across Feb 2026 & March 2026:
    // Feb deposits: Arif ৳3,000, Rahim ৳1,000, Karim ৳2,000, Sadia ৳1,000 => Total Feb deposits = 700000
    // Feb expense (2026-02-15): ৳4,000 split across all 4 (Arif, Rahim, Karim, Sadia) => 100000 each
    //   End of Feb closing balances: Arif +200000, Rahim 0, Karim +100000, Sadia 0 => Household = +300000
    // March deposit (2026-03-02): Arif +৳1,000 (100000)
    // March expense (2026-03-10): ৳4,500 (450000) paid by Rahim, split ONLY among 3 active (Arif, Rahim, Karim) => 150000 each
    //   Rahim balance = 100000 - (100000 + 150000) = -150000 (NEGATIVE balance!)
    //   Arif balance = 400000 - (100000 + 150000) = +150000
    //   Karim balance = 200000 - (100000 + 150000) = -50000
    //   Sadia (inactive) balance = 100000 - 100000 = 0 (unchanged by March expense!)
    //   Household balance = 150000 - 150000 - 50000 + 0 = -50000
    //   Total active deposits = 800000, Total active expenses = 850000 => Net = -50000 (Exact reconciliation!)
    // Also add 1 REVERSED deposit (৳5,000) that MUST NOT affect balances or depositHistory,
    // and 1 Household B transaction that MUST NEVER leak into Household A.
    const txMarchExpId = new mongoose.Types.ObjectId();

    transactionsList = [
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'Feb Deposit Arif',
        description: 'February pool',
        amountPaisa: 300000,
        effectiveDate: '2026-02-01',
        yearMonth: '2026-02',
        targetMemberId: adminMemberId,
        targetMemberName: 'Arif Admin',
        createdByUserId: adminUserId,
        createdByMemberId: adminMemberId,
        createdByName: 'Arif Admin',
        shares: [],
        createdAt: new Date('2026-02-01T08:00:00Z')
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'Feb Deposit Rahim',
        description: 'February pool',
        amountPaisa: 100000,
        effectiveDate: '2026-02-02',
        yearMonth: '2026-02',
        targetMemberId: rahimMemberId,
        targetMemberName: 'Rahim Member',
        createdByUserId: adminUserId,
        createdByMemberId: adminMemberId,
        createdByName: 'Arif Admin',
        shares: [],
        createdAt: new Date('2026-02-02T08:00:00Z')
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'Feb Deposit Karim',
        description: 'February pool',
        amountPaisa: 200000,
        effectiveDate: '2026-02-03',
        yearMonth: '2026-02',
        targetMemberId: karimMemberId,
        targetMemberName: 'Karim Member',
        createdByUserId: adminUserId,
        createdByMemberId: adminMemberId,
        createdByName: 'Arif Admin',
        shares: [],
        createdAt: new Date('2026-02-03T08:00:00Z')
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'Feb Deposit Sadia',
        description: 'February pool',
        amountPaisa: 100000,
        effectiveDate: '2026-02-04',
        yearMonth: '2026-02',
        targetMemberId: inactiveMemberId,
        targetMemberName: 'Sadia Former',
        createdByUserId: adminUserId,
        createdByMemberId: adminMemberId,
        createdByName: 'Arif Admin',
        shares: [],
        createdAt: new Date('2026-02-04T08:00:00Z')
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        type: TRANSACTION_TYPES.EXPENSE,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'February Bazar',
        description: 'All 4 members shared',
        amountPaisa: 400000,
        effectiveDate: '2026-02-15',
        yearMonth: '2026-02',
        paidByMemberId: adminMemberId,
        paidByName: 'Arif Admin',
        createdByUserId: adminUserId,
        createdByMemberId: adminMemberId,
        createdByName: 'Arif Admin',
        eligibleMemberIds: [adminMemberId, rahimMemberId, karimMemberId, inactiveMemberId],
        shares: [
          { memberId: adminMemberId, userId: adminUserId, memberName: 'Arif Admin', sharePaisa: 100000 },
          { memberId: rahimMemberId, userId: rahimUserId, memberName: 'Rahim Member', sharePaisa: 100000 },
          { memberId: karimMemberId, userId: karimUserId, memberName: 'Karim Member', sharePaisa: 100000 },
          { memberId: inactiveMemberId, userId: inactiveUserId, memberName: 'Sadia Former', sharePaisa: 100000 }
        ],
        createdAt: new Date('2026-02-15T12:00:00Z')
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'March Top-up Arif',
        description: 'March deposit',
        amountPaisa: 100000,
        effectiveDate: '2026-03-02',
        yearMonth: '2026-03',
        targetMemberId: adminMemberId,
        targetMemberName: 'Arif Admin',
        createdByUserId: adminUserId,
        createdByMemberId: adminMemberId,
        createdByName: 'Arif Admin',
        shares: [],
        createdAt: new Date('2026-03-02T09:00:00Z')
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.REVERSED,
        title: 'Mistaken Duplicate Deposit',
        description: 'Reversed via peer approval',
        amountPaisa: 500000,
        effectiveDate: '2026-03-05',
        yearMonth: '2026-03',
        targetMemberId: rahimMemberId,
        targetMemberName: 'Rahim Member',
        createdByUserId: adminUserId,
        createdByMemberId: adminMemberId,
        createdByName: 'Arif Admin',
        shares: [],
        createdAt: new Date('2026-03-05T09:00:00Z')
      },
      {
        _id: txMarchExpId,
        householdId: householdAId,
        type: TRANSACTION_TYPES.EXPENSE,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'March Groceries & Utility',
        description: 'Only active members share',
        amountPaisa: 450000,
        effectiveDate: '2026-03-10',
        yearMonth: '2026-03',
        paidByMemberId: rahimMemberId,
        paidByName: 'Rahim Member',
        createdByUserId: karimUserId,
        createdByMemberId: karimMemberId,
        createdByName: 'Karim Member',
        eligibleMemberIds: [adminMemberId, rahimMemberId, karimMemberId],
        shares: [
          { memberId: adminMemberId, userId: adminUserId, memberName: 'Arif Admin', sharePaisa: 150000 },
          { memberId: rahimMemberId, userId: rahimUserId, memberName: 'Rahim Member', sharePaisa: 150000 },
          { memberId: karimMemberId, userId: karimUserId, memberName: 'Karim Member', sharePaisa: 150000 }
        ],
        createdAt: new Date('2026-03-10T14:00:00Z')
      },
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdBId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'Other Household Secret Deposit',
        description: 'Must never appear in Household A',
        amountPaisa: 999900,
        effectiveDate: '2026-03-12',
        yearMonth: '2026-03',
        targetMemberId: otherHouseMemberId,
        targetMemberName: 'Other Admin',
        createdByUserId: otherHouseUserId,
        createdByMemberId: otherHouseMemberId,
        createdByName: 'Other Admin',
        shares: [],
        createdAt: new Date('2026-03-12T10:00:00Z')
      }
    ];

    approvalRequestsList = [
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        transactionId: txMarchExpId,
        requestType: REQUEST_TYPES.EDIT,
        status: REQUEST_STATUSES.PENDING,
        requesterMemberId: rahimMemberId,
        requesterUserId: rahimUserId
      }
    ];

    notificationsList = [
      {
        _id: new mongoose.Types.ObjectId(),
        householdId: householdAId,
        readByUserIds: [adminUserId]
      }
    ];

    // Save & mock Mongoose query methods
    originals.userFindById = User.findById;
    originals.householdFindById = Household.findById;
    originals.membershipFindOne = Membership.findOne;
    originals.membershipFind = Membership.find;
    originals.combinedGroupFind = CombinedGroup.find;
    originals.combinedGroupFindOne = CombinedGroup.findOne;
    originals.txFind = Transaction.find;
    originals.txCount = Transaction.countDocuments;
    originals.approvalFind = ApprovalRequest.find;
    originals.approvalCount = ApprovalRequest.countDocuments;
    originals.notifCount = Notification.countDocuments;

    User.findById = (id) => makeQuery(usersById.get(String(id)) || null);
    Household.findById = (id) => makeQuery(householdsById.get(String(id)) || null);
    Membership.findOne = (filter) => {
      for (const m of membershipsById.values()) {
        if (matchesFilter(m, filter)) return makeQuery(m);
      }
      return makeQuery(null);
    };
    Membership.find = (filter) => {
      const list = [...membershipsById.values()].filter((m) => matchesFilter(m, filter));
      return makeQuery(list);
    };
    CombinedGroup.find = () => makeQuery([]);
    CombinedGroup.findOne = () => makeQuery(null);
    Transaction.find = (filter) => {
      const list = transactionsList.filter((tx) => matchesFilter(tx, filter));
      return makeQuery(list);
    };
    Transaction.countDocuments = async (filter) =>
      transactionsList.filter((tx) => matchesFilter(tx, filter)).length;
    ApprovalRequest.find = (filter) => {
      const list = approvalRequestsList.filter((r) => matchesFilter(r, filter));
      return makeQuery(list);
    };
    ApprovalRequest.countDocuments = async (filter) =>
      approvalRequestsList.filter((r) => matchesFilter(r, filter)).length;
    Notification.countDocuments = async (filter) =>
      notificationsList.filter((n) => matchesFilter(n, filter)).length;
  });

  afterEach(() => {
    User.findById = originals.userFindById;
    Household.findById = originals.householdFindById;
    Membership.findOne = originals.membershipFindOne;
    Membership.find = originals.membershipFind;
    CombinedGroup.find = originals.combinedGroupFind;
    CombinedGroup.findOne = originals.combinedGroupFindOne;
    Transaction.find = originals.txFind;
    Transaction.countDocuments = originals.txCount;
    ApprovalRequest.find = originals.approvalFind;
    ApprovalRequest.countDocuments = originals.approvalCount;
    Notification.countDocuments = originals.notifCount;
  });

  it('1. Main Household Dashboard returns reconciled totals, active member count, monthly carry-forward, expense trends, deposit history, and hides restricted fields', async () => {
    // Rahim has a NEGATIVE balance (-৳1,500) and is a regular Member — must still have full read access!
    const rahimToken = tokenFor(rahimUserId, householdAId, rahimMemberId, ROLES.MEMBER);

    const res = await request(app)
      .get('/api/v1/dashboards/household?yearMonth=2026-03&trendMonths=3')
      .set('Authorization', `Bearer ${rahimToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);

    const data = res.body.data;
    assert.equal(data.timezone, 'UTC');
    assert.equal(data.selectedMonth, '2026-03');
    assert.ok(data.generatedAt);

    // Restricted fields MUST NOT be exposed
    assert.equal(data.household.inviteCode, undefined);
    assert.equal(data.household.createdByUserId, undefined);
    assert.equal(JSON.stringify(data).includes('SECRETINVITE99'), false);
    assert.equal(JSON.stringify(data).includes('Other Household Secret Deposit'), false);

    // Financial totals reconcile 100% with active ledger (REVERSED ৳5,000 excluded)
    assert.equal(data.financialSummary.totalDepositsPaisa, 800000);
    assert.equal(data.financialSummary.totalExpensePayerCreditsPaisa, 850000);
    assert.equal(data.financialSummary.totalExpensesPaisa, 850000);
    assert.equal(data.financialSummary.totalHouseholdBalancePaisa, 800000);
    assert.equal(data.financialSummary.activeMembersCount, 3);
    assert.equal(data.financialSummary.totalMembersCount, 4);
    assert.equal(data.reconciliation.isBalanced, true);
    assert.equal(data.reconciliation.totalMemberBalanceSumPaisa, 800000);
    assert.equal(data.reconciliation.expectedHouseholdBalancePaisa, 800000);
    assert.equal(data.reconciliation.expenseNetImpactPaisa, 0);

    // Member-wise current balances (Deposits + Expense Payer Credits - Expense Shares)
    const byId = new Map(data.financialSummary.memberSummaries.map((m) => [m.memberId, m]));
    assert.equal(byId.get(String(adminMemberId)).currentBalancePaisa, 550000);  // 400k + 400k - 250k
    assert.equal(byId.get(String(rahimMemberId)).currentBalancePaisa, 300000);  // 100k + 450k - 250k
    assert.equal(byId.get(String(karimMemberId)).currentBalancePaisa, -50000);  // 200k + 0 - 250k (NEGATIVE!)
    assert.equal(byId.get(String(inactiveMemberId)).currentBalancePaisa, 0);
    assert.equal(byId.get(String(inactiveMemberId)).isActive, false);

    // Monthly carry-forward summary for 2026-03 (Opening === Feb closing = +700000)
    assert.equal(data.currentMonthReport.yearMonth, '2026-03');
    assert.equal(data.currentMonthReport.openingBalancePaisa, 700000);
    assert.equal(data.currentMonthReport.monthlyDepositsPaisa, 100000);
    assert.equal(data.currentMonthReport.monthlyExpensePayerCreditsPaisa, 450000);
    assert.equal(data.currentMonthReport.monthlyExpensesPaisa, 450000);
    assert.equal(data.currentMonthReport.closingBalancePaisa, 800000);

    // Expense Trends (3 months: 2026-01, 2026-02, 2026-03)
    assert.equal(data.expenseTrends.length, 3);
    assert.deepEqual(
      data.expenseTrends.map((t) => ({ ym: t.yearMonth, exp: t.totalExpensesPaisa, dep: t.totalDepositsPaisa })),
      [
        { ym: '2026-01', exp: 0, dep: 0 },
        { ym: '2026-02', exp: 400000, dep: 700000 },
        { ym: '2026-03', exp: 450000, dep: 100000 }
      ]
    );

    // Deposit History includes ONLY active deposits (5 active deposits, newest first; REVERSED excluded)
    assert.equal(data.depositHistory.length, 5);
    assert.equal(data.depositHistory[0].title, 'March Top-up Arif');
    assert.equal(data.depositHistory.some((d) => d.title === 'Mistaken Duplicate Deposit'), false);

    // Recent transactions & counters
    assert.equal(data.recentTransactions.length, 8);
    assert.equal(data.pendingRequestsCount, 1);
    assert.equal(data.unreadNotificationsCount, 1);
  });

  it('2. Individual Member Dashboard allows any household member to inspect active & inactive peers with accurate activity & zero restricted leaks', async () => {
    const karimToken = tokenFor(karimUserId, householdAId, karimMemberId, ROLES.MEMBER);

    // Karim inspects Rahim (who has a negative balance and paid out-of-pocket for March expense)
    const rahimRes = await request(app)
      .get(`/api/v1/dashboards/members/${rahimMemberId}?yearMonth=2026-03`)
      .set('Authorization', `Bearer ${karimToken}`);

    assert.equal(rahimRes.status, 200);
    const rahimData = rahimRes.body.data;
    assert.equal(rahimData.memberName, 'Rahim Member');
    assert.equal(rahimData.memberSummary.totalDepositsPaisa, 100000);
    assert.equal(rahimData.memberSummary.totalExpensePayerCreditPaisa, 450000);
    assert.equal(rahimData.memberSummary.totalExpenseSharePaisa, 250000);
    assert.equal(rahimData.memberSummary.currentBalancePaisa, 300000); // 100k + 450k - 250k
    assert.equal(rahimData.monthlyStatement.openingBalancePaisa, 0);
    assert.equal(rahimData.monthlyStatement.monthlyExpensePayerCreditPaisa, 450000);
    assert.equal(rahimData.monthlyStatement.monthlyExpenseSharePaisa, 150000);
    assert.equal(rahimData.monthlyStatement.closingBalancePaisa, 300000);

    // Relevant activity captures deposits, expense payer credits, expense shares, and pending approvals
    assert.equal(rahimData.relevantActivity.depositCount, 1);
    assert.equal(rahimData.relevantActivity.expenseShareCount, 2);
    assert.equal(rahimData.relevantActivity.paidByCount, 1);
    assert.equal(rahimData.relevantActivity.totalExpensePayerCreditPaisa, 450000);
    assert.equal(rahimData.relevantActivity.totalPaidOutOfPocketPaisa, 450000);
    assert.equal(rahimData.relevantActivity.pendingApprovalRequestsCount, 1);

    // Reversed deposit has 0 signed impact on Rahim's balance
    const reversedEntry = rahimData.transactions.find((t) => t.title === 'Mistaken Duplicate Deposit');
    assert.ok(reversedEntry);
    assert.equal(reversedEntry.memberImpact.signedImpactPaisa, 0);

    // Karim inspects Inactive Member (Sadia): retains Feb history, NOT charged for March expense
    const sadiaRes = await request(app)
      .get(`/api/v1/dashboards/members/${inactiveMemberId}?yearMonth=2026-03`)
      .set('Authorization', `Bearer ${karimToken}`);
    assert.equal(sadiaRes.status, 200);
    const sadiaData = sadiaRes.body.data;
    assert.equal(sadiaData.memberName, 'Sadia Former');
    assert.equal(sadiaData.memberSummary.isActive, false);
    assert.equal(sadiaData.memberSummary.totalDepositsPaisa, 100000);
    assert.equal(sadiaData.memberSummary.totalExpenseSharePaisa, 100000);
    assert.equal(sadiaData.memberSummary.currentBalancePaisa, 0);
    assert.equal(sadiaData.monthlyStatement.monthlyExpenseSharePaisa, 0);
    assert.equal(sadiaData.transactions.length, 2); // Only Feb deposit + Feb expense

    // Filtering member transaction history does NOT distort true memberSummary balance
    const filteredRahim = await request(app)
      .get(`/api/v1/dashboards/members/${rahimMemberId}?yearMonth=2026-03&type=EXPENSE&startDate=2026-03-01&endDate=2026-03-31`)
      .set('Authorization', `Bearer ${karimToken}`);
    assert.equal(filteredRahim.status, 200);
    assert.equal(filteredRahim.body.data.transactions.length, 1);
    assert.equal(filteredRahim.body.data.memberSummary.currentBalancePaisa, 300000);

    // Cross-household member dashboard access strictly blocked with 404
    const crossRes = await request(app)
      .get(`/api/v1/dashboards/members/${otherHouseMemberId}`)
      .set('Authorization', `Bearer ${karimToken}`);
    assert.equal(crossRes.status, 404);
  });

  it('3. Transaction History supports date range, member, type, status filtering, multi-mode sorting, pagination, and cross-household isolation', async () => {
    const adminToken = tokenFor(adminUserId, householdAId, adminMemberId, ROLES.ADMIN);

    // Date range filtering (2026-02-01 to 2026-02-28)
    const febRes = await request(app)
      .get('/api/v1/transactions?startDate=2026-02-01&endDate=2026-02-28&sort=oldest')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(febRes.status, 200);
    assert.equal(febRes.body.data.length, 5);
    assert.equal(febRes.body.data[0].effectiveDate, '2026-02-01');
    assert.equal(febRes.body.data[4].effectiveDate, '2026-02-15');

    // Inverted date range rejected cleanly with 400
    const badRange = await request(app)
      .get('/api/v1/transactions?startDate=2026-03-15&endDate=2026-03-01')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(badRange.status, 400);

    // Member + Type filtering (Sadia's deposits only)
    const memberTypeRes = await request(app)
      .get(`/api/v1/transactions?memberId=${inactiveMemberId}&type=DEPOSIT`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(memberTypeRes.status, 200);
    assert.equal(memberTypeRes.body.data.length, 1);
    assert.equal(memberTypeRes.body.data[0].title, 'Feb Deposit Sadia');

    // Amount sorting (highest to lowest across ACTIVE transactions)
    const sortedAmountDesc = await request(app)
      .get('/api/v1/transactions?status=ACTIVE&sort=amount_desc')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(sortedAmountDesc.status, 200);
    const amounts = sortedAmountDesc.body.data.map((t) => t.amountPaisa);
    assert.deepEqual(amounts, [450000, 400000, 300000, 200000, 100000, 100000, 100000]);

    // Pagination verification (limit=3, page=2 across 8 household A transactions)
    const page2 = await request(app)
      .get('/api/v1/transactions?page=2&limit=3&sort=newest')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.length, 3);
    assert.equal(page2.body.meta.pagination.total, 8);
    assert.equal(page2.body.meta.pagination.totalPages, 3);
    assert.equal(page2.body.meta.pagination.hasPrevPage, true);
    assert.equal(page2.body.meta.pagination.hasNextPage, true);

    // Household B user sees ONLY Household B's 1 transaction
    const otherToken = tokenFor(otherHouseUserId, householdBId, otherHouseMemberId, ROLES.ADMIN);
    const otherList = await request(app)
      .get('/api/v1/transactions')
      .set('Authorization', `Bearer ${otherToken}`);
    assert.equal(otherList.status, 200);
    assert.equal(otherList.body.data.length, 1);
    assert.equal(otherList.body.data[0].title, 'Other Household Secret Deposit');
  });

  it('4. Monthly Summary endpoint reconciles exact Opening/Closing carry-forward across consecutive months', async () => {
    const adminToken = tokenFor(adminUserId, householdAId, adminMemberId, ROLES.ADMIN);

    const febSummary = await request(app)
      .get('/api/v1/dashboards/monthly-summary?yearMonth=2026-02')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(febSummary.status, 200);
    assert.equal(febSummary.body.data.timezone, 'UTC');
    assert.equal(febSummary.body.data.report.openingBalancePaisa, 0);
    assert.equal(febSummary.body.data.report.monthlyDepositsPaisa, 700000);
    assert.equal(febSummary.body.data.report.monthlyExpensePayerCreditsPaisa, 400000);
    assert.equal(febSummary.body.data.report.monthlyExpensesPaisa, 400000);
    assert.equal(febSummary.body.data.report.closingBalancePaisa, 700000);

    const marSummary = await request(app)
      .get('/api/v1/dashboards/monthly-summary?yearMonth=2026-03')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(marSummary.status, 200);
    assert.equal(
      marSummary.body.data.report.openingBalancePaisa,
      febSummary.body.data.report.closingBalancePaisa
    );
    assert.equal(marSummary.body.data.report.closingBalancePaisa, 800000);
  });
});
