/**
 * HouseLedger — Dashboard Loading & Notification `readByUserIds` Regression Suite
 *
 * Verifies the permanent fix for:
 *   "Unable to load dashboard — Invalid identifier format for field 'readByUserIds'"
 *
 * Critically runs with `mongoose.set('sanitizeFilter', true)` enabled (matching
 * production `backend/src/config/database.js`) and executes real Mongoose
 * `_castConditions()` on every mocked query so any untrusted operator or invalid
 * ObjectId casting triggers the exact production CastError immediately.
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
  NOTIFICATION_TYPES,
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
  buildUnreadNotificationFilter,
  isNotificationReadByUser,
  sanitizeReadByUserIds
} from '../src/services/notification.service.js';

const testConfig = loadEnvConfig({
  NODE_ENV: 'test',
  PORT: '5092',
  LOG_LEVEL: 'silent',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/houseledger_dashboard_readby_regression?replicaSet=rs0',
  JWT_SECRET: 'regression-dashboard-access-secret-minimum-32-chars-01',
  JWT_REFRESH_SECRET: 'regression-dashboard-refresh-secret-minimum-32-chars-02',
  JWT_RESTRICTED_SECRET: 'regression-dashboard-restricted-secret-minimum-32-chars-03',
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

    const val = doc[key];

    if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof RegExp)) {
      if (cond.$ne !== undefined) {
        if (Array.isArray(val)) {
          if (val.some((v) => v !== null && v !== undefined && String(v) === String(cond.$ne))) {
            return false;
          }
        } else if (val !== null && val !== undefined && String(val) === String(cond.$ne)) {
          return false;
        }
      }
      if (cond.$in !== undefined) {
        const allowed = new Set(cond.$in.map((x) => String(x)));
        if (Array.isArray(val)) {
          if (!val.some((v) => allowed.has(String(v)))) return false;
        } else if (!allowed.has(String(val))) {
          return false;
        }
      }
      if (cond.$gte !== undefined && String(val) < String(cond.$gte)) return false;
      if (cond.$lte !== undefined && String(val) > String(cond.$lte)) return false;
      continue;
    }

    if (cond instanceof RegExp) {
      if (!cond.test(String(val ?? ''))) return false;
      continue;
    }

    if (Array.isArray(val)) {
      if (!val.some((v) => String(v) === String(cond))) return false;
    } else if (String(val) !== String(cond)) {
      return false;
    }
  }
  return true;
}

function makeQuery(result, castFn = null) {
  let data = result;
  const query = {
    select() {
      return query;
    },
    sort(spec = {}) {
      if (Array.isArray(data)) {
        const entries = Object.entries(spec);
        data = [...data].sort((a, b) => {
          for (const [field, dir] of entries) {
            const av = a[field] instanceof Date ? a[field].getTime() : String(a[field] ?? '');
            const bv = b[field] instanceof Date ? b[field].getTime() : String(b[field] ?? '');
            if (av < bv) return dir < 0 ? 1 : -1;
            if (av > bv) return dir < 0 ? -1 : 1;
          }
          return 0;
        });
      }
      return query;
    },
    skip(n) {
      if (Array.isArray(data)) data = data.slice(n);
      return query;
    },
    limit(n) {
      if (Array.isArray(data)) data = data.slice(0, n);
      return query;
    },
    session() {
      return query;
    },
    lean() {
      return query;
    },
    then(resolve, reject) {
      try {
        if (castFn) castFn();
        return Promise.resolve(data).then(resolve, reject);
      } catch (err) {
        return Promise.reject(err).then(resolve, reject);
      }
    }
  };
  return query;
}

function wrapDoc(map, doc) {
  return Object.assign(doc, {
    toObject: () => ({ ...doc }),
    save: async () => {
      doc.updatedAt = new Date();
      map.set(String(doc._id), doc);
      return wrapDoc(map, doc);
    }
  });
}

describe('Dashboard & Notification readByUserIds Regression Suite (sanitizeFilter: true)', () => {
  let app;
  let previousSanitizeFilter;
  let originals;

  let householdId;
  let adminUserId;
  let adminMemberId;
  let memberUserId;
  let memberMemberId;

  let users;
  let households;
  let memberships;
  let combinedGroups;
  let transactions;
  let approvalRequests;
  let notifications;
  let auditLogs;

  function tokenFor(userId, membershipId, role) {
    return signAccessToken(
      {
        userId: String(userId),
        householdId: String(householdId),
        membershipId: String(membershipId),
        role,
        tokenVersion: 0
      },
      testConfig.jwt
    );
  }

  function assertMongooseCast(Model, method, filter) {
    // Runs REAL Mongoose sanitizeFilter + schema cast pipeline under active `sanitizeFilter: true`
    const realMethod = originals[`${Model.modelName}_${method}`];
    const query = realMethod.call(Model, filter);
    query._castConditions();
    query.cast(Model);
  }

  beforeEach(() => {
    previousSanitizeFilter = mongoose.get('sanitizeFilter');
    mongoose.set('sanitizeFilter', true);

    app = createApp(testConfig);

    householdId = new mongoose.Types.ObjectId();
    adminUserId = new mongoose.Types.ObjectId();
    adminMemberId = new mongoose.Types.ObjectId();
    memberUserId = new mongoose.Types.ObjectId();
    memberMemberId = new mongoose.Types.ObjectId();

    users = new Map();
    households = new Map();
    memberships = new Map();
    combinedGroups = new Map();
    transactions = new Map();
    approvalRequests = new Map();
    notifications = new Map();
    auditLogs = [];

    households.set(String(householdId), {
      _id: householdId,
      name: 'My Household',
      currencyCode: 'BDT',
      currencySymbol: '৳',
      inviteCode: 'HL-TEST99',
      address: '',
      notes: ''
    });

    users.set(String(adminUserId), {
      _id: adminUserId,
      fullName: 'Saiful Owner',
      email: 'admin@houseledger.test',
      phone: '',
      role: ROLES.ADMIN,
      status: USER_STATUSES.ACTIVE,
      mustChangePassword: false,
      avatarColorIndex: 0
    });

    users.set(String(memberUserId), {
      _id: memberUserId,
      fullName: 'Nadia Member',
      email: 'nadia@houseledger.test',
      phone: '',
      role: ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
      mustChangePassword: false,
      avatarColorIndex: 1
    });

    memberships.set(String(adminMemberId), {
      _id: adminMemberId,
      householdId,
      userId: adminUserId,
      displayName: 'Saiful Owner',
      role: ROLES.ADMIN,
      isActive: true,
      joiningDate: '2026-01-01',
      deactivatedDate: '',
      activeIntervals: [{ startDate: '2026-01-01', endDate: '' }],
      avatarColorIndex: 0,
      activeCombinedGroupId: null,
      totalDepositsPaisa: 0,
      totalExpensePayerCreditPaisa: 0,
      totalExpenseSharePaisa: 0,
      netSettlementTransferPaisa: 0,
      currentBalancePaisa: 0
    });

    memberships.set(String(memberMemberId), {
      _id: memberMemberId,
      householdId,
      userId: memberUserId,
      displayName: 'Nadia Member',
      role: ROLES.MEMBER,
      isActive: true,
      joiningDate: '2026-01-01',
      deactivatedDate: '',
      activeIntervals: [{ startDate: '2026-01-01', endDate: '' }],
      avatarColorIndex: 1,
      activeCombinedGroupId: null,
      totalDepositsPaisa: 0,
      totalExpensePayerCreditPaisa: 0,
      totalExpenseSharePaisa: 0,
      netSettlementTransferPaisa: 0,
      currentBalancePaisa: 0
    });

    originals = {
      startSession: mongoose.startSession,
      User_findById: User.findById,
      User_findOne: User.findOne,
      Household_findById: Household.findById,
      Membership_findOne: Membership.findOne,
      Membership_find: Membership.find,
      Membership_findById: Membership.findById,
      Membership_updateMany: Membership.updateMany,
      Membership_bulkWrite: Membership.bulkWrite,
      CombinedGroup_find: CombinedGroup.find,
      CombinedGroup_findOne: CombinedGroup.findOne,
      Transaction_find: Transaction.find,
      Transaction_findOne: Transaction.findOne,
      Transaction_countDocuments: Transaction.countDocuments,
      Transaction_create: Transaction.create,
      ApprovalRequest_countDocuments: ApprovalRequest.countDocuments,
      Notification_find: Notification.find,
      Notification_findOne: Notification.findOne,
      Notification_findOneAndUpdate: Notification.findOneAndUpdate,
      Notification_updateMany: Notification.updateMany,
      Notification_create: Notification.create,
      Notification_countDocuments: Notification.countDocuments,
      AuditLog_create: AuditLog.create
    };

    mongoose.startSession = async () => ({
      async withTransaction(fn) {
        return fn();
      },
      async endSession() {}
    });

    User.findById = (id) => makeQuery(users.get(String(id)) || null);
    User.findOne = (filter = {}) =>
      makeQuery(
        Array.from(users.values()).find((u) => matchesFilter(u, filter)) || null,
        () => assertMongooseCast(User, 'findOne', filter)
      );

    Household.findById = (id) => makeQuery(households.get(String(id)) || null);

    Membership.findById = (id) => makeQuery(memberships.get(String(id)) || null);
    Membership.findOne = (filter = {}) =>
      makeQuery(
        Array.from(memberships.values()).find((m) => matchesFilter(m, filter)) || null,
        () => assertMongooseCast(Membership, 'findOne', filter)
      );
    Membership.find = (filter = {}) =>
      makeQuery(
        Array.from(memberships.values()).filter((m) => matchesFilter(m, filter)),
        () => assertMongooseCast(Membership, 'find', filter)
      );
    Membership.updateMany = async (filter = {}, update = {}) => {
      assertMongooseCast(Membership, 'find', filter);
      let modifiedCount = 0;
      for (const m of memberships.values()) {
        if (matchesFilter(m, filter)) {
          Object.assign(m, update.$set || {});
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    };
    Membership.bulkWrite = async (ops = []) => {
      for (const op of ops) {
        const id = String(op.updateOne?.filter?._id);
        const m = memberships.get(id);
        if (m && op.updateOne?.update?.$set) {
          Object.assign(m, op.updateOne.update.$set);
        }
      }
      return { modifiedCount: ops.length };
    };

    CombinedGroup.find = (filter = {}) =>
      makeQuery(
        Array.from(combinedGroups.values()).filter((g) => matchesFilter(g, filter)),
        () => assertMongooseCast(CombinedGroup, 'find', filter)
      );
    CombinedGroup.findOne = (filter = {}) =>
      makeQuery(
        Array.from(combinedGroups.values()).find((g) => matchesFilter(g, filter)) || null,
        () => assertMongooseCast(CombinedGroup, 'findOne', filter)
      );

    Transaction.find = (filter = {}) =>
      makeQuery(
        Array.from(transactions.values()).filter((t) => matchesFilter(t, filter)),
        () => assertMongooseCast(Transaction, 'find', filter)
      );
    Transaction.findOne = (filter = {}) =>
      makeQuery(
        Array.from(transactions.values()).find((t) => matchesFilter(t, filter)) || null,
        () => assertMongooseCast(Transaction, 'findOne', filter)
      );
    Transaction.countDocuments = (filter = {}) =>
      makeQuery(
        Array.from(transactions.values()).filter((t) => matchesFilter(t, filter)).length,
        () => assertMongooseCast(Transaction, 'countDocuments', filter)
      );
    Transaction.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      return list.map((raw) => {
        const doc = {
          _id: raw._id || new mongoose.Types.ObjectId(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...raw
        };
        transactions.set(String(doc._id), doc);
        return wrapDoc(transactions, doc);
      });
    };

    ApprovalRequest.countDocuments = (filter = {}) =>
      makeQuery(
        Array.from(approvalRequests.values()).filter((a) => matchesFilter(a, filter)).length,
        () => assertMongooseCast(ApprovalRequest, 'countDocuments', filter)
      );

    Notification.find = (filter = {}) =>
      makeQuery(
        Array.from(notifications.values()).filter((n) => matchesFilter(n, filter)),
        () => assertMongooseCast(Notification, 'find', filter)
      );
    Notification.findOne = (filter = {}) =>
      makeQuery(
        Array.from(notifications.values()).find((n) => matchesFilter(n, filter)) || null,
        () => assertMongooseCast(Notification, 'findOne', filter)
      );
    Notification.countDocuments = (filter = {}) =>
      makeQuery(
        Array.from(notifications.values()).filter((n) => matchesFilter(n, filter)).length,
        () => assertMongooseCast(Notification, 'countDocuments', filter)
      );
    Notification.findOneAndUpdate = (filter = {}, update = {}) => {
      return makeQuery(null, () => {
        assertMongooseCast(Notification, 'findOne', filter);
      }).then(() => {
        const found = Array.from(notifications.values()).find((n) => matchesFilter(n, filter));
        if (!found) return null;

        if (update.$addToSet?.readByUserIds !== undefined) {
          if (found.readByUserIds !== undefined && !Array.isArray(found.readByUserIds)) {
            const mongoErr = new Error(
              "Cannot apply $addToSet to non-array field 'readByUserIds'"
            );
            mongoErr.code = 2;
            throw mongoErr;
          }
          const uid = update.$addToSet.readByUserIds;
          const existing = Array.isArray(found.readByUserIds) ? found.readByUserIds : [];
          if (!existing.some((x) => x !== null && x !== undefined && String(x) === String(uid))) {
            found.readByUserIds = [...existing, uid];
          }
        }
        if (update.$set?.readByUserIds !== undefined) {
          found.readByUserIds = update.$set.readByUserIds;
        }
        return found;
      });
    };
    // Make findOneAndUpdate also support `.lean()` chaining like real Mongoose Query
    const rawFindOneAndUpdate = Notification.findOneAndUpdate;
    Notification.findOneAndUpdate = (filter = {}, update = {}) => {
      const q = {
        lean() {
          return q;
        },
        then(resolve, reject) {
          return Promise.resolve()
            .then(() => rawFindOneAndUpdate(filter, update))
            .then(resolve, reject);
        }
      };
      return q;
    };

    Notification.updateMany = async (filter = {}, update = {}) => {
      assertMongooseCast(Notification, 'find', filter);
      let modifiedCount = 0;
      for (const n of notifications.values()) {
        if (!matchesFilter(n, filter)) continue;
        if (update.$addToSet?.readByUserIds !== undefined) {
          if (n.readByUserIds !== undefined && !Array.isArray(n.readByUserIds)) {
            const mongoErr = new Error(
              "Cannot apply $addToSet to non-array field 'readByUserIds'"
            );
            mongoErr.code = 2;
            throw mongoErr;
          }
          const uid = update.$addToSet.readByUserIds;
          const existing = Array.isArray(n.readByUserIds) ? n.readByUserIds : [];
          if (!existing.some((x) => x !== null && x !== undefined && String(x) === String(uid))) {
            n.readByUserIds = [...existing, uid];
            modifiedCount += 1;
          }
        }
      }
      return { modifiedCount };
    };
    Notification.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      return list.map((raw) => {
        const modelDoc = new Notification(raw);
        const validationErr = modelDoc.validateSync();
        if (validationErr) throw validationErr;
        const obj = modelDoc.toObject();
        notifications.set(String(obj._id), obj);
        return wrapDoc(notifications, obj);
      });
    };

    AuditLog.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      for (const raw of list) {
        auditLogs.push({ _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...raw });
      }
      return list;
    };
  });

  afterEach(() => {
    mongoose.set('sanitizeFilter', previousSanitizeFilter);
    mongoose.startSession = originals.startSession;
    User.findById = originals.User_findById;
    User.findOne = originals.User_findOne;
    Household.findById = originals.Household_findById;
    Membership.findOne = originals.Membership_findOne;
    Membership.find = originals.Membership_find;
    Membership.findById = originals.Membership_findById;
    Membership.updateMany = originals.Membership_updateMany;
    Membership.bulkWrite = originals.Membership_bulkWrite;
    CombinedGroup.find = originals.CombinedGroup_find;
    CombinedGroup.findOne = originals.CombinedGroup_findOne;
    Transaction.find = originals.Transaction_find;
    Transaction.findOne = originals.Transaction_findOne;
    Transaction.countDocuments = originals.Transaction_countDocuments;
    Transaction.create = originals.Transaction_create;
    ApprovalRequest.countDocuments = originals.ApprovalRequest_countDocuments;
    Notification.find = originals.Notification_find;
    Notification.findOne = originals.Notification_findOne;
    Notification.findOneAndUpdate = originals.Notification_findOneAndUpdate;
    Notification.updateMany = originals.Notification_updateMany;
    Notification.create = originals.Notification_create;
    Notification.countDocuments = originals.Notification_countDocuments;
    AuditLog.create = originals.AuditLog_create;
  });

  it('1. Reproduces CastError for untrusted {$ne} under sanitizeFilter:true and proves trusted unread filter passes Mongoose casting', () => {
    assert.equal(mongoose.get('sanitizeFilter'), true);

    // Untrusted plain operator object MUST still be blocked by sanitizeFilter (NoSQL injection defense intact)
    assert.throws(
      () => {
        const unsafeQuery = originals.Notification_countDocuments.call(Notification, {
          householdId,
          readByUserIds: { $ne: String(adminUserId) }
        });
        unsafeQuery._castConditions();
        unsafeQuery.cast(Notification);
      },
      (err) => err.name === 'CastError' && err.path === 'readByUserIds'
    );

    // Trusted normalized unread filter MUST cast cleanly with ObjectId
    const safeFilter = buildUnreadNotificationFilter(String(householdId), String(adminUserId));
    assert.ok(safeFilter.householdId instanceof mongoose.Types.ObjectId);
    assert.ok(safeFilter.readByUserIds.$ne instanceof mongoose.Types.ObjectId);

    assert.doesNotThrow(() => {
      const safeQuery = originals.Notification_countDocuments.call(Notification, safeFilter);
      safeQuery._castConditions();
      safeQuery.cast(Notification);
    });
  });

  it('2. Loads Main Household Dashboard cleanly when no notifications exist', async () => {
    const adminToken = tokenFor(adminUserId, adminMemberId, ROLES.ADMIN);

    const res = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.household.name, 'My Household');
    assert.equal(res.body.data.unreadNotificationsCount, 0);
    assert.equal(res.body.data.financialSummary.activeMembersCount, 2);
  });

  it('3. Loads Main Household Dashboard accurately with multiple notifications and valid readByUserIds ObjectIds', async () => {
    const n1Id = new mongoose.Types.ObjectId();
    const n2Id = new mongoose.Types.ObjectId();
    const n3Id = new mongoose.Types.ObjectId();

    notifications.set(String(n1Id), {
      _id: n1Id,
      householdId,
      eventId: 'evt-1',
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'Grocery Added',
      message: 'Grocery expense recorded',
      actorUserId: adminUserId,
      actorName: 'Saiful Owner',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: [adminUserId],
      createdAt: new Date('2026-03-01T10:00:00.000Z')
    });
    notifications.set(String(n2Id), {
      _id: n2Id,
      householdId,
      eventId: 'evt-2',
      type: NOTIFICATION_TYPES.DEPOSIT_CREATED,
      title: 'Deposit Added',
      message: 'Deposit recorded',
      actorUserId: adminUserId,
      actorName: 'Saiful Owner',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: [memberUserId],
      createdAt: new Date('2026-03-02T10:00:00.000Z')
    });
    notifications.set(String(n3Id), {
      _id: n3Id,
      householdId,
      eventId: 'evt-3',
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'Utility Bill',
      message: 'Utility bill recorded',
      actorUserId: memberUserId,
      actorName: 'Nadia Member',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: [],
      createdAt: new Date('2026-03-03T10:00:00.000Z')
    });

    const adminToken = tokenFor(adminUserId, adminMemberId, ROLES.ADMIN);
    const memberToken = tokenFor(memberUserId, memberMemberId, ROLES.MEMBER);

    const adminDash = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminDash.status, 200);
    // Admin read n1; n2 and n3 are unread
    assert.equal(adminDash.body.data.unreadNotificationsCount, 2);

    const memberDash = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(memberDash.status, 200);
    // Member read n2; n1 and n3 are unread
    assert.equal(memberDash.body.data.unreadNotificationsCount, 2);
  });

  it('4. Handles missing, null, and malformed legacy readByUserIds values safely while preserving valid read statuses', async () => {
    const missingId = new mongoose.Types.ObjectId();
    const nullFieldId = new mongoose.Types.ObjectId();
    const malformedArrayId = new mongoose.Types.ObjectId();
    const legacyScalarId = new mongoose.Types.ObjectId();

    notifications.set(String(missingId), {
      _id: missingId,
      householdId,
      eventId: 'legacy-missing',
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'Legacy Missing Field',
      message: 'No readByUserIds key',
      actorUserId: adminUserId,
      actorName: 'Saiful Owner',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      createdAt: new Date('2026-03-01T10:00:00.000Z')
    });

    notifications.set(String(nullFieldId), {
      _id: nullFieldId,
      householdId,
      eventId: 'legacy-null',
      type: NOTIFICATION_TYPES.DEPOSIT_CREATED,
      title: 'Legacy Null Field',
      message: 'readByUserIds is null',
      actorUserId: adminUserId,
      actorName: 'Saiful Owner',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: null,
      createdAt: new Date('2026-03-02T10:00:00.000Z')
    });

    notifications.set(String(malformedArrayId), {
      _id: malformedArrayId,
      householdId,
      eventId: 'legacy-mixed',
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'Legacy Mixed Array',
      message: 'Contains malformed entries plus valid userId',
      actorUserId: memberUserId,
      actorName: 'Nadia Member',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: [null, '', 'not-a-valid-id', adminUserId.toHexString(), { bad: true }],
      createdAt: new Date('2026-03-03T10:00:00.000Z')
    });

    notifications.set(String(legacyScalarId), {
      _id: legacyScalarId,
      householdId,
      eventId: 'legacy-scalar',
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'Legacy Scalar String',
      message: 'Single string instead of array',
      actorUserId: memberUserId,
      actorName: 'Nadia Member',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: adminUserId.toHexString(),
      createdAt: new Date('2026-03-04T10:00:00.000Z')
    });

    // Helper checks
    assert.equal(isNotificationReadByUser(notifications.get(String(missingId)), adminUserId), false);
    assert.equal(isNotificationReadByUser(notifications.get(String(nullFieldId)), adminUserId), false);
    assert.equal(isNotificationReadByUser(notifications.get(String(malformedArrayId)), adminUserId), true);
    assert.equal(isNotificationReadByUser(notifications.get(String(malformedArrayId)), memberUserId), false);
    assert.equal(isNotificationReadByUser(notifications.get(String(legacyScalarId)), adminUserId), true);

    // Dashboard must load cleanly (HTTP 200)
    const adminToken = tokenFor(adminUserId, adminMemberId, ROLES.ADMIN);
    const dashRes = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.unreadNotificationsCount, 2);

    // Notifications list must load cleanly and normalize readByUserIds without malformed values
    const listRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.items.length, 4);
    const mixedItem = listRes.body.data.items.find((i) => String(i._id) === String(malformedArrayId));
    assert.equal(mixedItem.isRead, true);
    assert.deepEqual(mixedItem.readByUserIds, [adminUserId.toHexString()]);

    // Marking legacy null-field notification as read repairs it cleanly without crashing
    const markNullRes = await request(app)
      .patch(`/api/v1/notifications/${nullFieldId}/read`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(markNullRes.status, 200);
    assert.equal(markNullRes.body.data.isRead, true);
    assert.deepEqual(markNullRes.body.data.readByUserIds, [adminUserId.toHexString()]);
  });

  it('5. Isolates unexpected notification count failures so the Main Dashboard still loads with accurate finances', async () => {
    // Force Notification.countDocuments to throw an unexpected database error
    Notification.countDocuments = () => Promise.reject(new Error('Simulated notification index outage'));

    const adminToken = tokenFor(adminUserId, adminMemberId, ROLES.ADMIN);
    const res = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.household.name, 'My Household');
    assert.equal(res.body.data.financialSummary.activeMembersCount, 2);
    assert.equal(res.body.data.unreadNotificationsCount, 0);
  });

  it('6. Marks individual & all notifications read, prevents duplicate entries, and tracks multiple users independently', async () => {
    const n1Id = new mongoose.Types.ObjectId();
    const n2Id = new mongoose.Types.ObjectId();

    notifications.set(String(n1Id), {
      _id: n1Id,
      householdId,
      eventId: 'multi-1',
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'Water Bill',
      message: 'Water bill added',
      actorUserId: adminUserId,
      actorName: 'Saiful Owner',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: [],
      createdAt: new Date('2026-03-01T10:00:00.000Z')
    });
    notifications.set(String(n2Id), {
      _id: n2Id,
      householdId,
      eventId: 'multi-2',
      type: NOTIFICATION_TYPES.DEPOSIT_CREATED,
      title: 'Monthly Deposit',
      message: 'Deposit added',
      actorUserId: adminUserId,
      actorName: 'Saiful Owner',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: [],
      createdAt: new Date('2026-03-02T10:00:00.000Z')
    });

    const adminToken = tokenFor(adminUserId, adminMemberId, ROLES.ADMIN);
    const memberToken = tokenFor(memberUserId, memberMemberId, ROLES.MEMBER);

    // Admin marks n1 read twice -> no duplicate ObjectIds stored
    const firstMark = await request(app)
      .patch(`/api/v1/notifications/${n1Id}/read`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(firstMark.status, 200);
    assert.equal(firstMark.body.data.isRead, true);

    const secondMark = await request(app)
      .patch(`/api/v1/notifications/${n1Id}/read`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(secondMark.status, 200);
    assert.equal(notifications.get(String(n1Id)).readByUserIds.length, 1);

    // Member marks n1 read -> both users recorded independently
    const memberMark = await request(app)
      .patch(`/api/v1/notifications/${n1Id}/read`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(memberMark.status, 200);
    assert.equal(notifications.get(String(n1Id)).readByUserIds.length, 2);

    // Admin marks all read -> Admin unread becomes 0, Member still has 1 unread (n2)
    const markAllAdmin = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(markAllAdmin.status, 200);
    assert.equal(markAllAdmin.body.data.modifiedCount, 1);

    const adminDashAfter = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminDashAfter.status, 200);
    assert.equal(adminDashAfter.body.data.unreadNotificationsCount, 0);

    const memberDashAfter = await request(app)
      .get('/api/v1/dashboards/household')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(memberDashAfter.status, 200);
    assert.equal(memberDashAfter.body.data.unreadNotificationsCount, 1);
  });

  it('7. Sanitizes and deduplicates readByUserIds on Notification validation and legacy cleanup helper', async () => {
    const dupId = new mongoose.Types.ObjectId();
    const doc = new Notification({
      householdId,
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'Test Sanitize',
      message: 'Validates readByUserIds deduplication',
      actorUserId: adminUserId,
      actorName: 'Saiful Owner',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: [dupId, dupId.toHexString()]
    });

    await doc.validate();
    assert.equal(doc.readByUserIds.length, 1);
    assert.equal(doc.readByUserIds[0].toHexString(), dupId.toHexString());

    const nullDoc = new Notification({
      householdId,
      type: NOTIFICATION_TYPES.EXPENSE_CREATED,
      title: 'Test Null Default',
      message: 'Validates null readByUserIds defaults to empty array',
      actorUserId: adminUserId,
      actorName: 'Saiful Owner',
      referenceType: 'TRANSACTION',
      referenceId: new mongoose.Types.ObjectId(),
      readByUserIds: null
    });
    await nullDoc.validate();
    assert.deepEqual(nullDoc.readByUserIds, []);

    assert.deepEqual(
      sanitizeReadByUserIds([null, undefined, '', 'bad', dupId.toHexString(), dupId]).map((x) =>
        x.toHexString()
      ),
      [dupId.toHexString()]
    );
  });

  it('8. End-to-end: Dashboard reloads cleanly after deposit and expense creation under sanitizeFilter:true', async () => {
    const adminToken = tokenFor(adminUserId, adminMemberId, ROLES.ADMIN);
    const memberToken = tokenFor(memberUserId, memberMemberId, ROLES.MEMBER);

    // 1. Admin adds a deposit of ৳5,000 for Nadia Member
    const depositRes = await request(app)
      .post('/api/v1/transactions/deposits')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'March Rent Pool',
        amountPaisa: 500000,
        targetMemberId: String(memberMemberId),
        effectiveDate: '2026-03-10'
      });
    assert.equal(depositRes.status, 201);

    // Dashboard reload after deposit
    const dashAfterDeposit = await request(app)
      .get('/api/v1/dashboards/household?yearMonth=2026-03')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(dashAfterDeposit.status, 200);
    assert.equal(dashAfterDeposit.body.data.financialSummary.totalDepositsPaisa, 500000);
    assert.equal(dashAfterDeposit.body.data.unreadNotificationsCount, 1);

    // 2. Member creates a ৳2,000 expense paid by Admin
    const expenseRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        title: 'Weekly Groceries',
        amountPaisa: 200000,
        paidByMemberId: String(adminMemberId),
        effectiveDate: '2026-03-12'
      });
    assert.equal(expenseRes.status, 201);

    // Dashboard reload after expense
    const dashAfterExpense = await request(app)
      .get('/api/v1/dashboards/household?yearMonth=2026-03')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(dashAfterExpense.status, 200);
    assert.equal(dashAfterExpense.body.data.financialSummary.totalDepositsPaisa, 500000);
    assert.equal(dashAfterExpense.body.data.financialSummary.totalExpensesPaisa, 200000);
    assert.equal(dashAfterExpense.body.data.financialSummary.totalHouseholdBalancePaisa, 500000);
    // Admin created the deposit (already marked read for Admin); Nadia created the expense (unread for Admin)
    assert.equal(dashAfterExpense.body.data.unreadNotificationsCount, 1);

    const memberDashAfterExpense = await request(app)
      .get('/api/v1/dashboards/household?yearMonth=2026-03')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(memberDashAfterExpense.status, 200);
    // Nadia created the expense (read for Nadia), while Admin's deposit remains unread for Nadia
    assert.equal(memberDashAfterExpense.body.data.unreadNotificationsCount, 1);

    // Date-range filtered transaction history must also succeed under sanitizeFilter:true
    const txHistoryRes = await request(app)
      .get('/api/v1/transactions?startDate=2026-03-01&endDate=2026-03-31')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(txHistoryRes.status, 200);
    assert.equal(txHistoryRes.body.data.length, 2);
  });

  it('9. Multi-device Android parity: multiple Android sessions for the same household stay 100% consistent across writes and notification reads', async () => {
    const androidDeviceAToken = tokenFor(adminUserId, adminMemberId, ROLES.ADMIN);
    const androidDeviceBToken = tokenFor(adminUserId, adminMemberId, ROLES.ADMIN);
    const androidMemberToken = tokenFor(memberUserId, memberMemberId, ROLES.MEMBER);

    // Expense created from Android device A (৳4,000 paid by Nadia Member)
    const createRes = await request(app)
      .post('/api/v1/transactions/expenses')
      .set('Authorization', `Bearer ${androidDeviceAToken}`)
      .set('User-Agent', 'Dart/3.4 (Android)')
      .send({
        title: 'Multi-Device Grocery',
        amountPaisa: 400000,
        paidByMemberId: String(memberMemberId),
        effectiveDate: '2026-03-15'
      });
    assert.equal(createRes.status, 201);

    // Same user & peer member reading dashboard from other Android devices receive identical figures
    const [deviceADash, deviceBDash, memberDeviceDash] = await Promise.all([
      request(app)
        .get('/api/v1/dashboards/household?yearMonth=2026-03')
        .set('Authorization', `Bearer ${androidDeviceAToken}`)
        .set('User-Agent', 'Dart/3.4 (Android)'),
      request(app)
        .get('/api/v1/dashboards/household?yearMonth=2026-03')
        .set('Authorization', `Bearer ${androidDeviceBToken}`)
        .set('User-Agent', 'Dart/3.4 (Android)'),
      request(app)
        .get('/api/v1/dashboards/household?yearMonth=2026-03')
        .set('Authorization', `Bearer ${androidMemberToken}`)
        .set('User-Agent', 'Dart/3.4 (Android)')
    ]);

    assert.equal(deviceADash.status, 200);
    assert.equal(deviceBDash.status, 200);
    assert.equal(memberDeviceDash.status, 200);

    assert.deepEqual(deviceADash.body.data.financialSummary, deviceBDash.body.data.financialSummary);
    assert.deepEqual(deviceADash.body.data.financialSummary, memberDeviceDash.body.data.financialSummary);

    // Nadia paid ৳4,000 (+400000 payer credit - 200000 equal share = +200000); Admin = -200000
    const nadiaSummary = memberDeviceDash.body.data.financialSummary.memberSummaries.find(
      (m) => m.memberId === String(memberMemberId)
    );
    const adminSummary = memberDeviceDash.body.data.financialSummary.memberSummaries.find(
      (m) => m.memberId === String(adminMemberId)
    );
    assert.equal(nadiaSummary.currentBalancePaisa, 200000);
    assert.equal(adminSummary.currentBalancePaisa, -200000);

    // Nadia sees 1 unread notification on her Android device; marking read updates status everywhere
    assert.equal(memberDeviceDash.body.data.unreadNotificationsCount, 1);
    const markAllRes = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${androidMemberToken}`);
    assert.equal(markAllRes.status, 200);

    const memberDashReloaded = await request(app)
      .get('/api/v1/dashboards/household?yearMonth=2026-03')
      .set('Authorization', `Bearer ${androidMemberToken}`);
    assert.equal(memberDashReloaded.status, 200);
    assert.equal(memberDashReloaded.body.data.unreadNotificationsCount, 0);
  });
});
