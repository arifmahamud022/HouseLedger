import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import WebSocket from 'ws';
import { runExpensePayerCreditMigration, resolveHistoricalCombinedGroupId } from '../scripts/migrateExpensePayerCredits.js';
import { createApp } from '../src/app.js';
import { loadEnvConfig } from '../src/config/env.js';
import {
  ApprovalRequest,
  AuditLog,
  COMBINED_GROUP_STATUSES,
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
import { isMemberEligibleOnDate, verifyLedgerReconciliation } from '../src/services/financialEngine.service.js';
import { clearRevokedAccessTokens, signAccessToken } from '../src/services/token.service.js';
import { SOCKET_EVENTS, buildSocketPayload } from '../src/socket/socketEvents.js';
import {
  clearSocketEventDeduplicationCache,
  createSocketCorsOriginValidator,
  initSocketServer,
  setSocketInstance
} from '../src/socket/socketManager.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5095',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_phase_ab_remediation?replicaSet=rs0',
  JWT_SECRET: 'phase-ab-access-secret-key-minimum-32-chars-0001',
  JWT_REFRESH_SECRET: 'phase-ab-refresh-secret-key-minimum-32-chars-0002',
  JWT_RESTRICTED_SECRET: 'phase-ab-restricted-secret-key-minimum-32-chars-0003',
  BCRYPT_SALT_ROUNDS: '10',
  CORS_ORIGINS: 'https://app.houseledger.app'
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
    const val = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof RegExp)) {
      if (cond.$ne !== undefined && String(val) === String(cond.$ne)) return false;
      if (cond.$in) {
        const set = new Set(cond.$in.map(String));
        if (!set.has(String(val))) return false;
      }
      continue;
    }
    if (val === undefined || val === null) {
      if (cond !== null && cond !== undefined) return false;
    } else if (String(val) !== String(cond)) {
      return false;
    }
  }
  return true;
}

function makeQuery(resultFn) {
  const q = {
    _lean: false,
    _sort: null,
    select() {
      return this;
    },
    populate() {
      return this;
    },
    session() {
      return this;
    },
    sort(spec) {
      this._sort = spec;
      return this;
    },
    skip() {
      return this;
    },
    limit() {
      return this;
    },
    lean() {
      this._lean = true;
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve().then(() => resultFn(this)).then(resolve, reject);
    }
  };
  return q;
}

function wrapDoc(store, collectionName, raw) {
  if (!raw) return null;
  const doc = { ...raw };
  doc.toObject = () => {
    const out = { ...doc };
    delete out.toObject;
    delete out.save;
    return out;
  };
  doc.save = async () => {
    const plain = doc.toObject();
    plain.updatedAt = new Date();
    const list = store[collectionName];
    const idx = list.findIndex((d) => String(d._id) === String(plain._id));
    if (idx >= 0) list[idx] = { ...plain };
    else list.push({ ...plain });
    Object.assign(doc, plain);
    return doc;
  };
  return doc;
}

function installInMemoryDb(store) {
  const originals = {
    startSession: mongoose.startSession,
    models: {}
  };

  mongoose.startSession = async () => ({
    async withTransaction(fn) {
      return fn(this);
    },
    async endSession() {}
  });

  const modelEntries = [
    ['users', User],
    ['households', Household],
    ['memberships', Membership],
    ['combinedGroups', CombinedGroup],
    ['transactions', Transaction],
    ['approvalRequests', ApprovalRequest],
    ['notifications', Notification],
    ['auditLogs', AuditLog]
  ];

  for (const [name, Model] of modelEntries) {
    originals.models[name] = {
      find: Model.find,
      findOne: Model.findOne,
      findById: Model.findById,
      countDocuments: Model.countDocuments,
      create: Model.create,
      bulkWrite: Model.bulkWrite
    };

    Model.find = (filter = {}) =>
      makeQuery((q) => {
        const list = store[name].filter((d) => matchesFilter(d, filter));
        return q._lean ? list.map((d) => ({ ...d })) : list.map((d) => wrapDoc(store, name, d));
      });

    Model.findOne = (filter = {}) =>
      makeQuery((q) => {
        const found = store[name].find((d) => matchesFilter(d, filter));
        if (!found) return null;
        return q._lean ? { ...found } : wrapDoc(store, name, found);
      });

    Model.findById = (id) =>
      makeQuery((q) => {
        const found = store[name].find((d) => String(d._id) === String(id));
        if (!found) return null;
        return q._lean ? { ...found } : wrapDoc(store, name, found);
      });

    Model.countDocuments = (filter = {}) =>
      makeQuery(() => store[name].filter((d) => matchesFilter(d, filter)).length);

    Model.create = async (input) => {
      const isArr = Array.isArray(input);
      const items = isArr ? input : [input];
      const created = items.map((item) => {
        const plain = {
          _id: item._id || new mongoose.Types.ObjectId(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...item
        };
        store[name].push(plain);
        return wrapDoc(store, name, plain);
      });
      return isArr ? created : created[0];
    };

    Model.bulkWrite = async (ops = []) => {
      for (const op of ops) {
        if (op.updateOne) {
          const target = store[name].find((d) => matchesFilter(d, op.updateOne.filter));
          if (target && op.updateOne.update?.$set) {
            Object.assign(target, op.updateOne.update.$set, { updatedAt: new Date() });
          }
        }
      }
      return { modifiedCount: ops.length };
    };
  }

  return () => {
    mongoose.startSession = originals.startSession;
    for (const [name, Model] of modelEntries) {
      Object.assign(Model, originals.models[name]);
    }
  };
}

class SocketTestClient {
  constructor(port, authPayload) {
    this.port = port;
    this.authPayload = authPayload;
    this.events = [];
    this.closed = false;
    this.closeWaiters = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${this.port}/socket.io/?EIO=4&transport=websocket`);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 4000);

      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });

      ws.on('close', () => {
        this.closed = true;
        for (const fn of this.closeWaiters) fn();
        this.closeWaiters = [];
      });

      ws.on('message', (raw) => {
        const msg = raw.toString();
        if (msg.startsWith('0')) {
          ws.send(`40${JSON.stringify(this.authPayload)}`);
        } else if (msg === '2') {
          ws.send('3');
        } else if (msg.startsWith('40')) {
          clearTimeout(timer);
          resolve();
        } else if (msg.startsWith('44')) {
          clearTimeout(timer);
          reject(new Error(msg));
        } else if (msg.startsWith('42')) {
          const [eventName, payload] = JSON.parse(msg.slice(2));
          this.events.push({ eventName, payload });
        }
      });
    });
  }

  waitForClose(timeoutMs = 3000) {
    if (this.closed) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Expected socket close timeout')), timeoutMs);
      this.closeWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  close() {
    if (this.ws && !this.closed) this.ws.close();
  }
}

describe('Phase A & Phase B SQA Remediation Verification Suite', () => {
  let store;
  let restoreDb;

  beforeEach(() => {
    clearRevokedAccessTokens();
    clearSocketEventDeduplicationCache();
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
    restoreDb = installInMemoryDb(store);
  });

  afterEach(() => {
    if (restoreDb) restoreDb();
    setSocketInstance(null);
    clearRevokedAccessTokens();
  });

  it('BUG-001 & BUG-013: Vercel serverless entrypoint and Render Docker config are both valid with non-blocking root/health and listener guard', async () => {
    const backendRoot = fileURLToPath(new URL('..', import.meta.url));
    const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

    const vercelJson = JSON.parse(await fs.readFile(path.join(backendRoot, 'vercel.json'), 'utf8'));
    assert.ok(Array.isArray(vercelJson.rewrites) && vercelJson.rewrites.length > 0);
    assert.equal(vercelJson.rewrites[0].destination, '/api/index.js');

    const apiIndexJs = await fs.readFile(path.join(backendRoot, 'api', 'index.js'), 'utf8');
    assert.match(apiIndexJs, /export default async function handler/);
    assert.match(apiIndexJs, /isNonBlockingPath/);

    const renderYaml = await fs.readFile(path.join(repoRoot, 'render.yaml'), 'utf8');
    assert.match(renderYaml, /runtime:\s*docker/);
    assert.match(renderYaml, /healthCheckPath:\s*\/health/);

    const dbJs = await fs.readFile(path.join(backendRoot, 'src', 'config', 'database.js'), 'utf8');
    assert.match(dbJs, /connectionListenersAttached/);

    // Verify Express root endpoint returns 200 JSON and favicon returns 204 without touching DB
    const app = createApp(testConfig);
    const rootRes = await request(app).get('/');
    assert.equal(rootRes.status, 200);
    assert.equal(rootRes.body.success, true);

    const favRes = await request(app).get('/favicon.ico');
    assert.equal(favRes.status, 204);
  });

  it('BUG-003: Historical payer-credit migration supports dry-run, snapshot export, historical combined group attribution, idempotency, and 0-paisa drift', async () => {
    const householdId = new mongoose.Types.ObjectId();
    const userA = new mongoose.Types.ObjectId();
    const userB = new mongoose.Types.ObjectId();
    const userC = new mongoose.Types.ObjectId();
    const memA = new mongoose.Types.ObjectId();
    const memB = new mongoose.Types.ObjectId();
    const memC = new mongoose.Types.ObjectId();
    const histGroupId = new mongoose.Types.ObjectId();

    store.households.push({ _id: householdId, name: 'Mirpur Flat', currencySymbol: '৳' });
    // Pre-migration stale caches (reflecting legacy bug where Paid By received 0 payer credit)
    store.memberships.push(
      {
        _id: memA,
        householdId,
        userId: userA,
        displayName: 'Member A',
        role: ROLES.ADMIN,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        totalDepositsPaisa: 300000,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 300000,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0
      },
      {
        _id: memB,
        householdId,
        userId: userB,
        displayName: 'Member B',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 300000,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: -300000
      },
      {
        _id: memC,
        householdId,
        userId: userC,
        displayName: 'Member C',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 300000,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: -300000
      }
    );

    // Combined group active during 2026-03-01 .. 2026-03-31, uncombined on 2026-04-01
    store.combinedGroups.push({
      _id: histGroupId,
      householdId,
      name: 'A & B',
      status: COMBINED_GROUP_STATUSES.UNCOMBINED,
      memberIds: [memA, memB],
      combinedDate: '2026-03-01',
      uncombinedDate: '2026-04-01'
    });

    const depId = new mongoose.Types.ObjectId();
    const expInGroupId = new mongoose.Types.ObjectId();
    const expAfterUncombineId = new mongoose.Types.ObjectId();

    store.transactions.push(
      {
        _id: depId,
        householdId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'March Deposit',
        amountPaisa: 300000,
        effectiveDate: '2026-03-02',
        yearMonth: '2026-03',
        targetMemberId: memA,
        createdByUserId: userA,
        createdByMemberId: memA,
        createdByName: 'Member A'
      },
      {
        _id: expInGroupId,
        householdId,
        type: TRANSACTION_TYPES.EXPENSE,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'March Groceries',
        amountPaisa: 600000,
        effectiveDate: '2026-03-10',
        yearMonth: '2026-03',
        paidByMemberId: memB,
        paidByName: 'Member B',
        // Legacy document missing payerCreditPaisa and payerCombinedGroupId
        createdByUserId: userA,
        createdByMemberId: memA,
        createdByName: 'Member A',
        shares: [
          { memberId: memA, userId: userA, memberName: 'Member A', sharePaisa: 200000 },
          { memberId: memB, userId: userB, memberName: 'Member B', sharePaisa: 200000 },
          { memberId: memC, userId: userC, memberName: 'Member C', sharePaisa: 200000 }
        ]
      },
      {
        _id: expAfterUncombineId,
        householdId,
        type: TRANSACTION_TYPES.EXPENSE,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'April Utilities',
        amountPaisa: 300000,
        effectiveDate: '2026-04-05',
        yearMonth: '2026-04',
        paidByMemberId: memB,
        paidByName: 'Member B',
        createdByUserId: userC,
        createdByMemberId: memC,
        createdByName: 'Member C',
        shares: [
          { memberId: memA, userId: userA, memberName: 'Member A', sharePaisa: 100000 },
          { memberId: memB, userId: userB, memberName: 'Member B', sharePaisa: 100000 },
          { memberId: memC, userId: userC, memberName: 'Member C', sharePaisa: 100000 }
        ]
      }
    );

    assert.equal(resolveHistoricalCombinedGroupId(memB, '2026-03-10', store.combinedGroups), String(histGroupId));
    assert.equal(resolveHistoricalCombinedGroupId(memB, '2026-04-05', store.combinedGroups), null);

    const snapshotPath = path.join(os.tmpdir(), `houseledger-mig-snap-${Date.now()}.json`);
    try {
      // 1. Dry-run mutates NOTHING and exports pre-migration snapshot
      const dryRunReport = await runExpensePayerCreditMigration({
        dryRun: true,
        snapshotOutputPath: snapshotPath,
        log: { info() {} }
      });
      assert.equal(dryRunReport.dryRun, true);
      assert.equal(dryRunReport.allHouseholdsBalanced, true);
      assert.equal(dryRunReport.households[0].plannedTransactionUpdates, 3);
      assert.equal(dryRunReport.households[0].appliedTransactionUpdates, 0);
      assert.equal(store.memberships.find((m) => String(m._id) === String(memB)).currentBalancePaisa, -300000);

      const snapshotContent = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));
      assert.equal(snapshotContent.households.length, 1);
      assert.equal(snapshotContent.households[0].memberBalancesBefore.length, 1);

      // 2. First real run backfills payer fields and reconciles all cached balances atomically
      const run1 = await runExpensePayerCreditMigration({
        dryRun: false,
        log: { info() {} }
      });
      assert.equal(run1.allHouseholdsBalanced, true);
      assert.equal(run1.totalTransactionsUpdated, 3);

      const migratedExp1 = store.transactions.find((t) => String(t._id) === String(expInGroupId));
      const migratedExp2 = store.transactions.find((t) => String(t._id) === String(expAfterUncombineId));
      const migratedDep = store.transactions.find((t) => String(t._id) === String(depId));

      assert.equal(migratedExp1.payerCreditPaisa, 600000);
      assert.equal(String(migratedExp1.payerCombinedGroupId), String(histGroupId));
      assert.equal(migratedExp1.effectiveDate, '2026-03-10'); // Historical fields preserved
      assert.equal(migratedExp2.payerCreditPaisa, 300000);
      assert.equal(migratedExp2.payerCombinedGroupId ?? null, null);
      assert.equal(migratedDep.payerCreditPaisa, 0);

      const updatedB = store.memberships.find((m) => String(m._id) === String(memB));
      assert.equal(updatedB.totalExpensePayerCreditPaisa, 900000);
      assert.equal(updatedB.currentBalancePaisa, 600000); // +900,000 credit - 300,000 shares

      const recon = verifyLedgerReconciliation(store.memberships, store.transactions);
      assert.equal(recon.isBalanced, true);
      assert.equal(recon.discrepancies.length, 0);
      assert.equal(recon.computed.totalHouseholdBalancePaisa, 300000); // Equals total deposits

      // 3. Second real run is 100% idempotent — zero duplicate credits, zero writes
      const run2 = await runExpensePayerCreditMigration({
        dryRun: false,
        log: { info() {} }
      });
      assert.equal(run2.totalTransactionsUpdated, 0);
      assert.equal(run2.totalMembersReconciled, 0);
      assert.equal(run2.households[0].wasBalancedBefore, true);
      assert.equal(store.memberships.find((m) => String(m._id) === String(memB)).currentBalancePaisa, 600000);
    } finally {
      await fs.rm(snapshotPath, { force: true });
    }
  });

  it('BUG-004: ApprovalRequest Mongoose schema preserves payerCreditPaisa and payerCombinedGroupId in originalSnapshot', async () => {
    const groupId = new mongoose.Types.ObjectId();
    const doc = new ApprovalRequest({
      householdId: new mongoose.Types.ObjectId(),
      transactionId: new mongoose.Types.ObjectId(),
      requestType: REQUEST_TYPES.EDIT,
      status: REQUEST_STATUSES.PENDING,
      reason: 'Fix payer selection',
      requesterUserId: new mongoose.Types.ObjectId(),
      requesterMemberId: new mongoose.Types.ObjectId(),
      requesterName: 'Alice',
      originalCreatorUserId: new mongoose.Types.ObjectId(),
      originalCreatorName: 'Bob',
      originalSnapshot: {
        type: TRANSACTION_TYPES.EXPENSE,
        title: 'Grocery',
        description: 'Weekly',
        amountPaisa: 400000,
        effectiveDate: '2026-03-10',
        paidByMemberId: new mongoose.Types.ObjectId(),
        paidByName: 'Bob',
        payerCreditPaisa: 400000,
        payerCombinedGroupId: groupId
      },
      proposedChanges: {
        amountPaisa: 450000
      }
    });

    await doc.validate();
    const plain = doc.toObject();
    assert.equal(plain.originalSnapshot.payerCreditPaisa, 400000);
    assert.equal(String(plain.originalSnapshot.payerCombinedGroupId), String(groupId));
  });

  it('BUG-005: Socket.IO CORS validator enforces strict origin allowlist in production and never reflects arbitrary origins', () => {
    const check = (validator, origin) =>
      new Promise((resolve) => {
        validator(origin, (err, allowed) => resolve({ err, allowed }));
      });

    return (async () => {
      // Production with explicit allowlist
      const prodExplicit = createSocketCorsOriginValidator({
        isProduction: true,
        corsOrigins: ['https://app.houseledger.app']
      });
      assert.equal((await check(prodExplicit, undefined)).allowed, true); // Native Flutter mobile client
      assert.equal((await check(prodExplicit, 'https://app.houseledger.app')).allowed, true);
      const blocked1 = await check(prodExplicit, 'https://evil.example.com');
      assert.ok(blocked1.err instanceof Error);
      assert.equal(blocked1.allowed, false);

      // Production with empty allowlist MUST reject browser origins (no permissive `origin: true` fallback)
      const prodEmpty = createSocketCorsOriginValidator({
        isProduction: true,
        corsOrigins: []
      });
      assert.equal((await check(prodEmpty, undefined)).allowed, true); // Native Flutter mobile client
      const blocked2 = await check(prodEmpty, 'https://evil.example.com');
      assert.ok(blocked2.err instanceof Error);
      assert.equal(blocked2.allowed, false);

      // Non-production dev/test with empty allowlist allows local tooling
      const devEmpty = createSocketCorsOriginValidator({
        isProduction: false,
        corsOrigins: []
      });
      assert.equal((await check(devEmpty, 'http://localhost:3000')).allowed, true);
    })();
  });

  it('BUG-007: Rejects inactive or post-joining-date Paid By members on expense creation and edit requests', async () => {
    const app = createApp(testConfig);
    const householdId = new mongoose.Types.ObjectId();
    const adminUserId = new mongoose.Types.ObjectId();
    const inactiveUserId = new mongoose.Types.ObjectId();
    const lateUserId = new mongoose.Types.ObjectId();
    const adminMemId = new mongoose.Types.ObjectId();
    const inactiveMemId = new mongoose.Types.ObjectId();
    const lateMemId = new mongoose.Types.ObjectId();

    store.households.push({ _id: householdId, name: 'Test Flat', currencyCode: 'BDT', currencySymbol: '৳' });
    store.users.push({
      _id: adminUserId,
      fullName: 'Admin One',
      email: 'admin@test.com',
      isGlobalActive: true,
      status: USER_STATUSES.ACTIVE,
      mustChangePassword: false,
      tokenVersion: 0,
      activeHouseholdId: householdId
    });
    store.memberships.push(
      {
        _id: adminMemId,
        householdId,
        userId: adminUserId,
        displayName: 'Admin One',
        role: ROLES.ADMIN,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        activeIntervals: [{ startDate: '2026-01-01', endDate: '' }],
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0
      },
      {
        _id: inactiveMemId,
        householdId,
        userId: inactiveUserId,
        displayName: 'Former Member',
        role: ROLES.MEMBER,
        isActive: false,
        joiningDate: '2026-01-01',
        deactivatedDate: '2026-02-01',
        activeIntervals: [{ startDate: '2026-01-01', endDate: '2026-02-01' }],
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0
      },
      {
        _id: lateMemId,
        householdId,
        userId: lateUserId,
        displayName: 'Late Joiner',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-04-01',
        deactivatedDate: '',
        activeIntervals: [{ startDate: '2026-04-01', endDate: '' }],
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0
      }
    );

    const token = signAccessToken(
      { userId: adminUserId, householdId, membershipId: adminMemId, role: ROLES.ADMIN, tokenVersion: 0 },
      testConfig.jwt
    );

    // 1. Deactivated Paid By on 2026-03-10 -> rejected 400
    const resInactive = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'March Grocery',
        amountPaisa: 200000,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(inactiveMemId)
      });
    assert.equal(resInactive.status, 400);
    assert.match(resInactive.body.error.message, /not an eligible active member/);

    // 2. Late joiner Paid By on 2026-03-10 (joined 2026-04-01) -> rejected 400
    const resLate = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'March Grocery',
        amountPaisa: 200000,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(lateMemId)
      });
    assert.equal(resLate.status, 400);

    // 3. Valid eligible Paid By -> 201
    const resValid = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'March Grocery',
        amountPaisa: 200000,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(adminMemId)
      });
    assert.equal(resValid.status, 201);
    const txId = resValid.body.data.id || resValid.body.data._id;

    // 4. Edit request proposing deactivated Paid By -> rejected 400
    const resBadEdit = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        transactionId: String(txId),
        reason: 'Reassign to former member',
        proposedChanges: { paidByMemberId: String(inactiveMemId) }
      });
    assert.equal(resBadEdit.status, 400);
    assert.match(resBadEdit.body.error.message, /not an eligible active member/);
  });

  it('BUG-008 & BUG-009: Logout revokes caller access token & socket immediately, change-password evicts all sockets, and /auth/me includes full balance breakdown', async () => {
    const app = createApp(testConfig);
    const server = http.createServer(app);
    const io = initSocketServer(server, testConfig, { info() {}, warn() {}, debug() {}, error() {} });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      const householdId = new mongoose.Types.ObjectId();
      const userId = new mongoose.Types.ObjectId();
      const memId = new mongoose.Types.ObjectId();
      const passwordHash = await bcrypt.hash('InitialPass123!', 10);

      store.households.push({ _id: householdId, name: 'Dhaka Flat', currencyCode: 'BDT', currencySymbol: '৳' });
      store.users.push({
        _id: userId,
        fullName: 'Arif Member',
        email: 'arif@test.com',
        passwordHash,
        isGlobalActive: true,
        status: USER_STATUSES.ACTIVE,
        mustChangePassword: false,
        tokenVersion: 0,
        activeHouseholdId: householdId,
        refreshTokens: []
      });
      store.memberships.push({
        _id: memId,
        householdId,
        userId,
        displayName: 'Arif Member',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        totalDepositsPaisa: 500000,
        totalExpensePayerCreditPaisa: 400000,
        totalExpenseSharePaisa: 250000,
        netSettlementTransferPaisa: -50000,
        currentBalancePaisa: 600000
      });

      // Login on Device A & Device B
      const loginA = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'arif@test.com', password: 'InitialPass123!', deviceInfo: 'phone-a' });
      assert.equal(loginA.status, 200);
      const { accessToken: tokenA, refreshToken: refreshA } = loginA.body.data;

      const loginB = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'arif@test.com', password: 'InitialPass123!', deviceInfo: 'phone-b' });
      assert.equal(loginB.status, 200);
      const { accessToken: tokenB } = loginB.body.data;

      // BUG-009: /auth/me includes totalExpensePayerCreditPaisa & netSettlementTransferPaisa
      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenA}`);
      assert.equal(meRes.status, 200);
      assert.equal(meRes.body.data.membership.totalDepositsPaisa, 500000);
      assert.equal(meRes.body.data.membership.totalExpensePayerCreditPaisa, 400000);
      assert.equal(meRes.body.data.membership.totalExpenseSharePaisa, 250000);
      assert.equal(meRes.body.data.membership.netSettlementTransferPaisa, -50000);
      assert.equal(meRes.body.data.membership.currentBalancePaisa, 600000);

      // Connect real Socket.IO clients for Device A and Device B
      const sockA = new SocketTestClient(port, { token: tokenA });
      const sockB = new SocketTestClient(port, { token: tokenB });
      await sockA.connect();
      await sockB.connect();

      // Single-device logout on Device A
      const closeAPromise = sockA.waitForClose();
      const logoutRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ refreshToken: refreshA });
      assert.equal(logoutRes.status, 200);

      // Device A socket immediately evicted with USER_LOGGED_OUT
      await closeAPromise;
      assert.ok(sockA.events.some((e) => e.eventName === SOCKET_EVENTS.SESSION_REVOKED));

      // Device A access token immediately rejected (401)
      const meAfterLogoutA = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenA}`);
      assert.equal(meAfterLogoutA.status, 401);

      // Device B remains valid until password change
      assert.equal(sockB.closed, false);
      const meB = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenB}`);
      assert.equal(meB.status, 200);

      // Password change evicts Device B's live socket immediately
      const closeBPromise = sockB.waitForClose();
      const changeRes = await request(app)
        .put('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          currentPassword: 'InitialPass123!',
          newPassword: 'UpdatedStrongPass456!',
          confirmPassword: 'UpdatedStrongPass456!'
        });
      assert.equal(changeRes.status, 200);

      await closeBPromise;
      assert.ok(
        sockB.events.some(
          (e) => e.eventName === SOCKET_EVENTS.SESSION_REVOKED && e.payload?.data?.reason === 'PASSWORD_CHANGED'
        )
      );

      sockA.close();
      sockB.close();
    } finally {
      io.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('BUG-011: Reactivating a deactivated member preserves inactive gap in activeIntervals and rejects joiningDate > deactivatedDate', async () => {
    const app = createApp(testConfig);
    const householdId = new mongoose.Types.ObjectId();
    const adminUserId = new mongoose.Types.ObjectId();
    const memberUserId = new mongoose.Types.ObjectId();
    const adminMemId = new mongoose.Types.ObjectId();
    const memberMemId = new mongoose.Types.ObjectId();

    store.households.push({ _id: householdId, name: 'Interval Flat', currencyCode: 'BDT', currencySymbol: '৳' });
    store.users.push(
      {
        _id: adminUserId,
        fullName: 'Admin',
        email: 'admin@intervals.test',
        isGlobalActive: true,
        status: USER_STATUSES.ACTIVE,
        mustChangePassword: false,
        tokenVersion: 0,
        activeHouseholdId: householdId
      },
      {
        _id: memberUserId,
        fullName: 'Seasonal Member',
        email: 'seasonal@intervals.test',
        isGlobalActive: true,
        status: USER_STATUSES.ACTIVE,
        mustChangePassword: false,
        tokenVersion: 0,
        activeHouseholdId: householdId,
        refreshTokens: []
      }
    );
    store.memberships.push(
      {
        _id: adminMemId,
        householdId,
        userId: adminUserId,
        displayName: 'Admin',
        role: ROLES.ADMIN,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        activeIntervals: [{ startDate: '2026-01-01', endDate: '' }],
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0
      },
      {
        _id: memberMemId,
        householdId,
        userId: memberUserId,
        displayName: 'Seasonal Member',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        activeIntervals: [{ startDate: '2026-01-01', endDate: '' }],
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0
      }
    );

    const adminToken = signAccessToken(
      { userId: adminUserId, householdId, membershipId: adminMemId, role: ROLES.ADMIN, tokenVersion: 0 },
      testConfig.jwt
    );

    // 1. Deactivate member effective 2026-02-01
    const deactRes = await request(app)
      .patch(`/api/v1/members/${memberMemId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, effectiveDate: '2026-02-01' });
    assert.equal(deactRes.status, 200);

    // 2. Reject setting joiningDate after deactivatedDate (2026-02-15 > 2026-02-01)
    const badJoinRes = await request(app)
      .patch(`/api/v1/members/${memberMemId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ joiningDate: '2026-02-15' });
    assert.equal(badJoinRes.status, 400);

    // 3. Reactivate member effective 2026-03-01
    const reactRes = await request(app)
      .patch(`/api/v1/members/${memberMemId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true, effectiveDate: '2026-03-01' });
    assert.equal(reactRes.status, 200);

    const updatedMember = store.memberships.find((m) => String(m._id) === String(memberMemId));
    assert.deepEqual(updatedMember.activeIntervals, [
      { startDate: '2026-01-01', endDate: '2026-02-01' },
      { startDate: '2026-03-01', endDate: '' }
    ]);

    // Verify historical gap preservation
    assert.equal(isMemberEligibleOnDate(updatedMember, '2026-01-15'), true);
    assert.equal(isMemberEligibleOnDate(updatedMember, '2026-02-01'), false);
    assert.equal(isMemberEligibleOnDate(updatedMember, '2026-02-15'), false);
    assert.equal(isMemberEligibleOnDate(updatedMember, '2026-03-01'), true);
    assert.equal(isMemberEligibleOnDate(updatedMember, '2026-03-20'), true);

    // Backdated expense during inactive gap (2026-02-15) must NOT include reactivated member
    const backdatedExp = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'February Gas Bill',
        amountPaisa: 100000,
        effectiveDate: '2026-02-15',
        paidByMemberId: String(adminMemId)
      });
    assert.equal(backdatedExp.status, 201);
    assert.equal(backdatedExp.body.data.shares.length, 1);
    assert.equal(String(backdatedExp.body.data.shares[0].memberId), String(adminMemId));
  });

  it('BUG-012: Zod v4 socket envelope validation strips sensitive keys and parses structured payloads cleanly', () => {
    const payload = buildSocketPayload({
      householdId: new mongoose.Types.ObjectId(),
      type: SOCKET_EVENTS.EXPENSE_CREATED,
      actorUserId: new mongoose.Types.ObjectId(),
      data: {
        title: 'Water Bill',
        amountPaisa: 50000,
        passwordHash: 'secret-should-be-stripped',
        inviteCode: 'HL-SECRET'
      }
    });

    assert.equal(payload.type, SOCKET_EVENTS.EXPENSE_CREATED);
    assert.equal(payload.data.title, 'Water Bill');
    assert.equal('passwordHash' in payload.data, false);
    assert.equal('inviteCode' in payload.data, false);
  });

  it('Admin Settings Database Status: GET /api/v1/household/database-status reports live MongoDB status & record counts for Admin only', async () => {
    const app = createApp(testConfig);
    const householdId = new mongoose.Types.ObjectId();
    const adminUserId = new mongoose.Types.ObjectId();
    const memberUserId = new mongoose.Types.ObjectId();
    const adminMemId = new mongoose.Types.ObjectId();
    const memberMemId = new mongoose.Types.ObjectId();

    store.households.push({ _id: householdId, name: 'Status Flat', currencyCode: 'BDT', currencySymbol: '৳' });
    store.users.push(
      {
        _id: adminUserId,
        fullName: 'Admin One',
        email: 'admin@status.test',
        isGlobalActive: true,
        status: USER_STATUSES.ACTIVE,
        mustChangePassword: false,
        tokenVersion: 0,
        activeHouseholdId: householdId
      },
      {
        _id: memberUserId,
        fullName: 'Member One',
        email: 'member@status.test',
        isGlobalActive: true,
        status: USER_STATUSES.ACTIVE,
        mustChangePassword: false,
        tokenVersion: 0,
        activeHouseholdId: householdId
      }
    );
    store.memberships.push(
      {
        _id: adminMemId,
        householdId,
        userId: adminUserId,
        displayName: 'Admin One',
        role: ROLES.ADMIN,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: ''
      },
      {
        _id: memberMemId,
        householdId,
        userId: memberUserId,
        displayName: 'Member One',
        role: ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: ''
      }
    );
    store.transactions.push({
      _id: new mongoose.Types.ObjectId(),
      householdId,
      type: TRANSACTION_TYPES.DEPOSIT,
      status: TRANSACTION_STATUSES.ACTIVE,
      amountPaisa: 100000
    });

    const adminToken = signAccessToken(
      { userId: adminUserId, householdId, membershipId: adminMemId, role: ROLES.ADMIN, tokenVersion: 0 },
      testConfig.jwt
    );
    const memberToken = signAccessToken(
      { userId: memberUserId, householdId, membershipId: memberMemId, role: ROLES.MEMBER, tokenVersion: 0 },
      testConfig.jwt
    );

    // Non-admin member is blocked (403)
    const memberRes = await request(app)
      .get('/api/v1/household/database-status')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(memberRes.status, 403);

    // Admin sees Database is Live when mongoose readyState === 1
    const originalReadyState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    try {
      const adminRes = await request(app)
        .get('/api/v1/household/database-status')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(adminRes.status, 200);
      assert.equal(adminRes.body.data.isLive, true);
      assert.equal(adminRes.body.data.statusLabel, 'Database is Live');
      assert.equal(adminRes.body.data.engine, 'MongoDB');
      assert.equal(adminRes.body.data.collections.members, 2);
      assert.equal(adminRes.body.data.collections.transactions, 1);
    } finally {
      if (originalReadyState) {
        Object.defineProperty(mongoose.connection, 'readyState', originalReadyState);
      } else {
        delete mongoose.connection.readyState;
      }
    }
  });
});

