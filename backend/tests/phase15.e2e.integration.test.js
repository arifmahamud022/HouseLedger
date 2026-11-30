import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import WebSocket from 'ws';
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
  Notification,
  REQUEST_STATUSES,
  ROLES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction,
  USER_STATUSES,
  User
} from '../src/models/index.js';
import { SOCKET_EVENTS } from '../src/socket/socketEvents.js';
import {
  clearSocketEventDeduplicationCache,
  initSocketServer,
  setSocketInstance
} from '../src/socket/socketManager.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5095',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_phase15_test?replicaSet=rs0',
  JWT_SECRET: 'phase15-e2e-access-secret-minimum-32-characters-0001',
  JWT_REFRESH_SECRET: 'phase15-e2e-refresh-secret-minimum-32-characters-0002',
  JWT_RESTRICTED_SECRET: 'phase15-e2e-restricted-secret-minimum-32-characters-0003',
  BCRYPT_SALT_ROUNDS: '10',
  RATE_LIMIT_MAX_REQUESTS: '1000',
  AUTH_RATE_LIMIT_MAX_REQUESTS: '500',
  MUTATION_RATE_LIMIT_MAX_REQUESTS: '500'
});

/**
 * Real Engine.IO v4 / Socket.IO v4 TCP WebSocket client matching Flutter's `socket_io_client` v3 wire protocol.
 */
class SocketIoTestClient {
  constructor(port, authPayload = {}, headers = {}) {
    this.port = port;
    this.authPayload = authPayload;
    this.headers = headers;
    this.ws = null;
    this.events = [];
    this.waiters = [];
    this.ackCallbacks = new Map();
    this.nextAckId = 1;
    this.connected = false;
    this.closed = false;
    this.closeWaiters = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      const url = `ws://127.0.0.1:${this.port}/socket.io/?EIO=4&transport=websocket`;
      this.ws = new WebSocket(url, { headers: this.headers });

      const timer = setTimeout(() => reject(new Error('Socket.IO connect timeout')), 4000);

      this.ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });

      this.ws.on('close', () => {
        this.connected = false;
        this.closed = true;
        for (const fn of this.closeWaiters) fn();
        this.closeWaiters = [];
      });

      this.ws.on('message', (raw) => {
        const msg = raw.toString();
        if (msg.startsWith('0')) {
          const authJson =
            this.authPayload && Object.keys(this.authPayload).length > 0
              ? JSON.stringify(this.authPayload)
              : '';
          this.ws.send(`40${authJson}`);
          return;
        }
        if (msg === '2') {
          this.ws.send('3');
          return;
        }
        if (msg.startsWith('40')) {
          this.connected = true;
          clearTimeout(timer);
          resolve(this);
          return;
        }
        if (msg.startsWith('44')) {
          clearTimeout(timer);
          let payload = { message: 'CONNECT_ERROR' };
          try {
            payload = JSON.parse(msg.slice(2));
          } catch {
            // ignore
          }
          const err = new Error(payload.message || 'CONNECT_ERROR');
          err.connectError = payload;
          this.ws.close();
          reject(err);
          return;
        }
        if (msg.startsWith('43')) {
          const rest = msg.slice(2);
          const bracketIdx = rest.indexOf('[');
          const ackId = Number.parseInt(rest.slice(0, bracketIdx), 10);
          const args = JSON.parse(rest.slice(bracketIdx));
          const cb = this.ackCallbacks.get(ackId);
          if (cb) {
            this.ackCallbacks.delete(ackId);
            cb(args[0]);
          }
          return;
        }
        if (msg.startsWith('42')) {
          const [eventName, payload] = JSON.parse(msg.slice(2));
          const entry = { eventName, payload };
          this.events.push(entry);

          const remaining = [];
          for (const w of this.waiters) {
            if (w.predicate(entry)) {
              clearTimeout(w.timer);
              w.resolve(entry);
            } else {
              remaining.push(w);
            }
          }
          this.waiters = remaining;
        }
      });
    });
  }

  waitForEvent(eventName, { timeoutMs = 3000, match = null, afterIndex = 0 } = {}) {
    const predicate = (e) => e.eventName === eventName && (!match || match(e.payload));
    const existing = this.events.slice(afterIndex).find(predicate);
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for socket event "${eventName}"`));
      }, timeoutMs);
      this.waiters.push({ predicate, resolve, timer });
    });
  }

  emitWithAck(eventName, data, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      const ackId = this.nextAckId++;
      const timer = setTimeout(() => {
        this.ackCallbacks.delete(ackId);
        reject(new Error(`Timed out waiting for ack on "${eventName}"`));
      }, timeoutMs);
      this.ackCallbacks.set(ackId, (resp) => {
        clearTimeout(timer);
        resolve(resp);
      });
      this.ws.send(`42${ackId}${JSON.stringify([eventName, data])}`);
    });
  }

  waitForClose(timeoutMs = 3000) {
    if (this.closed) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for socket close')), timeoutMs);
      this.closeWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  close() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close();
    }
  }
}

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
    if (
      cond &&
      typeof cond === 'object' &&
      !(cond instanceof mongoose.Types.ObjectId) &&
      !Array.isArray(cond)
    ) {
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

function makeQuery(itemsOrDoc, { wrapDocFn = null, populateFn = null } = {}) {
  let sortSpec = null;
  let skipCount = 0;
  let limitCount = null;
  let isLean = false;
  const populateSpecs = [];

  const applyPopulate = (item) => {
    if (!item || !populateFn || populateSpecs.length === 0) return item;
    let copy = { ...item };
    for (const spec of populateSpecs) {
      copy = populateFn(copy, spec);
    }
    return copy;
  };

  const evaluate = () => {
    if (!Array.isArray(itemsOrDoc)) {
      if (!itemsOrDoc) return null;
      const populated = applyPopulate(itemsOrDoc);
      return isLean || !wrapDocFn ? { ...populated } : wrapDocFn(populated);
    }
    let list = itemsOrDoc.map((item) => {
      const populated = applyPopulate(item);
      return isLean || !wrapDocFn ? { ...populated } : wrapDocFn(populated);
    });
    if (sortSpec) {
      const entries = Object.entries(sortSpec);
      list.sort((a, b) => {
        for (const [field, dir] of entries) {
          const av = a[field] instanceof Date ? a[field].getTime() : (a[field] ?? '');
          const bv = b[field] instanceof Date ? b[field].getTime() : (b[field] ?? '');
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
    populate(field, select) {
      populateSpecs.push({ field, select });
      return query;
    },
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

describe('Phase 15 — Complete Backend & Flutter Contract E2E Integration Suite (HTTP + Real Socket.IO)', () => {
  const originals = {};
  let app;
  let httpServer;
  let io;
  let port;
  let openClients;
  let store;
  let householdId;
  let adminUser;
  let memAdmin;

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
        const clean = { ...proxy.toObject(), updatedAt: new Date() };
        const arr = store[collectionName];
        const idx = arr.findIndex((item) => String(item._id) === String(clean._id));
        if (idx >= 0) arr[idx] = clean;
        else arr.push(clean);
        proxy.updatedAt = clean.updatedAt;
        return proxy;
      }
    };
    return proxy;
  }

  function populateMembership(doc, spec) {
    if (spec.field === 'userId') {
      const user = store.users.find((u) => String(u._id) === String(doc.userId));
      return { ...doc, userId: user ? { ...user } : doc.userId };
    }
    if (spec.field === 'householdId') {
      const hh = store.households.find((h) => String(h._id) === String(doc.householdId));
      return { ...doc, householdId: hh ? { ...hh } : doc.householdId };
    }
    return doc;
  }

  async function trackClient(client) {
    openClients.push(client);
    return client.connect();
  }

  beforeEach(async () => {
    openClients = [];
    clearSocketEventDeduplicationCache();

    householdId = new mongoose.Types.ObjectId();
    const adminHash = await bcrypt.hash('AdminPass#2026', testConfig.bcryptSaltRounds);

    const household = {
      _id: householdId,
      name: 'HouseLedger Villa',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'HL-PHASE15',
      address: 'Dhaka, Bangladesh',
      notes: 'Phase 15 E2E Household',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z')
    };

    adminUser = {
      _id: new mongoose.Types.ObjectId(),
      fullName: 'Admin Rafi',
      email: 'admin@houseledger.app',
      passwordHash: adminHash,
      phone: '+8801700000001',
      avatarColorIndex: 0,
      role: ROLES.ADMIN,
      status: USER_STATUSES.ACTIVE,
      isGlobalActive: true,
      activeHouseholdId: householdId,
      tokenVersion: 0,
      mustChangePassword: false,
      refreshTokens: [],
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z')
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
      activeCombinedGroupId: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z')
    };

    store = {
      households: [household],
      users: [adminUser],
      memberships: [memAdmin],
      combinedGroups: [],
      transactions: [],
      approvalRequests: [],
      notifications: [],
      auditLogs: []
    };

    // Patch Mongoose models cleanly against the in-memory store
    originals.startSession = mongoose.startSession;
    mongoose.startSession = async () => ({
      async withTransaction(fn) { return fn(); },
      async endSession() {}
    });

    originals.UserFindById = User.findById;
    originals.UserFindOne = User.findOne;
    originals.UserCreate = User.create;
    User.findById = (id) =>
      makeQuery(store.users.find((u) => String(u._id) === String(id)) || null, {
        wrapDocFn: (d) => wrapMutableDoc(d, 'users')
      });
    User.findOne = (filter) =>
      makeQuery(store.users.find((u) => matchesFilter(u, filter)) || null, {
        wrapDocFn: (d) => wrapMutableDoc(d, 'users')
      });
    User.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = [];
      for (const raw of list) {
        const doc = new User(raw);
        await doc.validate();
        const obj = {
          ...doc.toObject(),
          passwordHash: raw.passwordHash ?? doc.passwordHash,
          refreshTokens: raw.refreshTokens ?? doc.refreshTokens ?? [],
          createdAt: new Date(),
          updatedAt: new Date()
        };
        store.users.push(obj);
        created.push(wrapMutableDoc(obj, 'users'));
      }
      return Array.isArray(docs) ? created : created[0];
    };

    originals.HouseholdFindById = Household.findById;
    Household.findById = (id) =>
      makeQuery(store.households.find((h) => String(h._id) === String(id)) || null, {
        wrapDocFn: (d) => wrapMutableDoc(d, 'households')
      });

    originals.MembershipFindOne = Membership.findOne;
    originals.MembershipFind = Membership.find;
    originals.MembershipCreate = Membership.create;
    originals.MembershipUpdateMany = Membership.updateMany;
    originals.MembershipBulkWrite = Membership.bulkWrite;
    originals.MembershipCountDocuments = Membership.countDocuments;
    Membership.findOne = (filter) =>
      makeQuery(store.memberships.find((m) => matchesFilter(m, filter)) || null, {
        wrapDocFn: (d) => wrapMutableDoc(d, 'memberships'),
        populateFn: populateMembership
      });
    Membership.find = (filter) =>
      makeQuery(store.memberships.filter((m) => matchesFilter(m, filter)), {
        wrapDocFn: (d) => wrapMutableDoc(d, 'memberships'),
        populateFn: populateMembership
      });
    Membership.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = [];
      for (const raw of list) {
        const doc = new Membership(raw);
        await doc.validate();
        const obj = { ...doc.toObject(), createdAt: new Date(), updatedAt: new Date() };
        store.memberships.push(obj);
        created.push(wrapMutableDoc(obj, 'memberships'));
      }
      return Array.isArray(docs) ? created : created[0];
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
    Membership.bulkWrite = async (ops) => {
      for (const op of ops) {
        const { filter, update } = op.updateOne;
        const m = store.memberships.find((item) => matchesFilter(item, filter));
        if (m && update.$set) Object.assign(m, update.$set);
      }
      return { ok: 1 };
    };
    Membership.countDocuments = (filter) =>
      Promise.resolve(store.memberships.filter((m) => matchesFilter(m, filter)).length);

    originals.CombinedGroupFind = CombinedGroup.find;
    originals.CombinedGroupFindOne = CombinedGroup.findOne;
    originals.CombinedGroupCreate = CombinedGroup.create;
    CombinedGroup.find = (filter) =>
      makeQuery(store.combinedGroups.filter((g) => matchesFilter(g, filter)));
    CombinedGroup.findOne = (filter) =>
      makeQuery(store.combinedGroups.find((g) => matchesFilter(g, filter)) || null, {
        wrapDocFn: (d) => wrapMutableDoc(d, 'combinedGroups')
      });
    CombinedGroup.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = [];
      for (const raw of list) {
        const doc = new CombinedGroup(raw);
        await doc.validate();
        const obj = { ...doc.toObject(), createdAt: new Date(), updatedAt: new Date() };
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
      return Array.isArray(docs) ? created : created[0];
    };

    originals.TransactionFind = Transaction.find;
    originals.TransactionFindOne = Transaction.findOne;
    originals.TransactionCountDocuments = Transaction.countDocuments;
    originals.TransactionCreate = Transaction.create;
    Transaction.find = (filter) =>
      makeQuery(store.transactions.filter((t) => matchesFilter(t, filter)));
    Transaction.findOne = (filter) =>
      makeQuery(store.transactions.find((t) => matchesFilter(t, filter)) || null, {
        wrapDocFn: (d) => wrapMutableDoc(d, 'transactions')
      });
    Transaction.countDocuments = (filter) =>
      Promise.resolve(store.transactions.filter((t) => matchesFilter(t, filter)).length);
    Transaction.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = [];
      for (const raw of list) {
        const doc = new Transaction(raw);
        await doc.validate();
        const obj = { ...doc.toObject(), createdAt: new Date(), updatedAt: new Date() };
        if (obj.idempotencyKey) {
          const dup = store.transactions.find(
            (t) =>
              String(t.householdId) === String(obj.householdId) &&
              t.idempotencyKey === obj.idempotencyKey
          );
          if (dup) {
            const err = new Error('Duplicate idempotencyKey');
            err.code = 11000;
            throw err;
          }
        }
        store.transactions.push(obj);
        created.push(wrapMutableDoc(obj, 'transactions'));
      }
      return Array.isArray(docs) ? created : created[0];
    };

    originals.ApprovalRequestFind = ApprovalRequest.find;
    originals.ApprovalRequestFindOne = ApprovalRequest.findOne;
    originals.ApprovalRequestFindOneAndUpdate = ApprovalRequest.findOneAndUpdate;
    originals.ApprovalRequestCreate = ApprovalRequest.create;
    originals.ApprovalRequestCountDocuments = ApprovalRequest.countDocuments;
    ApprovalRequest.find = (filter) =>
      makeQuery(store.approvalRequests.filter((r) => matchesFilter(r, filter)));
    ApprovalRequest.findOne = (filter) =>
      makeQuery(store.approvalRequests.find((r) => matchesFilter(r, filter)) || null, {
        wrapDocFn: (d) => wrapMutableDoc(d, 'approvalRequests')
      });
    ApprovalRequest.findOneAndUpdate = (filter, update) => {
      const match = store.approvalRequests.find((r) => matchesFilter(r, filter)) || null;
      if (!match) return makeQuery(null);
      Object.assign(match, update.$set || {}, { updatedAt: new Date() });
      return makeQuery(match, { wrapDocFn: (d) => wrapMutableDoc(d, 'approvalRequests') });
    };
    ApprovalRequest.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = [];
      for (const raw of list) {
        const doc = new ApprovalRequest(raw);
        await doc.validate();
        const obj = { ...doc.toObject(), createdAt: new Date(), updatedAt: new Date() };
        store.approvalRequests.push(obj);
        created.push(wrapMutableDoc(obj, 'approvalRequests'));
      }
      return Array.isArray(docs) ? created : created[0];
    };
    ApprovalRequest.countDocuments = (filter) =>
      Promise.resolve(store.approvalRequests.filter((r) => matchesFilter(r, filter)).length);

    originals.NotificationFind = Notification.find;
    originals.NotificationCreate = Notification.create;
    originals.NotificationCountDocuments = Notification.countDocuments;
    originals.NotificationFindOneAndUpdate = Notification.findOneAndUpdate;
    originals.NotificationUpdateMany = Notification.updateMany;
    Notification.find = (filter) =>
      makeQuery(store.notifications.filter((n) => matchesFilter(n, filter)));
    Notification.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = list.map((raw) => {
        const doc = new Notification(raw);
        const obj = { ...doc.toObject(), createdAt: new Date(), updatedAt: new Date() };
        store.notifications.push(obj);
        return wrapMutableDoc(obj, 'notifications');
      });
      return Array.isArray(docs) ? created : created[0];
    };
    Notification.countDocuments = (filter) =>
      Promise.resolve(store.notifications.filter((n) => matchesFilter(n, filter)).length);
    Notification.findOneAndUpdate = (filter, update) => {
      const match = store.notifications.find((n) => matchesFilter(n, filter)) || null;
      if (!match) return makeQuery(null);
      if (update.$addToSet?.readByUserIds) {
        const uid = update.$addToSet.readByUserIds;
        match.readByUserIds = match.readByUserIds || [];
        if (!match.readByUserIds.some((id) => String(id) === String(uid))) {
          match.readByUserIds.push(uid);
        }
      }
      return makeQuery(match);
    };
    Notification.updateMany = async (filter, update) => {
      let modifiedCount = 0;
      for (const n of store.notifications) {
        if (matchesFilter(n, filter)) {
          if (update.$addToSet?.readByUserIds) {
            const uid = update.$addToSet.readByUserIds;
            n.readByUserIds = n.readByUserIds || [];
            if (!n.readByUserIds.some((id) => String(id) === String(uid))) {
              n.readByUserIds.push(uid);
              modifiedCount += 1;
            }
          }
        }
      }
      return { modifiedCount };
    };

    originals.AuditLogFind = AuditLog.find;
    originals.AuditLogCreate = AuditLog.create;
    originals.AuditLogCountDocuments = AuditLog.countDocuments;
    AuditLog.find = (filter) =>
      makeQuery(store.auditLogs.filter((a) => matchesFilter(a, filter)));
    AuditLog.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = list.map((raw) => {
        const doc = new AuditLog(raw);
        const obj = { ...doc.toObject(), createdAt: new Date() };
        store.auditLogs.push(obj);
        return wrapMutableDoc(obj, 'auditLogs');
      });
      return Array.isArray(docs) ? created : created[0];
    };
    AuditLog.countDocuments = (filter) =>
      Promise.resolve(store.auditLogs.filter((a) => matchesFilter(a, filter)).length);

    app = createApp(testConfig);
    httpServer = http.createServer(app);
    io = initSocketServer(httpServer, testConfig);
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    port = httpServer.address().port;
  });

  afterEach(async () => {
    for (const client of openClients) {
      client.close();
    }
    if (io) {
      await new Promise((resolve) => io.close(resolve));
      setSocketInstance(null);
    }
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }

    mongoose.startSession = originals.startSession;
    User.findById = originals.UserFindById;
    User.findOne = originals.UserFindOne;
    User.create = originals.UserCreate;
    Household.findById = originals.HouseholdFindById;
    Membership.findOne = originals.MembershipFindOne;
    Membership.find = originals.MembershipFind;
    Membership.create = originals.MembershipCreate;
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
    ApprovalRequest.findOneAndUpdate = originals.ApprovalRequestFindOneAndUpdate;
    ApprovalRequest.create = originals.ApprovalRequestCreate;
    ApprovalRequest.countDocuments = originals.ApprovalRequestCountDocuments;
    Notification.find = originals.NotificationFind;
    Notification.create = originals.NotificationCreate;
    Notification.countDocuments = originals.NotificationCountDocuments;
    Notification.findOneAndUpdate = originals.NotificationFindOneAndUpdate;
    Notification.updateMany = originals.NotificationUpdateMany;
    AuditLog.find = originals.AuditLogFind;
    AuditLog.create = originals.AuditLogCreate;
    AuditLog.countDocuments = originals.AuditLogCountDocuments;
  });

  it('Executes Scenarios A–I end-to-end across HTTP REST + Real Socket.IO + Approval Workflow + Flutter Contract', async () => {
    // =========================================================================
    // SCENARIO A: Admin logs in & creates Member A and Member B
    // =========================================================================
    const adminLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Request-Id', 'req-phase15-admin-login')
      .send({
        email: 'admin@houseledger.app',
        password: 'AdminPass#2026',
        deviceInfo: 'flutter-mobile'
      })
      .expect(200);

    assert.equal(adminLoginRes.body.success, true);
    assert.equal(adminLoginRes.body.data.mustChangePassword, false);
    assert.ok(adminLoginRes.body.data.accessToken);
    assert.ok(adminLoginRes.body.data.refreshToken);
    assert.equal(adminLoginRes.body.data.user.membership.role, 'ADMIN');
    assert.equal(adminLoginRes.body.data.user.membership.activeCombinedGroupId, null);

    let adminToken = adminLoginRes.body.data.accessToken;
    let adminRefresh = adminLoginRes.body.data.refreshToken;

    const createMemberARes = await request(app)
      .post('/api/v1/members')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Ayesha Rahman',
        email: 'ayesha@houseledger.app',
        temporaryPassword: 'TempPass#A1',
        role: 'MEMBER',
        joiningDate: '2026-01-01',
        phone: '+8801700000002',
        avatarColorIndex: 1
      })
      .expect(201);

    const memberA = createMemberARes.body.data;
    assert.equal(memberA.displayName, 'Ayesha Rahman');
    assert.equal(memberA.mustChangePassword, true);
    assert.equal(memberA.activeCombinedGroupId, null);

    const createMemberBRes = await request(app)
      .post('/api/v1/members')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Bilal Hasan',
        email: 'bilal@houseledger.app',
        temporaryPassword: 'TempPass#B1',
        role: 'MEMBER',
        joiningDate: '2026-01-01',
        phone: '+8801700000003',
        avatarColorIndex: 2
      })
      .expect(201);

    const memberB = createMemberBRes.body.data;
    assert.equal(memberB.displayName, 'Bilal Hasan');
    assert.equal(memberB.mustChangePassword, true);

    // =========================================================================
    // SCENARIO B: Mandatory first-login password change for Member A & Member B
    // =========================================================================
    const loginARes = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'ayesha@houseledger.app',
        password: 'TempPass#A1',
        deviceInfo: 'flutter-mobile'
      })
      .expect(200);

    assert.equal(loginARes.body.data.mustChangePassword, true);
    assert.ok(loginARes.body.data.passwordChangeToken);
    assert.equal(loginARes.body.data.accessToken, null);
    assert.equal(loginARes.body.data.refreshToken, null);
    assert.equal(loginARes.body.data.user.household, undefined); // Zero household data leak

    const restrictedTokenA = loginARes.body.data.passwordChangeToken;

    // Restricted token MUST NOT access dashboard or Socket.IO
    await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${restrictedTokenA}`)
      .expect(401);

    await assert.rejects(
      () => trackClient(new SocketIoTestClient(port, { token: restrictedTokenA })),
      (err) => err.message === 'AUTHENTICATION_FAILED' || err.message === 'PASSWORD_CHANGE_REQUIRED'
    );

    // Flutter sends deviceInfo + confirmPassword to PUT /api/v1/auth/change-password
    const changePassARes = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedTokenA}`)
      .send({
        currentPassword: 'TempPass#A1',
        newPassword: 'SecureAyesha#2026',
        confirmPassword: 'SecureAyesha#2026',
        deviceInfo: 'flutter-mobile'
      })
      .expect(200);

    assert.equal(changePassARes.body.data.mustChangePassword, false);
    assert.ok(changePassARes.body.data.accessToken);
    assert.ok(changePassARes.body.data.refreshToken);
    assert.equal(changePassARes.body.data.user.membership.id, memberA.id);
    assert.equal(changePassARes.body.data.user.membership.activeCombinedGroupId, null);
    const tokenA = changePassARes.body.data.accessToken;

    // Restricted token is invalidated after password change
    await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${restrictedTokenA}`)
      .send({
        currentPassword: 'SecureAyesha#2026',
        newPassword: 'AnotherPass#2026',
        confirmPassword: 'AnotherPass#2026',
        deviceInfo: 'flutter-mobile'
      })
      .expect(401);

    // Member B mandatory first-login password change
    const loginBRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bilal@houseledger.app', password: 'TempPass#B1', deviceInfo: 'flutter-mobile' })
      .expect(200);
    assert.equal(loginBRes.body.data.mustChangePassword, true);

    const changePassBRes = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${loginBRes.body.data.passwordChangeToken}`)
      .send({
        currentPassword: 'TempPass#B1',
        newPassword: 'SecureBilal#2026',
        confirmPassword: 'SecureBilal#2026',
        deviceInfo: 'flutter-mobile'
      })
      .expect(200);
    const tokenB = changePassBRes.body.data.accessToken;

    // RBAC check: Member A cannot create members or combine groups or add deposits
    await request(app)
      .post('/api/v1/members')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        fullName: 'Unauthorized User',
        email: 'unauth@houseledger.app',
        temporaryPassword: 'TempPass#U1',
        role: 'MEMBER',
        joiningDate: '2026-01-01'
      })
      .expect(403);

    // =========================================================================
    // CONNECT REAL TCP SOCKET.IO CLIENTS FOR ADMIN, MEMBER A, AND MEMBER B
    // =========================================================================
    const socketAdmin = await trackClient(new SocketIoTestClient(port, { token: adminToken }));
    const socketA = await trackClient(new SocketIoTestClient(port, { token: tokenA }));
    const socketB = await trackClient(new SocketIoTestClient(port, { token: tokenB }));

    const syncAdmin = await socketAdmin.waitForEvent(SOCKET_EVENTS.SESSION_SYNC);
    assert.equal(syncAdmin.payload.data.reason, 'CONNECTED');
    const resyncAck = await socketA.emitWithAck('session:resync', {
      lastSeenAt: syncAdmin.payload.emittedAt
    });
    assert.equal(resyncAck.ok, true);
    assert.equal(resyncAck.refreshRequired, true);

    // =========================================================================
    // SCENARIO C: Admin combines Member A and Member B
    // =========================================================================
    // Non-admin combine must be rejected (403)
    await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ memberIds: [memberA.id, memberB.id], name: 'Unauthorized Group' })
      .expect(403);

    // Self-combine must be rejected (400)
    await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ memberIds: [memberA.id, memberA.id] })
      .expect(400);

    const combineRes = await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'idem-combine-ab-1')
      .send({ memberIds: [memberA.id, memberB.id], name: 'Ayesha & Bilal' })
      .expect(201);

    const combinedGroup = combineRes.body.data;
    assert.equal(combinedGroup.name, 'Ayesha & Bilal');
    assert.equal(combinedGroup.status, 'ACTIVE');
    assert.equal(combinedGroup.memberCount, 2);

    // Overlapping combine must be rejected (409)
    await request(app)
      .post('/api/v1/combined-groups')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ memberIds: [memberA.id, String(memAdmin._id)] })
      .expect(409);

    // Verify Socket.IO delivered combined_group:created to all 3 clients
    for (const sock of [socketAdmin, socketA, socketB]) {
      const evt = await sock.waitForEvent(SOCKET_EVENTS.COMBINED_GROUP_CREATED);
      assert.equal(evt.payload.data.combinedGroup.id, combinedGroup.id);
    }

    // Verify /auth/me reflects activeCombinedGroupId for Member A
    const meARes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    assert.equal(meARes.body.data.membership.activeCombinedGroupId, combinedGroup.id);

    // =========================================================================
    // SCENARIO D: Member A creates Expense (৳900.00 = 90000 paisa) with Member B as Paid By
    // =========================================================================
    const expensePayload = {
      title: 'Weekly Bazaar & Groceries',
      amountPaisa: 90_000,
      effectiveDate: '2026-01-15',
      paidByMemberId: memberB.id,
      description: 'Vegetables, rice, and cooking oil'
    };

    const expenseRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', 'idem-expense-900')
      .send(expensePayload)
      .expect(201);

    const docId = (o) => String(o?.id ?? o?._id ?? '');
    const expenseTx = expenseRes.body.data;
    const expenseTxId = docId(expenseTx);
    assert.ok(expenseTxId.length > 0);
    assert.equal(expenseTx.type, 'EXPENSE');
    assert.equal(expenseTx.amountPaisa, 90_000);
    assert.equal(expenseTx.createdByName, 'Ayesha Rahman');
    assert.equal(expenseTx.paidByName, 'Bilal Hasan');
    assert.equal(expenseTx.shares.length, 3); // Admin + A + B = 3 individual shares (NOT 2!)
    for (const share of expenseTx.shares) {
      assert.equal(share.sharePaisa, 30_000);
    }

    // Idempotency replay test: identical Idempotency-Key returns same transaction without duplicating
    const replayRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', 'idem-expense-900')
      .send(expensePayload)
      .expect(200);
    assert.equal(docId(replayRes.body.data), expenseTxId);
    assert.equal(store.transactions.length, 1);

    // Real-time Socket.IO event delivered to all connected members
    for (const sock of [socketAdmin, socketA, socketB]) {
      const evt = await sock.waitForEvent(SOCKET_EVENTS.EXPENSE_CREATED);
      assert.equal(docId(evt.payload.data.transaction), expenseTxId);
    }

    // =========================================================================
    // SCENARIO E: Admin adds Deposit (৳1,500.00 = 150000 paisa) to Member A
    // =========================================================================
    // Non-admin deposit attempt MUST fail with 403
    await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        targetMemberId: memberA.id,
        amountPaisa: 150_000,
        effectiveDate: '2026-01-16',
        title: 'Unauthorized Deposit'
      })
      .expect(403);

    const depositRes = await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'idem-deposit-1500')
      .send({
        targetMemberId: memberA.id,
        amountPaisa: 150_000,
        effectiveDate: '2026-01-16',
        title: 'January Contribution',
        description: 'Cash deposit from Ayesha'
      })
      .expect(201);

    const depositTx = depositRes.body.data;
    const depositTxId = docId(depositTx);
    assert.ok(depositTxId.length > 0);
    assert.equal(depositTx.type, 'DEPOSIT');
    assert.equal(depositTx.amountPaisa, 150_000);
    assert.equal(depositTx.targetMemberId, memberA.id);
    assert.equal(depositTx.targetMemberName, 'Ayesha Rahman'); // Preserves actual member
    assert.equal(depositTx.createdByName, 'Admin Rafi'); // Preserves Admin creator

    for (const sock of [socketAdmin, socketA, socketB]) {
      const evt = await sock.waitForEvent(SOCKET_EVENTS.DEPOSIT_CREATED);
      assert.equal(docId(evt.payload.data.transaction), depositTxId);
    }

    // Also verify joining-date eligibility: add Member C joining on 2026-01-20; past expense stays 3-way
    const createMemberCRes = await request(app)
      .post('/api/v1/members')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Champa Begum',
        email: 'champa@houseledger.app',
        temporaryPassword: 'TempPass#C1',
        role: 'MEMBER',
        joiningDate: '2026-01-20'
      })
      .expect(201);
    const memberC = createMemberCRes.body.data;

    // =========================================================================
    // SCENARIO F: Verify Dashboards, Combined History, Pagination & Reconciliation
    // =========================================================================
    // Check Household Dashboard as Member B
    const dashRes = await request(app)
      .get('/api/v1/dashboards/household')
      .query({ yearMonth: '2026-01' })
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);

    const dash = dashRes.body.data;
    assert.equal(dash.financialSummary.totalDepositsPaisa, 150_000);
    assert.equal(dash.financialSummary.totalExpensePayerCreditsPaisa, 90_000);
    assert.equal(dash.financialSummary.totalExpensesPaisa, 90_000);
    assert.equal(dash.financialSummary.totalHouseholdBalancePaisa, 150_000);
    assert.equal(dash.financialSummary.activeMembersCount, 4);
    assert.equal(dash.reconciliation.isBalanced, true);

    // Display balances must show 1 COMBINED_GROUP (memberCount: 2) + Admin + Member C = 3 rows
    assert.equal(dash.displayBalances.length, 3);
    const groupRow = dash.displayBalances.find((row) => row.entityType === 'COMBINED_GROUP');
    assert.ok(groupRow);
    assert.equal(groupRow.id, combinedGroup.id);
    assert.equal(groupRow.name, 'Ayesha & Bilal');
    assert.equal(groupRow.memberCount, 2);
    assert.equal(groupRow.totalDepositsPaisa, 150_000);
    assert.equal(groupRow.totalExpensePayerCreditPaisa, 90_000);
    assert.equal(groupRow.totalExpenseSharePaisa, 60_000); // 30000 (A) + 30000 (B)
    assert.equal(groupRow.currentBalancePaisa, 180_000); // 150000 + 90000 - 60000

    // Verify Bilal (Paid By) received full Expense Payer Credit (+90,000, distinct from Admin Deposit 0) minus own share (-30,000):
    const bilalSummary = dash.financialSummary.memberSummaries.find((m) => (m.memberId ?? m.id) === memberB.id);
    assert.equal(bilalSummary.totalDepositsPaisa, 0);
    assert.equal(bilalSummary.totalExpensePayerCreditPaisa, 90_000);
    assert.equal(bilalSummary.totalExpenseSharePaisa, 30_000);
    assert.equal(bilalSummary.currentBalancePaisa, 60_000);

    // Member C (joined 2026-01-20) has 0 share of the 2026-01-15 expense
    const champaSummary = dash.financialSummary.memberSummaries.find((m) => (m.memberId ?? m.id) === memberC.id);
    assert.equal(champaSummary.totalExpenseSharePaisa, 0);
    assert.equal(champaSummary.currentBalancePaisa, 0);

    // Individual Member Dashboard for Member A exposes activeCombinedGroup
    const memberADashRes = await request(app)
      .get(`/api/v1/dashboards/members/${memberA.id}`)
      .query({ yearMonth: '2026-01' })
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
    assert.equal(memberADashRes.body.data.activeCombinedGroup.id, combinedGroup.id);
    assert.equal(memberADashRes.body.data.activeCombinedGroup.currentBalancePaisa, 180_000);

    // Combined Group Dashboard has BOTH transactions with zero duplicates & preserved identities
    const groupDashRes = await request(app)
      .get(`/api/v1/dashboards/combined-groups/${combinedGroup.id}`)
      .query({ yearMonth: '2026-01' })
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    const groupDash = groupDashRes.body.data;
    assert.equal(groupDash.combinedGroup.currentBalancePaisa, 180_000);
    assert.equal(groupDash.transactions.length, 2);
    const groupExpense = groupDash.transactions.find((t) => docId(t) === expenseTxId);
    assert.ok(groupExpense);
    assert.equal(groupExpense.createdByName, 'Ayesha Rahman');
    assert.equal(groupExpense.paidByName, 'Bilal Hasan');
    assert.equal(groupExpense.groupImpact.payerCreditPaisa, 90_000);
    assert.equal(groupExpense.groupImpact.combinedSharePaisa, 60_000);
    assert.equal(groupExpense.groupImpact.signedImpactPaisa, 30_000);

    // Unified Transaction History filter by combinedGroupId + Flutter pagination meta contract
    const txListRes = await request(app)
      .get('/api/v1/transactions')
      .query({ combinedGroupId: combinedGroup.id, page: 1, limit: 20 })
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    assert.equal(txListRes.body.data.length, 2);
    assert.equal(txListRes.body.meta.pagination.total, 2);
    assert.equal(txListRes.body.meta.pagination.page, 1);

    // =========================================================================
    // PEER APPROVAL WORKFLOW E2E (Edit + Viewer Eligibility + Delete Soft Reversal)
    // =========================================================================
    const editReqRes = await request(app)
      .post('/api/v1/approvals/edit')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', 'idem-edit-req-1')
      .send({
        transactionId: expenseTxId,
        reason: 'Receipt total was ৳1,200.00 not ৳900.00',
        proposedChanges: {
          amountPaisa: 120_000,
          title: 'Weekly Bazaar & Groceries (Adjusted)'
        }
      })
      .expect(201);
    const editRequest = editReqRes.body.data;
    const editRequestId = docId(editRequest);
    assert.equal(editRequest.status, REQUEST_STATUSES.PENDING);

    // Verify GET /api/v1/transactions/:id includes viewerEligibility (Phase 15 fix!)
    const txDetailForA = await request(app)
      .get(`/api/v1/transactions/${expenseTxId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    assert.equal(txDetailForA.body.data.approvalRequests[0].viewerEligibility.eligible, false);

    const txDetailForAdmin = await request(app)
      .get(`/api/v1/transactions/${expenseTxId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(txDetailForAdmin.body.data.approvalRequests[0].viewerEligibility.eligible, true);

    // Member A (requester & creator) CANNOT approve own request (403)
    await request(app)
      .post(`/api/v1/approvals/${editRequestId}/approve`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ decisionNote: 'Self-approve attempt' })
      .expect(403);

    // Admin (eligible peer) approves the edit -> shares recalculate preserving original 3-member snapshot!
    const approveEditRes = await request(app)
      .post(`/api/v1/approvals/${editRequestId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decisionNote: 'Verified paper receipt' })
      .expect(200);

    const updatedTx = approveEditRes.body.data.transaction;
    assert.equal(updatedTx.amountPaisa, 120_000);
    assert.equal(updatedTx.shares.length, 3); // Preserves original 3 eligible members (excludes Member C)
    for (const share of updatedTx.shares) {
      assert.equal(share.sharePaisa, 40_000);
    }

    // Real-time approval:approved + transaction:updated + expense:corrected events received
    await socketA.waitForEvent(SOCKET_EVENTS.APPROVAL_APPROVED);
    await socketB.waitForEvent(SOCKET_EVENTS.EXPENSE_CORRECTED);

    // Now Member B creates a temporary erroneous expense & submits Delete request -> Admin approves soft-reversal
    const wrongExpRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        title: 'Accidental Double Entry',
        amountPaisa: 40_000,
        effectiveDate: '2026-01-22', // Now Member C is eligible too (4 shares of 10000)
        paidByMemberId: memberB.id
      })
      .expect(201);
    const wrongExpId = docId(wrongExpRes.body.data);
    assert.equal(wrongExpRes.body.data.shares.length, 4);

    const delReqRes = await request(app)
      .post('/api/v1/approvals/delete')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        transactionId: wrongExpId,
        reason: 'Duplicate receipt entry'
      })
      .expect(201);
    const delReqId = docId(delReqRes.body.data);

    // Member B (original creator) cannot approve deletion of own transaction
    await request(app)
      .post(`/api/v1/approvals/${delReqId}/approve`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ decisionNote: 'Creator attempt' })
      .expect(403);

    // Admin approves deletion -> soft-reversed (status: REVERSED), balances restored
    const approveDelRes = await request(app)
      .post(`/api/v1/approvals/${delReqId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decisionNote: 'Confirmed duplicate' })
      .expect(200);
    assert.equal(approveDelRes.body.data.transaction.status, TRANSACTION_STATUSES.REVERSED);

    // =========================================================================
    // SCENARIO G & H: Uncombine Preview + Uncombine 50/50 Split
    // Current state before uncombine:
    //   Ayesha: Deposit 150,000 + Payer Credit 0       - Expense Share 40,000 = +110,000
    //   Bilal:  Deposit 0       + Payer Credit 120,000 - Expense Share 40,000 = +80,000
    //   Combined Balance = +190,000 paisa -> 50/50 split => +95,000 each!
    // =========================================================================
    const previewRes = await request(app)
      .get(`/api/v1/combined-groups/${combinedGroup.id}/uncombine-preview`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const preview = previewRes.body.data;
    assert.equal(preview.combinedBalancePaisa, 190_000);
    assert.equal(preview.afterBalances.length, 2);
    assert.equal(preview.afterBalances[0].balancePaisa, 95_000);
    assert.equal(preview.afterBalances[1].balancePaisa, 95_000);
    assert.equal(preview.transferAmountPaisa, 15_000);

    const uncombineRes = await request(app)
      .post(`/api/v1/combined-groups/${combinedGroup.id}/uncombine`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'idem-uncombine-ab-1')
      .expect(200);

    assert.equal(uncombineRes.body.data.combinedGroup.status, COMBINED_GROUP_STATUSES.UNCOMBINED);
    assert.equal(uncombineRes.body.data.settlementTransaction.type, TRANSACTION_TYPES.BALANCE_TRANSFER);
    assert.equal(uncombineRes.body.data.settlementTransaction.amountPaisa, 15_000);

    for (const sock of [socketAdmin, socketA, socketB]) {
      const evt = await sock.waitForEvent(SOCKET_EVENTS.COMBINED_GROUP_UNCOMBINED);
      assert.equal(evt.payload.data.combinedGroup.id, combinedGroup.id);
    }

    // =========================================================================
    // SCENARIO I: Post-Uncombine Balances, Preserved Historical Records, Refresh Rotation,
    // Admin Password Reset, Deactivation Eviction, and Logout Revocation
    // =========================================================================
    const postDashRes = await request(app)
      .get('/api/v1/dashboards/household')
      .query({ yearMonth: '2026-01' })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const postDash = postDashRes.body.data;
    assert.equal(postDash.reconciliation.isBalanced, true);
    assert.equal(postDash.combinedGroups.length, 0);
    assert.equal(postDash.displayBalances.length, 4); // All 4 individual members shown separately
    const postA = postDash.financialSummary.memberSummaries.find((m) => (m.memberId ?? m.id) === memberA.id);
    const postB = postDash.financialSummary.memberSummaries.find((m) => (m.memberId ?? m.id) === memberB.id);
    assert.equal(postA.currentBalancePaisa, 95_000);
    assert.equal(postB.currentBalancePaisa, 95_000);
    assert.equal(postA.activeCombinedGroupId ?? null, null);
    assert.equal(postB.activeCombinedGroupId ?? null, null);

    // Historical group and its transactions remain queryable after uncombine
    const allGroupsRes = await request(app)
      .get('/api/v1/combined-groups')
      .query({ status: 'ALL' })
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    assert.equal(allGroupsRes.body.data.length, 1);
    assert.equal(allGroupsRes.body.data[0].status, 'UNCOMBINED');

    const histTxRes = await request(app)
      .get('/api/v1/transactions')
      .query({ combinedGroupId: combinedGroup.id })
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    // Original expense + deposit + reversed expense + BALANCE_TRANSFER settlement
    assert.ok(histTxRes.body.data.length >= 3);
    assert.ok(histTxRes.body.data.some((t) => docId(t) === expenseTxId && t.createdByName === 'Ayesha Rahman'));
    assert.ok(histTxRes.body.data.some((t) => docId(t) === depositTxId && t.targetMemberName === 'Ayesha Rahman'));

    // Notifications & Audit logs contracts
    const notifRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    assert.ok(notifRes.body.data.items.length > 0);
    assert.equal(typeof notifRes.body.data.unreadCount, 'number');

    const auditRes = await request(app)
      .get('/api/v1/household/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const actions = auditRes.body.data.map((a) => a.action);
    assert.ok(actions.includes(AUDIT_ACTIONS.MEMBER_CREATED));
    assert.ok(actions.includes(AUDIT_ACTIONS.MEMBERS_COMBINED));
    assert.ok(actions.includes(AUDIT_ACTIONS.MEMBERS_UNCOMBINED));
    assert.ok(actions.includes(AUDIT_ACTIONS.REQUEST_APPROVED));

    // JWT Refresh Token Rotation + Replay Detection
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: adminRefresh, deviceInfo: 'flutter-mobile' })
      .expect(200);
    const oldRefresh = adminRefresh;
    adminToken = refreshRes.body.data.accessToken;
    adminRefresh = refreshRes.body.data.refreshToken;
    assert.notEqual(adminRefresh, oldRefresh);

    // Admin triggers password reset for Member B -> immediately revokes Member B's socket & forces mandatory change
    const socketBClosePromise = socketB.waitForClose();
    await request(app)
      .post(`/api/v1/members/${memberB.id}/reset-password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ temporaryPassword: 'ResetTemp#B2' })
      .expect(200);
    await socketBClosePromise;

    // Member B's previous access token is rejected
    await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(401);

    // Member B logs in with reset password -> forced to mandatory password change
    const postResetLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bilal@houseledger.app', password: 'ResetTemp#B2', deviceInfo: 'flutter-mobile' })
      .expect(200);
    assert.equal(postResetLogin.body.data.mustChangePassword, true);
    assert.ok(postResetLogin.body.data.passwordChangeToken);

    // Admin deactivates Member A -> socket evicted immediately and next login returns 403 ACCOUNT_DEACTIVATED
    const socketAClosePromise = socketA.waitForClose();
    await request(app)
      .patch(`/api/v1/members/${memberA.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, effectiveDate: '2026-01-25' })
      .expect(200);
    await socketAClosePromise;

    const deactivatedLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ayesha@houseledger.app', password: 'SecureAyesha#2026' })
      .expect(403);
    assert.equal(deactivatedLoginRes.body.error.code, 'ACCOUNT_DEACTIVATED');

    // Admin Logout revokes refresh token
    await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ refreshToken: adminRefresh })
      .expect(200);

    await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: adminRefresh, deviceInfo: 'flutter-mobile' })
      .expect(401);
  });

  it('Verifies negative & odd-paisa Combined Balance deterministic 50/50 split and zero-paisa reconciliation', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@houseledger.app', password: 'AdminPass#2026' })
      .expect(200);
    const adminToken = loginRes.body.data.accessToken;

    const m1 = (
      await request(app)
        .post('/api/v1/members')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'Nadia Islam',
          email: 'nadia@houseledger.app',
          temporaryPassword: 'TempPass#N1',
          role: 'MEMBER',
          joiningDate: '2026-01-01'
        })
        .expect(201)
    ).body.data;

    const m2 = (
      await request(app)
        .post('/api/v1/members')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'Omar Farooq',
          email: 'omar@houseledger.app',
          temporaryPassword: 'TempPass#O1',
          role: 'MEMBER',
          joiningDate: '2026-01-01'
        })
        .expect(201)
    ).body.data;

    const grp = (
      await request(app)
        .post('/api/v1/combined-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ memberIds: [m1.id, m2.id], name: 'Nadia & Omar' })
        .expect(201)
    ).body.data;

    // Expense of ৳100.01 (10001 paisa) split across 3 members -> deterministic 3334 / 3334 / 3333
    // With 0 deposits, Nadia & Omar have negative odd-paisa combined balance (-6667 or -6668)
    await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Odd-Paisa Utility Bill',
        amountPaisa: 10_001,
        effectiveDate: '2026-01-10',
        paidByMemberId: String(memAdmin._id)
      })
      .expect(201);

    const preview = (
      await request(app)
        .get(`/api/v1/combined-groups/${grp.id}/uncombine-preview`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
    ).body.data;

    assert.ok(preview.combinedBalancePaisa < 0);
    const sumAfter = preview.afterBalances.reduce((acc, b) => acc + b.balancePaisa, 0);
    assert.equal(sumAfter, preview.combinedBalancePaisa);
    assert.ok(Math.abs(preview.afterBalances[0].balancePaisa - preview.afterBalances[1].balancePaisa) <= 1);

    await request(app)
      .post(`/api/v1/combined-groups/${grp.id}/uncombine`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const dash = (
      await request(app)
        .get('/api/v1/dashboards/household')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
    ).body.data;

    assert.equal(dash.reconciliation.isBalanced, true);
    // 0 deposits + 10,001 payer credit (Admin) - 10,001 expense shares = 0 household balance
    assert.equal(dash.financialSummary.totalHouseholdBalancePaisa, 0);
  });
});
