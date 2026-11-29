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
import { signAccessToken, signPasswordChangeToken } from '../src/services/token.service.js';
import { SOCKET_EVENTS, buildSocketPayload } from '../src/socket/socketEvents.js';
import {
  clearSocketEventDeduplicationCache,
  disconnectUserSockets,
  emitHouseholdEvent,
  emitMemberEvent,
  getConnectedHouseholdClientsCount,
  getHouseholdRoom,
  getMemberRoom,
  getUserRoom,
  initSocketServer,
  setSocketInstance
} from '../src/socket/socketManager.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5069',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_test?replicaSet=rs0',
  JWT_SECRET: 'phase13-9-access-secret-minimum-32-characters-0001',
  JWT_REFRESH_SECRET: 'phase13-9-refresh-secret-minimum-32-characters-0002',
  JWT_RESTRICTED_SECRET: 'phase13-9-restricted-secret-minimum-32-characters-0003',
  BCRYPT_SALT_ROUNDS: '10',
  RATE_LIMIT_MAX_REQUESTS: '500',
  AUTH_RATE_LIMIT_MAX_REQUESTS: '200',
  MUTATION_RATE_LIMIT_MAX_REQUESTS: '200'
});

/**
 * Lightweight real Engine.IO v4 / Socket.IO v4 WebSocket test client (zero external dependencies).
 * Connects over TCP WebSocket directly to the live Socket.IO server.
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

      const timer = setTimeout(() => {
        reject(new Error('Socket.IO connect timeout'));
      }, 4000);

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

        // Engine.IO OPEN -> send Socket.IO CONNECT packet with auth payload
        if (msg.startsWith('0')) {
          const authJson =
            this.authPayload && Object.keys(this.authPayload).length > 0
              ? JSON.stringify(this.authPayload)
              : '';
          this.ws.send(`40${authJson}`);
          return;
        }

        // Engine.IO PING -> PONG
        if (msg === '2') {
          this.ws.send('3');
          return;
        }

        // Socket.IO CONNECT_ACK
        if (msg.startsWith('40')) {
          this.connected = true;
          clearTimeout(timer);
          resolve(this);
          return;
        }

        // Socket.IO CONNECT_ERROR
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

        // Socket.IO ACK: 43<ackId>[...args]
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

        // Socket.IO EVENT: 42["eventName", payload]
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

  waitForEvent(eventName, { timeoutMs = 3000, match = null } = {}) {
    const predicate = (e) => e.eventName === eventName && (!match || match(e.payload));
    const existing = this.events.find(predicate);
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
    lean() {
      if (!result) return Promise.resolve(null);
      if (Array.isArray(result)) return Promise.resolve(result.map((i) => ({ ...i })));
      return Promise.resolve({ ...result });
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    }
  };
}

describe('Phase 13.9 — Socket.IO Real-Time Communication & Multi-Member Sync Integration Tests', () => {
  const originals = {};
  let app;
  let httpServer;
  let io;
  let port;
  let openClients;

  let usersById;
  let membershipsById;
  let householdsById;
  let transactionsById;

  let householdAId;
  let householdBId;
  let adminUserId;
  let adminMemberId;
  let rahimUserId;
  let rahimMemberId;
  let karimUserId;
  let karimMemberId;
  let pendingPwdUserId;
  let pendingPwdMemberId;
  let inactiveUserId;
  let inactiveMemberId;
  let otherHouseUserId;
  let otherHouseMemberId;

  function tokenFor(userId, householdId, membershipId, role, tv = 0) {
    return signAccessToken({ userId, householdId, membershipId, role, tokenVersion: tv }, testConfig.jwt);
  }

  async function connectClient(authPayload, headers) {
    const client = new SocketIoTestClient(port, authPayload, headers);
    openClients.push(client);
    await client.connect();
    return client;
  }

  beforeEach(async () => {
    clearSocketEventDeduplicationCache();
    openClients = [];
    usersById = new Map();
    membershipsById = new Map();
    householdsById = new Map();
    transactionsById = new Map();

    householdAId = new mongoose.Types.ObjectId();
    householdBId = new mongoose.Types.ObjectId();
    adminUserId = new mongoose.Types.ObjectId();
    adminMemberId = new mongoose.Types.ObjectId();
    rahimUserId = new mongoose.Types.ObjectId();
    rahimMemberId = new mongoose.Types.ObjectId();
    karimUserId = new mongoose.Types.ObjectId();
    karimMemberId = new mongoose.Types.ObjectId();
    pendingPwdUserId = new mongoose.Types.ObjectId();
    pendingPwdMemberId = new mongoose.Types.ObjectId();
    inactiveUserId = new mongoose.Types.ObjectId();
    inactiveMemberId = new mongoose.Types.ObjectId();
    otherHouseUserId = new mongoose.Types.ObjectId();
    otherHouseMemberId = new mongoose.Types.ObjectId();

    const hash = await bcrypt.hash('Pass1234', 10);

    householdsById.set(String(householdAId), {
      _id: householdAId,
      name: 'Banani Home',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'TOPSECRET99',
      createdByUserId: adminUserId
    });
    householdsById.set(String(householdBId), {
      _id: householdBId,
      name: 'Dhanmondi Flat',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'OTHER999',
      createdByUserId: otherHouseUserId
    });

    const addUser = (id, name, email, role, hid, extra = {}) => {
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
        activeHouseholdId: hid,
        ...extra
      });
    };

    addUser(adminUserId, 'Arif Admin', 'arif@banani.org', ROLES.ADMIN, householdAId);
    addUser(rahimUserId, 'Rahim Member', 'rahim@banani.org', ROLES.MEMBER, householdAId);
    addUser(karimUserId, 'Karim Member', 'karim@banani.org', ROLES.MEMBER, householdAId);
    addUser(pendingPwdUserId, 'Newbie MustChange', 'newbie@banani.org', ROLES.MEMBER, householdAId, {
      mustChangePassword: true
    });
    addUser(inactiveUserId, 'Disabled User', 'disabled@banani.org', ROLES.MEMBER, householdAId, {
      status: USER_STATUSES.INACTIVE,
      isGlobalActive: false
    });
    addUser(otherHouseUserId, 'Other Admin', 'other@dhanmondi.org', ROLES.ADMIN, householdBId);

    const addMember = (id, hid, uid, name, role, isActive = true) => {
      membershipsById.set(String(id), {
        _id: id,
        householdId: hid,
        userId: uid,
        displayName: name,
        role,
        joiningDate: '2026-01-01',
        deactivatedDate: isActive ? '' : '2026-03-01',
        isActive,
        totalDepositsPaisa: 0,
        totalExpenseSharePaisa: 0,
        currentBalancePaisa: 0
      });
    };

    addMember(adminMemberId, householdAId, adminUserId, 'Arif Admin', ROLES.ADMIN, true);
    addMember(rahimMemberId, householdAId, rahimUserId, 'Rahim Member', ROLES.MEMBER, true);
    addMember(karimMemberId, householdAId, karimUserId, 'Karim Member', ROLES.MEMBER, true);
    addMember(pendingPwdMemberId, householdAId, pendingPwdUserId, 'Newbie MustChange', ROLES.MEMBER, true);
    addMember(inactiveMemberId, householdAId, inactiveUserId, 'Disabled User', ROLES.MEMBER, false);
    addMember(otherHouseMemberId, householdBId, otherHouseUserId, 'Other Admin', ROLES.ADMIN, true);

    // Save originals
    originals.startSession = mongoose.startSession;
    originals.userFindById = User.findById;
    originals.householdFindById = Household.findById;
    originals.membershipFindOne = Membership.findOne;
    originals.membershipFind = Membership.find;
    originals.membershipBulkWrite = Membership.bulkWrite;
    originals.txFindOne = Transaction.findOne;
    originals.txFind = Transaction.find;
    originals.txCreate = Transaction.create;
    originals.notifCreate = Notification.create;
    originals.auditCreate = AuditLog.create;

    mongoose.startSession = async () => ({
      async withTransaction(work) {
        return work();
      },
      async endSession() {}
    });

    User.findById = (id) => makeQuery(usersById.get(String(id)) || null);
    Household.findById = (id) => makeQuery(householdsById.get(String(id)) || null);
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
      const list = [...membershipsById.values()].filter(
        (m) => !filter.householdId || String(m.householdId) === String(filter.householdId)
      );
      return makeQuery(list);
    };
    Membership.bulkWrite = async (ops) => {
      for (const op of ops) {
        const m = membershipsById.get(String(op.updateOne.filter._id));
        if (m) Object.assign(m, op.updateOne.update.$set);
      }
      return { modifiedCount: ops.length };
    };
    Transaction.findOne = (filter) => {
      for (const tx of transactionsById.values()) {
        if (filter.householdId && String(tx.householdId) !== String(filter.householdId)) continue;
        if (filter.idempotencyKey && tx.idempotencyKey !== filter.idempotencyKey) continue;
        return makeQuery(tx);
      }
      return makeQuery(null);
    };
    Transaction.find = (filter) => {
      const list = [...transactionsById.values()].filter(
        (tx) =>
          (!filter.householdId || String(tx.householdId) === String(filter.householdId)) &&
          (!filter.status || tx.status === filter.status)
      );
      return makeQuery(list);
    };
    Transaction.create = async (docs) => {
      const items = Array.isArray(docs) ? docs : [docs];
      return items.map((item) => {
        const record = { _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...item };
        transactionsById.set(String(record._id), record);
        return { ...record, toObject: () => ({ ...record }) };
      });
    };
    Notification.create = async (docs) => {
      const items = Array.isArray(docs) ? docs : [docs];
      return items.map((item, idx) => {
        const record = { _id: new mongoose.Types.ObjectId(), eventId: `notif_${Date.now()}_${idx}`, ...item };
        return { ...record, toObject: () => ({ ...record }) };
      });
    };
    AuditLog.create = async (docs) => docs;

    app = createApp(testConfig);
    httpServer = http.createServer(app);
    io = initSocketServer(httpServer, testConfig);

    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        port = httpServer.address().port;
        resolve();
      });
    });
  });

  afterEach(async () => {
    for (const c of openClients) {
      c.close();
    }
    await new Promise((resolve) => io.close(() => resolve()));
    await new Promise((resolve) => httpServer.close(() => resolve()));
    setSocketInstance(null);

    mongoose.startSession = originals.startSession;
    User.findById = originals.userFindById;
    Household.findById = originals.householdFindById;
    Membership.findOne = originals.membershipFindOne;
    Membership.find = originals.membershipFind;
    Membership.bulkWrite = originals.membershipBulkWrite;
    Transaction.findOne = originals.txFindOne;
    Transaction.find = originals.txFind;
    Transaction.create = originals.txCreate;
    Notification.create = originals.notifCreate;
    AuditLog.create = originals.auditCreate;
  });

  it('1. Authenticates JWT handshakes strictly and rejects missing, restricted, inactive, and invalid tokens', async () => {
    // 1) No token -> AUTHENTICATION_REQUIRED
    await assert.rejects(
      () => new SocketIoTestClient(port, {}).connect(),
      (err) => err.message === 'AUTHENTICATION_REQUIRED'
    );

    // 2) Restricted password-change token -> AUTHENTICATION_FAILED
    const restrictedToken = signPasswordChangeToken(
      { userId: pendingPwdUserId, tokenVersion: 0 },
      testConfig.jwt
    );
    await assert.rejects(
      () => new SocketIoTestClient(port, { token: restrictedToken }).connect(),
      (err) => err.message === 'AUTHENTICATION_FAILED'
    );

    // 3) User with mustChangePassword=true even with normal token -> PASSWORD_CHANGE_REQUIRED
    const pendingToken = tokenFor(pendingPwdUserId, householdAId, pendingPwdMemberId, ROLES.MEMBER);
    await assert.rejects(
      () => new SocketIoTestClient(port, { token: pendingToken }).connect(),
      (err) => err.message === 'PASSWORD_CHANGE_REQUIRED'
    );

    // 4) Deactivated user -> SESSION_INVALID
    const inactiveToken = tokenFor(inactiveUserId, householdAId, inactiveMemberId, ROLES.MEMBER);
    await assert.rejects(
      () => new SocketIoTestClient(port, { token: inactiveToken }).connect(),
      (err) => err.message === 'SESSION_INVALID'
    );

    // 5) Valid JWT connects cleanly via Authorization header & receives authoritative session:sync
    const adminToken = tokenFor(adminUserId, householdAId, adminMemberId, ROLES.ADMIN);
    const adminClient = await connectClient({}, { Authorization: `Bearer ${adminToken}` });
    const syncEvent = await adminClient.waitForEvent(SOCKET_EVENTS.SESSION_SYNC);

    assert.equal(syncEvent.payload.householdId, String(householdAId));
    assert.equal(syncEvent.payload.data.memberId, String(adminMemberId));
    assert.equal(syncEvent.payload.data.refreshRequired, true);
    assert.equal(syncEvent.payload.data.reason, 'CONNECTED');
    assert.equal(getHouseholdRoom(householdAId), `household:${householdAId}`);
    assert.equal(getMemberRoom(adminMemberId), `member:${adminMemberId}`);
    assert.equal(getUserRoom(adminUserId), `user:${adminUserId}`);
  });

  it('2. Synchronizes multiple connected household members in real time while isolating other households and blocking client room spoofing', async () => {
    const adminToken = tokenFor(adminUserId, householdAId, adminMemberId, ROLES.ADMIN);
    const rahimToken = tokenFor(rahimUserId, householdAId, rahimMemberId, ROLES.MEMBER);
    const karimToken = tokenFor(karimUserId, householdAId, karimMemberId, ROLES.MEMBER);
    const otherToken = tokenFor(otherHouseUserId, householdBId, otherHouseMemberId, ROLES.ADMIN);

    const [adminClient, rahimClient, karimClient, otherClient] = await Promise.all([
      connectClient({ token: adminToken }),
      connectClient({ token: rahimToken }),
      connectClient({ token: karimToken }),
      connectClient({ token: otherToken })
    ]);

    assert.equal(await getConnectedHouseholdClientsCount(householdAId), 3);
    assert.equal(await getConnectedHouseholdClientsCount(householdBId), 1);

    // Never trust client-supplied household room IDs: Rahim attempting to join Household B MUST fail
    const spoofAck = await rahimClient.emitWithAck('household:join', String(householdBId));
    assert.equal(spoofAck.ok, false);
    assert.equal(spoofAck.error, 'CROSS_HOUSEHOLD_ACCESS_DENIED');

    // Malformed payload rejected cleanly
    const badAck = await rahimClient.emitWithAck('household:join', { householdId: '' });
    assert.equal(badAck.ok, false);
    assert.equal(badAck.error, 'INVALID_PAYLOAD');

    // Legitimate join verification for own household succeeds
    const validAck = await rahimClient.emitWithAck('household:join', { householdId: String(householdAId) });
    assert.equal(validAck.ok, true);
    assert.equal(validAck.householdId, String(householdAId));
    assert.equal(validAck.refreshRequired, true);

    // Broadcast all core real-time events to Household A
    const requiredEvents = [
      SOCKET_EVENTS.EXPENSE_CREATED,
      SOCKET_EVENTS.EXPENSE_UPDATED,
      SOCKET_EVENTS.EXPENSE_CORRECTED,
      SOCKET_EVENTS.DEPOSIT_CREATED,
      SOCKET_EVENTS.TRANSACTION_UPDATED,
      SOCKET_EVENTS.APPROVAL_CREATED,
      SOCKET_EVENTS.APPROVAL_APPROVED,
      SOCKET_EVENTS.APPROVAL_REJECTED,
      SOCKET_EVENTS.MEMBER_UPDATED,
      SOCKET_EVENTS.NOTIFICATION_CREATED,
      SOCKET_EVENTS.DASHBOARD_REFRESH
    ];

    for (const eventName of requiredEvents) {
      emitHouseholdEvent(householdAId, eventName, { sample: eventName }, { actorUserId: adminUserId });
    }

    // All 3 Household A clients receive every single required event
    for (const client of [adminClient, rahimClient, karimClient]) {
      for (const eventName of requiredEvents) {
        const received = await client.waitForEvent(eventName);
        assert.equal(received.payload.householdId, String(householdAId));
        assert.equal(received.payload.data.sample, eventName);
      }
    }

    // Member-specific room delivers ONLY to Karim
    emitMemberEvent(karimMemberId, householdAId, SOCKET_EVENTS.NOTIFICATION_CREATED, {
      targeted: true,
      note: 'Direct member alert'
    });
    const karimDirect = await karimClient.waitForEvent(SOCKET_EVENTS.NOTIFICATION_CREATED, {
      match: (p) => p.data.targeted === true
    });
    assert.equal(karimDirect.payload.data.note, 'Direct member alert');

    // Give brief settle window, then verify Household B received ZERO Household A events
    await new Promise((r) => setTimeout(r, 80));
    const leakedToOther = otherClient.events.filter((e) => e.eventName !== SOCKET_EVENTS.SESSION_SYNC);
    assert.equal(leakedToOther.length, 0);
    const leakedMemberDirect = rahimClient.events.filter((e) => e.payload?.data?.targeted === true);
    assert.equal(leakedMemberDirect.length, 0);
  });

  it('3. Validates event payloads, strips sensitive secrets, and prevents duplicate event delivery', async () => {
    const rahimToken = tokenFor(rahimUserId, householdAId, rahimMemberId, ROLES.MEMBER);
    const rahimClient = await connectClient({ token: rahimToken });

    // Unknown/unregistered event name throws Zod validation error
    assert.throws(() =>
      buildSocketPayload({
        householdId: householdAId,
        type: 'unauthorized:arbitrary_event',
        data: { foo: 'bar' }
      })
    );

    // Sensitive fields stripped automatically before broadcast
    const first = emitHouseholdEvent(
      householdAId,
      SOCKET_EVENTS.MEMBER_UPDATED,
      {
        member: {
          displayName: 'Rahim Member',
          passwordHash: '$2a$10$secret',
          temporaryPassword: 'TempPassword123',
          inviteCode: 'TOPSECRET99',
          tokenVersion: 4
        }
      },
      { actorUserId: adminUserId, eventId: 'dedup-member-event-001' }
    );
    assert.equal(first.deduplicated, undefined);

    // Duplicate emission with identical eventId suppressed cleanly
    const second = emitHouseholdEvent(
      householdAId,
      SOCKET_EVENTS.MEMBER_UPDATED,
      { member: { displayName: 'Rahim Member' } },
      { actorUserId: adminUserId, eventId: 'dedup-member-event-001' }
    );
    assert.equal(second.deduplicated, true);

    const received = await rahimClient.waitForEvent(SOCKET_EVENTS.MEMBER_UPDATED);
    assert.equal(received.payload.data.member.displayName, 'Rahim Member');
    assert.equal(received.payload.data.member.passwordHash, undefined);
    assert.equal(received.payload.data.member.temporaryPassword, undefined);
    assert.equal(received.payload.data.member.inviteCode, undefined);
    assert.equal(received.payload.data.member.tokenVersion, undefined);

    await new Promise((r) => setTimeout(r, 80));
    const memberEvents = rahimClient.events.filter((e) => e.eventName === SOCKET_EVENTS.MEMBER_UPDATED);
    assert.equal(memberEvents.length, 1);
  });

  it('4. Handles reconnection resync, offline REST refresh signaling, and immediate socket eviction upon member deactivation', async () => {
    const rahimToken = tokenFor(rahimUserId, householdAId, rahimMemberId, ROLES.MEMBER);

    // Connect -> disconnect (simulating offline state) -> reconnect with lastSeenAt
    const firstConn = await connectClient({ token: rahimToken });
    firstConn.close();
    await firstConn.waitForClose();

    const reconnected = await connectClient({
      token: rahimToken,
      lastSeenAt: new Date(Date.now() - 30_000).toISOString()
    });
    const resyncBanner = await reconnected.waitForEvent(SOCKET_EVENTS.SESSION_SYNC);
    assert.equal(resyncBanner.payload.data.reason, 'RECONNECTED');
    assert.equal(resyncBanner.payload.data.refreshRequired, true);

    // Active resync confirms live status & REST refresh requirement
    const resyncAck = await reconnected.emitWithAck('session:resync', {
      lastSeenAt: new Date().toISOString()
    });
    assert.equal(resyncAck.ok, true);
    assert.equal(resyncAck.refreshRequired, true);
    assert.equal(resyncAck.householdId, String(householdAId));

    // Admin deactivates Rahim -> live sockets immediately receive session:revoked and disconnect
    const rahimUser = usersById.get(String(rahimUserId));
    rahimUser.status = USER_STATUSES.INACTIVE;
    rahimUser.isGlobalActive = false;

    const evictedCount = await disconnectUserSockets(rahimUserId, householdAId, 'ACCOUNT_DEACTIVATED');
    assert.equal(evictedCount, 1);

    const revokedEvent = await reconnected.waitForEvent(SOCKET_EVENTS.SESSION_REVOKED);
    assert.equal(revokedEvent.payload.data.reason, 'ACCOUNT_DEACTIVATED');
    await reconnected.waitForClose();

    // Attempting to reconnect after deactivation is strictly rejected
    await assert.rejects(
      () => new SocketIoTestClient(port, { token: rahimToken }).connect(),
      (err) => err.message === 'SESSION_INVALID'
    );
  });

  it('5. Emits real-time events strictly AFTER REST API database commit (and emits nothing on failed requests)', async () => {
    const adminToken = tokenFor(adminUserId, householdAId, adminMemberId, ROLES.ADMIN);
    const rahimToken = tokenFor(rahimUserId, householdAId, rahimMemberId, ROLES.MEMBER);
    const karimToken = tokenFor(karimUserId, householdAId, karimMemberId, ROLES.MEMBER);

    const [adminClient, rahimClient, karimClient] = await Promise.all([
      connectClient({ token: adminToken }),
      connectClient({ token: rahimToken }),
      connectClient({ token: karimToken })
    ]);

    // 1) Failed REST request (validation error) emits ZERO events
    const badRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${rahimToken}`)
      .send({
        title: 'Invalid Expense',
        amountPaisa: -500,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(rahimMemberId)
      });
    assert.equal(badRes.status, 400);

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(
      karimClient.events.filter((e) => e.eventName === SOCKET_EVENTS.EXPENSE_CREATED).length,
      0
    );

    // 2) Successful REST expense commit broadcasts expense:created, dashboard:refresh, notification:created to all 3 members
    const okRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${rahimToken}`)
      .send({
        title: 'Live Sync Dinner',
        amountPaisa: 300000,
        effectiveDate: '2026-03-10',
        paidByMemberId: String(rahimMemberId)
      });
    assert.equal(okRes.status, 201);

    for (const client of [adminClient, rahimClient, karimClient]) {
      const expEvt = await client.waitForEvent(SOCKET_EVENTS.EXPENSE_CREATED);
      const dashEvt = await client.waitForEvent(SOCKET_EVENTS.DASHBOARD_REFRESH);
      const notifEvt = await client.waitForEvent(SOCKET_EVENTS.NOTIFICATION_CREATED);

      assert.equal(expEvt.payload.data.transaction.title, 'Live Sync Dinner');
      assert.equal(expEvt.payload.data.transaction.amountPaisa, 300000);
      assert.equal(dashEvt.payload.data.reason, 'EXPENSE_CREATED');
      assert.ok(notifEvt.payload.data.notification.title.includes('Live Sync Dinner'));
    }
  });
});
