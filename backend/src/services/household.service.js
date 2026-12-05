import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { getDatabaseStatus, runInTransaction } from '../config/database.js';
import {
  AUDIT_ACTIONS,
  ApprovalRequest,
  AuditLog,
  Household,
  Membership,
  NOTIFICATION_TYPES,
  Notification,
  ROLES,
  TRANSACTION_STATUSES,
  Transaction,
  USER_STATUSES,
  User,
  generateInviteCode
} from '../models/index.js';
import { computeBalancesFromLedger } from './financialEngine.service.js';
import { SOCKET_EVENTS } from '../socket/socketEvents.js';
import { disconnectUserSockets, emitHouseholdEvent } from '../socket/socketManager.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/AppError.js';

function formatMemberDto(membership, userDoc, liveSummary = null) {
  return {
    id: String(membership._id),
    householdId: String(membership.householdId),
    userId: String(membership.userId?._id ?? membership.userId),
    displayName: membership.displayName,
    email: userDoc?.email || membership.userId?.email || '',
    phone: userDoc?.phone || membership.userId?.phone || '',
    role: membership.role,
    isActive: membership.isActive,
    joiningDate: membership.joiningDate,
    deactivatedDate: membership.deactivatedDate || '',
    activeIntervals: Array.isArray(membership.activeIntervals) ? membership.activeIntervals : [],
    avatarColorIndex: membership.avatarColorIndex ?? 0,
    totalDepositsPaisa: liveSummary?.totalDepositsPaisa ?? membership.totalDepositsPaisa,
    totalExpensePayerCreditPaisa:
      liveSummary?.totalExpensePayerCreditPaisa ?? membership.totalExpensePayerCreditPaisa ?? 0,
    totalExpenseSharePaisa: liveSummary?.totalExpenseSharePaisa ?? membership.totalExpenseSharePaisa,
    netSettlementTransferPaisa:
      liveSummary?.netSettlementTransferPaisa ?? membership.netSettlementTransferPaisa ?? 0,
    currentBalancePaisa: liveSummary?.currentBalancePaisa ?? membership.currentBalancePaisa,
    activeCombinedGroupId: membership.activeCombinedGroupId ? String(membership.activeCombinedGroupId) : null,
    mustChangePassword: Boolean(userDoc?.mustChangePassword ?? membership.userId?.mustChangePassword),
    createdAt: membership.createdAt,
    updatedAt: membership.updatedAt
  };
}

/**
 * Lists all members in the authenticated user's household (shared visibility for Admin & Members).
 * Computes live balances from active transactions so member balances always match dashboard totals
 * (including 100% Paid By expense payer credits and equal expense shares).
 */
export async function listHouseholdMembers(householdId) {
  const [memberships, activeTransactions] = await Promise.all([
    Membership.find({ householdId })
      .populate('userId', 'fullName email phone avatarColorIndex mustChangePassword')
      .sort({ isActive: -1, displayName: 1 })
      .lean(),
    Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).lean()
  ]);

  const ledger = computeBalancesFromLedger(memberships, activeTransactions);
  const summaryByMemberId = new Map(ledger.memberSummaries.map((s) => [s.memberId, s]));

  return memberships.map((m) =>
    formatMemberDto(m, m.userId, summaryByMemberId.get(String(m._id)) || null)
  );
}

/**
 * Returns full details for a single household member (strictly household-scoped)
 * with live ledger-derived balance totals matching household and member dashboards.
 */
export async function getHouseholdMemberById(householdId, memberId) {
  const membership = await Membership.findOne({ _id: memberId, householdId })
    .populate('userId', 'fullName email phone avatarColorIndex mustChangePassword lastLoginAt')
    .lean();

  if (!membership) {
    throw new NotFoundError('Household member not found');
  }

  const activeTransactions = await Transaction.find({
    householdId,
    status: TRANSACTION_STATUSES.ACTIVE
  }).lean();

  const ledger = computeBalancesFromLedger([membership], activeTransactions);
  const liveSummary = ledger.memberSummaries[0] || null;

  return formatMemberDto(membership, membership.userId, liveSummary);
}

/**
 * Admin-only: creates a new household member (linking an existing user by email or provisioning a new user account).
 * Joining date determines future expense eligibility; historical expenses remain untouched.
 */
export async function createHouseholdMember(authContext, payload, config, requestId = '') {
  const normalizedEmail = payload.email.trim().toLowerCase();

  const result = await runInTransaction(async (session) => {
    let user = await User.findOne({ email: normalizedEmail }).session(session);
    if (!user) {
      const passwordHash = await bcrypt.hash(payload.temporaryPassword, config.bcryptSaltRounds);
      const [createdUser] = await User.create(
        [
          {
            fullName: payload.fullName.trim(),
            email: normalizedEmail,
            passwordHash,
            role: payload.role || ROLES.MEMBER,
            status: USER_STATUSES.ACTIVE,
            isGlobalActive: true,
            phone: payload.phone || '',
            avatarColorIndex: payload.avatarColorIndex ?? 0,
            activeHouseholdId: authContext.householdId,
            mustChangePassword: true
          }
        ],
        { session }
      );
      user = createdUser;
    } else {
      const existingMembership = await Membership.findOne({
        householdId: authContext.householdId,
        userId: user._id
      }).session(session);

      if (existingMembership) {
        throw new ConflictError('A member with this email already belongs to this household');
      }

      throw new ConflictError('An account with this email already exists');
    }

    const [membership] = await Membership.create(
      [
        {
          householdId: authContext.householdId,
          userId: user._id,
          displayName: payload.fullName.trim(),
          role: payload.role || ROLES.MEMBER,
          isActive: true,
          joiningDate: payload.joiningDate,
          deactivatedDate: '',
          activeIntervals: [{ startDate: payload.joiningDate, endDate: '' }],
          avatarColorIndex: payload.avatarColorIndex ?? 0
        }
      ],
      { session }
    );

    const [notification] = await Notification.create(
      [
        {
          householdId: authContext.householdId,
          type: NOTIFICATION_TYPES.MEMBER_ADDED,
          title: 'New Household Member',
          message: `${membership.displayName} joined the household (effective ${membership.joiningDate}).`,
          actorUserId: authContext.userId,
          actorName: authContext.membership.displayName,
          referenceType: 'MEMBER',
          referenceId: membership._id,
          readByUserIds: [authContext.userId]
        }
      ],
      { session }
    );

    await AuditLog.create(
      [
        {
          householdId: authContext.householdId,
          action: AUDIT_ACTIONS.MEMBER_CREATED,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'MEMBER',
          targetId: membership._id,
          summary: `Added member ${membership.displayName} (${membership.role}, joined ${membership.joiningDate})`,
          afterState: {
            displayName: membership.displayName,
            role: membership.role,
            joiningDate: membership.joiningDate
          },
          requestId
        }
      ],
      { session }
    );

    return {
      member: formatMemberDto(membership.toObject(), user.toObject()),
      notification: notification.toObject()
    };
  });

  // Post-commit real-time events
  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.MEMBER_UPDATED, { member: result.member }, {
    actorUserId: authContext.userId
  });
  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.DASHBOARD_REFRESH, { reason: 'MEMBER_CREATED' }, {
    actorUserId: authContext.userId
  });
  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.NOTIFICATION_CREATED, { notification: result.notification }, {
    actorUserId: authContext.userId,
    eventId: result.notification.eventId
  });

  return result.member;
}

/**
 * Admin-only: updates a member's profile/role/joiningDate without mutating historical expenses.
 */
export async function updateHouseholdMember(authContext, memberId, payload, requestId = '') {
  const result = await runInTransaction(async (session) => {
    const membership = await Membership.findOne({
      _id: memberId,
      householdId: authContext.householdId
    }).session(session);

    if (!membership) {
      throw new NotFoundError('Household member not found');
    }

    // Prevent demoting the last remaining active Admin
    if (membership.role === ROLES.ADMIN && payload.role === ROLES.MEMBER) {
      const adminCount = await Membership.countDocuments({
        householdId: authContext.householdId,
        role: ROLES.ADMIN,
        isActive: true
      }).session(session);

      if (adminCount <= 1) {
        throw new ValidationError('Household must retain at least one active Admin');
      }
    }

    const user = await User.findById(membership.userId).session(session);
    const beforeState = {
      displayName: membership.displayName,
      email: user?.email || '',
      role: membership.role,
      joiningDate: membership.joiningDate,
      avatarColorIndex: membership.avatarColorIndex
    };

    if (user && payload.email !== undefined && payload.email !== user.email) {
      const emailTaken = await User.findOne({
        email: payload.email,
        _id: mongoose.trusted({ $ne: user._id })
      }).session(session);
      if (emailTaken) {
        throw new ConflictError('Email address is already in use by another account');
      }
      user.email = payload.email;
    }

    if (payload.displayName !== undefined) membership.displayName = payload.displayName;
    if (payload.role !== undefined) membership.role = payload.role;
    if (payload.joiningDate !== undefined) {
      if (membership.deactivatedDate && payload.joiningDate > membership.deactivatedDate) {
        throw new ValidationError('joiningDate cannot be after the member deactivatedDate');
      }
      if (Array.isArray(membership.activeIntervals) && membership.activeIntervals.length > 0) {
        const firstInterval = membership.activeIntervals[0];
        if (firstInterval.endDate && payload.joiningDate > firstInterval.endDate) {
          throw new ValidationError('joiningDate cannot be after the first deactivation date');
        }
        membership.activeIntervals[0] = {
          startDate: payload.joiningDate,
          endDate: firstInterval.endDate || ''
        };
      }
      membership.joiningDate = payload.joiningDate;
    }
    if (payload.avatarColorIndex !== undefined) membership.avatarColorIndex = payload.avatarColorIndex;

    await membership.save({ session });

    if (user) {
      if (payload.displayName !== undefined) user.fullName = payload.displayName;
      if (payload.role !== undefined) user.role = payload.role;
      if (payload.phone !== undefined) user.phone = payload.phone;
      if (payload.avatarColorIndex !== undefined) user.avatarColorIndex = payload.avatarColorIndex;
      await user.save({ session });
    }

    await AuditLog.create(
      [
        {
          householdId: authContext.householdId,
          action: AUDIT_ACTIONS.MEMBER_UPDATED,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'MEMBER',
          targetId: membership._id,
          summary: `Updated member ${membership.displayName}`,
          beforeState,
          afterState: {
            displayName: membership.displayName,
            email: user?.email || '',
            role: membership.role,
            joiningDate: membership.joiningDate,
            avatarColorIndex: membership.avatarColorIndex
          },
          requestId
        }
      ],
      { session }
    );

    return formatMemberDto(membership.toObject(), user ? user.toObject() : null);
  });

  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.MEMBER_UPDATED, { member: result }, {
    actorUserId: authContext.userId
  });
  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.DASHBOARD_REFRESH, { reason: 'MEMBER_UPDATED' }, {
    actorUserId: authContext.userId
  });

  return result;
}

/**
 * Admin-only: activates or deactivates a member from `effectiveDate` onward.
 * Historical expense splits and balances remain strictly unchanged.
 */
export async function setHouseholdMemberStatus(authContext, memberId, { isActive, effectiveDate }, requestId = '') {
  const dateStr = effectiveDate || new Date().toISOString().slice(0, 10);

  const result = await runInTransaction(async (session) => {
    const membership = await Membership.findOne({
      _id: memberId,
      householdId: authContext.householdId
    }).session(session);

    if (!membership) {
      throw new NotFoundError('Household member not found');
    }

    if (!isActive && String(membership._id) === authContext.membershipId) {
      throw new ValidationError('Admins cannot deactivate their own membership');
    }

    if (!isActive && membership.activeCombinedGroupId) {
      throw new ConflictError(
        `Cannot deactivate ${membership.displayName} while they belong to an active Combined Group. Uncombine the group first.`
      );
    }

    if (!isActive && membership.role === ROLES.ADMIN) {
      const otherActiveAdmins = await Membership.countDocuments({
        householdId: authContext.householdId,
        role: ROLES.ADMIN,
        isActive: true,
        _id: mongoose.trusted({ $ne: membership._id })
      }).session(session);

      if (otherActiveAdmins === 0) {
        throw new ValidationError('Cannot deactivate the only active Admin in the household');
      }
    }

    const beforeState = {
      isActive: membership.isActive,
      deactivatedDate: membership.deactivatedDate,
      activeIntervals: Array.isArray(membership.activeIntervals) ? membership.activeIntervals : []
    };

    const existingIntervals =
      Array.isArray(membership.activeIntervals) && membership.activeIntervals.length > 0
        ? membership.activeIntervals.map((iv) => ({
            startDate: iv.startDate,
            endDate: iv.endDate || ''
          }))
        : [
            {
              startDate: membership.joiningDate,
              endDate: membership.isActive ? '' : membership.deactivatedDate || dateStr
            }
          ];

    if (!isActive) {
      const last = existingIntervals[existingIntervals.length - 1];
      if (!last.endDate) {
        last.endDate = dateStr;
      } else {
        last.endDate = dateStr;
      }
      membership.activeIntervals = existingIntervals;
    } else {
      const last = existingIntervals[existingIntervals.length - 1];
      if (last && last.endDate) {
        if (dateStr < last.endDate) {
          throw new ValidationError(
            `Reactivation date (${dateStr}) cannot precede previous deactivation date (${last.endDate})`
          );
        }
        existingIntervals.push({ startDate: dateStr, endDate: '' });
      } else if (!last) {
        existingIntervals.push({ startDate: dateStr, endDate: '' });
      }
      membership.activeIntervals = existingIntervals;
    }

    membership.isActive = isActive;
    membership.deactivatedDate = isActive ? '' : dateStr;
    await membership.save({ session });

    const userDoc = await User.findById(membership.userId).select('+refreshTokens').session(session);
    if (userDoc && !isActive) {
      // Immediately revoke active sessions when an Admin deactivates a member
      userDoc.tokenVersion = (userDoc.tokenVersion ?? 0) + 1;
      userDoc.refreshTokens = [];
      await userDoc.save({ session });
    }
    const user = userDoc ? (typeof userDoc.toObject === 'function' ? userDoc.toObject() : userDoc) : null;

    const [notification] = await Notification.create(
      [
        {
          householdId: authContext.householdId,
          type: NOTIFICATION_TYPES.MEMBER_STATUS_CHANGED,
          title: isActive ? 'Member Reactivated' : 'Member Deactivated',
          message: isActive
            ? `${membership.displayName} was reactivated and will share future expenses.`
            : `${membership.displayName} was deactivated effective ${dateStr}. Historical records are preserved.`,
          actorUserId: authContext.userId,
          actorName: authContext.membership.displayName,
          referenceType: 'MEMBER',
          referenceId: membership._id,
          readByUserIds: [authContext.userId]
        }
      ],
      { session }
    );

    await AuditLog.create(
      [
        {
          householdId: authContext.householdId,
          action: isActive ? AUDIT_ACTIONS.MEMBER_REACTIVATED : AUDIT_ACTIONS.MEMBER_DEACTIVATED,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'MEMBER',
          targetId: membership._id,
          summary: `${isActive ? 'Reactivated' : 'Deactivated'} ${membership.displayName}`,
          beforeState,
          afterState: { isActive: membership.isActive, deactivatedDate: membership.deactivatedDate },
          requestId
        }
      ],
      { session }
    );

    return {
      member: formatMemberDto(membership.toObject(), user),
      notification: notification.toObject()
    };
  });

  if (!isActive && result.member?.userId) {
    await disconnectUserSockets(result.member.userId, authContext.householdId, 'ACCOUNT_DEACTIVATED');
  }

  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.MEMBER_UPDATED, { member: result.member }, {
    actorUserId: authContext.userId
  });
  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.DASHBOARD_REFRESH, { reason: 'MEMBER_STATUS_CHANGED' }, {
    actorUserId: authContext.userId
  });
  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.NOTIFICATION_CREATED, { notification: result.notification }, {
    actorUserId: authContext.userId,
    eventId: result.notification.eventId
  });

  return result.member;
}

/**
 * Admin-only: resets a household member's password to a new bcrypt-hashed temporary password,
 * sets `mustChangePassword = true`, revokes all existing sessions (`tokenVersion += 1`, clears refreshTokens),
 * and logs an audit entry without ever exposing or logging any password.
 */
export async function resetHouseholdMemberPassword(
  authContext,
  memberId,
  { temporaryPassword },
  config,
  requestId = ''
) {
  const passwordHash = await bcrypt.hash(temporaryPassword, config.bcryptSaltRounds);

  const resetResult = await runInTransaction(async (session) => {
    const membership = await Membership.findOne({
      _id: memberId,
      householdId: authContext.householdId
    }).session(session);

    if (!membership) {
      throw new NotFoundError('Household member not found');
    }

    if (String(membership._id) === authContext.membershipId) {
      throw new ValidationError('Use the Change Password feature to update your own password');
    }

    const user = await User.findById(membership.userId).select('+refreshTokens').session(session);
    if (!user) {
      throw new NotFoundError('User account not found');
    }

    user.passwordHash = passwordHash;
    user.mustChangePassword = true;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    user.refreshTokens = [];
    await user.save({ session });

    await AuditLog.create(
      [
        {
          householdId: authContext.householdId,
          action: AUDIT_ACTIONS.MEMBER_PASSWORD_RESET,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'MEMBER',
          targetId: membership._id,
          summary: `Admin ${authContext.membership.displayName} reset password for ${membership.displayName} (mandatory change enforced on next login)`,
          requestId
        }
      ],
      { session }
    );

    return {
      userId: String(user._id),
      dto: {
        memberId: String(membership._id),
        displayName: membership.displayName,
        email: user.email,
        mustChangePassword: true
      }
    };
  });

  await disconnectUserSockets(resetResult.userId, authContext.householdId, 'PASSWORD_RESET_REQUIRED');
  return resetResult.dto;
}

/**
 * Member self-profile update (strict whitelist: fullName, email, phone, avatarColorIndex only).
 * Never permits changing role, householdId, joiningDate, isActive, status, or balances.
 */
export async function updateAuthenticatedUserProfile(authContext, payload, requestId = '') {
  const updated = await runInTransaction(async (session) => {
    const user = await User.findById(authContext.userId).session(session);
    if (!user) throw new NotFoundError('User not found');

    const beforeState = {
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      avatarColorIndex: user.avatarColorIndex
    };

    if (payload.email !== undefined && payload.email !== user.email) {
      const emailTaken = await User.findOne({
        email: payload.email,
        _id: mongoose.trusted({ $ne: user._id })
      }).session(session);
      if (emailTaken) {
        throw new ConflictError('Email address is already in use by another account');
      }
      user.email = payload.email;
    }

    if (payload.fullName !== undefined) user.fullName = payload.fullName;
    if (payload.phone !== undefined) user.phone = payload.phone;
    if (payload.avatarColorIndex !== undefined) user.avatarColorIndex = payload.avatarColorIndex;
    await user.save({ session });

    if (authContext.membershipId) {
      const membership = await Membership.findById(authContext.membershipId).session(session);
      if (membership) {
        if (payload.fullName !== undefined) membership.displayName = payload.fullName;
        if (payload.avatarColorIndex !== undefined) membership.avatarColorIndex = payload.avatarColorIndex;
        await membership.save({ session });
      }
    }

    if (authContext.householdId) {
      await AuditLog.create(
        [
          {
            householdId: authContext.householdId,
            action: AUDIT_ACTIONS.PROFILE_UPDATED,
            actorUserId: user._id,
            actorMemberId: authContext.membershipId || null,
            actorName: user.fullName,
            targetType: 'USER',
            targetId: user._id,
            summary: `${user.fullName} updated personal profile`,
            beforeState,
            afterState: {
              fullName: user.fullName,
              email: user.email,
              phone: user.phone,
              avatarColorIndex: user.avatarColorIndex
            },
            requestId
          }
        ],
        { session }
      );
    }

    return {
      id: String(user._id),
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      avatarColorIndex: user.avatarColorIndex
    };
  });

  if (authContext.householdId) {
    emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.MEMBER_UPDATED, { user: updated }, {
      actorUserId: authContext.userId
    });
  }

  return updated;
}

export async function getHouseholdSettings(authContext) {
  const household = await Household.findById(authContext.householdId).lean();
  if (!household) throw new NotFoundError('Household not found');

  return {
    id: String(household._id),
    name: household.name,
    currencyCode: household.currencyCode,
    currencySymbol: household.currencySymbol,
    address: household.address || '',
    notes: household.notes || '',
    inviteCode: authContext.role === ROLES.ADMIN ? household.inviteCode : undefined,
    createdAt: household.createdAt,
    updatedAt: household.updatedAt
  };
}

export async function updateHouseholdSettings(authContext, payload, requestId = '') {
  const result = await runInTransaction(async (session) => {
    const household = await Household.findById(authContext.householdId).session(session);
    if (!household) throw new NotFoundError('Household not found');

    const beforeState = { name: household.name, address: household.address, notes: household.notes };

    if (payload.name !== undefined) household.name = payload.name;
    if (payload.address !== undefined) household.address = payload.address;
    if (payload.notes !== undefined) household.notes = payload.notes;
    await household.save({ session });

    const [notification] = await Notification.create(
      [
        {
          householdId: household._id,
          type: NOTIFICATION_TYPES.HOUSEHOLD_SETTINGS_UPDATED,
          title: 'Household Settings Updated',
          message: `${authContext.membership.displayName} updated settings for ${household.name}.`,
          actorUserId: authContext.userId,
          actorName: authContext.membership.displayName,
          referenceType: 'HOUSEHOLD',
          referenceId: household._id,
          readByUserIds: [authContext.userId]
        }
      ],
      { session }
    );

    await AuditLog.create(
      [
        {
          householdId: household._id,
          action: AUDIT_ACTIONS.HOUSEHOLD_UPDATED,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'HOUSEHOLD',
          targetId: household._id,
          summary: `Updated household settings for "${household.name}"`,
          beforeState,
          afterState: { name: household.name, address: household.address, notes: household.notes },
          requestId
        }
      ],
      { session }
    );

    return {
      household: {
        id: String(household._id),
        name: household.name,
        currencyCode: household.currencyCode,
        currencySymbol: household.currencySymbol,
        address: household.address || '',
        notes: household.notes || '',
        inviteCode: household.inviteCode
      },
      notification: notification.toObject()
    };
  });

  const { inviteCode: _adminOnlyInviteCode, ...sharedHouseholdPayload } = result.household;
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.HOUSEHOLD_UPDATED,
    { household: sharedHouseholdPayload },
    { actorUserId: authContext.userId }
  );
  emitHouseholdEvent(authContext.householdId, SOCKET_EVENTS.NOTIFICATION_CREATED, { notification: result.notification }, {
    actorUserId: authContext.userId,
    eventId: result.notification.eventId
  });

  return result.household;
}

export async function regenerateHouseholdInviteCode(authContext, requestId = '') {
  const newCode = generateInviteCode(8);

  const household = await runInTransaction(async (session) => {
    const doc = await Household.findById(authContext.householdId).session(session);
    if (!doc) throw new NotFoundError('Household not found');

    doc.inviteCode = newCode;
    await doc.save({ session });

    await AuditLog.create(
      [
        {
          householdId: doc._id,
          action: AUDIT_ACTIONS.INVITE_CODE_REGENERATED,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'HOUSEHOLD',
          targetId: doc._id,
          summary: 'Regenerated household invite code',
          requestId
        }
      ],
      { session }
    );

    return { id: String(doc._id), inviteCode: doc.inviteCode };
  });

  return household;
}

export async function listHouseholdAuditLogs(householdId, { page = 1, limit = 25, action }) {
  const filter = { householdId };
  if (action) filter.action = action;

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter)
  ]);

  return { items, page, limit, total };
}

async function safeCountDocuments(Model, filter) {
  if (typeof Model.countDocuments === 'function') {
    return Model.countDocuments(filter);
  }
  const rows = await Model.find(filter).lean();
  return Array.isArray(rows) ? rows.length : 0;
}

/**
 * Admin-only: verifies live MongoDB connectivity (real admin ping when native driver is connected)
 * and returns household-scoped stored record counts without exposing any secrets or cluster URIs.
 */
export async function getHouseholdDatabaseStatus(authContext) {
  const dbStatus = getDatabaseStatus();
  let pingOk = dbStatus.isConnected;
  let latencyMs = null;

  if (dbStatus.isConnected && mongoose.connection.db && typeof mongoose.connection.db.admin === 'function') {
    const startedAt = Date.now();
    try {
      await mongoose.connection.db.admin().ping();
      latencyMs = Date.now() - startedAt;
      pingOk = true;
    } catch {
      pingOk = false;
    }
  }

  const filter = { householdId: authContext.householdId };
  let members = 0;
  let transactions = 0;
  let approvalRequests = 0;
  let auditLogs = 0;

  if (pingOk) {
    [members, transactions, approvalRequests, auditLogs] = await Promise.all([
      safeCountDocuments(Membership, filter),
      safeCountDocuments(Transaction, filter),
      safeCountDocuments(ApprovalRequest, filter),
      safeCountDocuments(AuditLog, filter)
    ]);
  }

  const isLive = Boolean(dbStatus.isConnected && pingOk);
  return {
    isLive,
    statusLabel: isLive ? 'Database is Live' : 'Database Disconnected',
    engine: 'MongoDB',
    state: isLive ? 'connected' : dbStatus.state,
    readyState: dbStatus.readyState,
    latencyMs,
    collections: {
      members,
      transactions,
      approvalRequests,
      auditLogs
    },
    checkedAt: new Date().toISOString()
  };
}

