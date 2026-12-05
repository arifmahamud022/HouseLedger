import mongoose from 'mongoose';
import { runInTransaction } from '../config/database.js';
import {
  AUDIT_ACTIONS,
  AuditLog,
  ApprovalRequest,
  COMBINED_GROUP_STATUSES,
  CombinedGroup,
  Membership,
  NOTIFICATION_TYPES,
  Notification,
  REQUEST_STATUSES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction
} from '../models/index.js';
import {
  buildCombinedGroupFinancialSummary,
  calculateEqualShares,
  computeBalancesFromLedger,
  computeMonthlyCarryForwardReport,
  computeMonthlyTrendSeries,
  evaluateApprovalEligibility,
  formatBdtPaisa,
  getEligibleMembersForDate,
  isMemberEligibleOnDate,
  recalculateHouseholdBalancesInSession,
  withHouseholdFinancialLock
} from './financialEngine.service.js';
import { safeCountUnreadNotifications } from './notification.service.js';
import { SOCKET_EVENTS } from '../socket/socketEvents.js';
import { emitHouseholdEvent } from '../socket/socketManager.js';
import { NotFoundError, ValidationError } from '../utils/AppError.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getCurrentYearMonth() {
  return new Date().toISOString().slice(0, 7);
}

/**
 * Admin-only: records a direct deposit to a member's balance with idempotency protection
 * and atomic household balance recalculation.
 */
export async function createDepositTransaction(authContext, payload, idempotencyHeader, requestId = '') {
  const idempotencyKey = payload.idempotencyKey || idempotencyHeader || undefined;

  if (idempotencyKey) {
    const existing = await Transaction.findOne({
      householdId: authContext.householdId,
      idempotencyKey
    }).lean();
    if (existing) {
      return { transaction: existing, deduplicated: true };
    }
  }

  let committed;
  try {
    committed = await withHouseholdFinancialLock(authContext.householdId, async () => {
      if (idempotencyKey) {
        const existingInLock = await Transaction.findOne({
          householdId: authContext.householdId,
          idempotencyKey
        }).lean();
        if (existingInLock) {
          return { transaction: existingInLock, deduplicated: true };
        }
      }

      return runInTransaction(async (session) => {
        const targetMember = await Membership.findOne({
          _id: payload.targetMemberId,
          householdId: authContext.householdId
        }).session(session);

        if (!targetMember) {
          throw new NotFoundError('Target household member not found');
        }

        const title = payload.title?.trim() || `Deposit for ${targetMember.displayName}`;

        const [tx] = await Transaction.create(
          [
            {
              householdId: authContext.householdId,
              type: TRANSACTION_TYPES.DEPOSIT,
              status: TRANSACTION_STATUSES.ACTIVE,
              title,
              description: payload.description || '',
              amountPaisa: payload.amountPaisa,
              effectiveDate: payload.effectiveDate,
              yearMonth: payload.effectiveDate.slice(0, 7),
              targetMemberId: targetMember._id,
              targetMemberName: targetMember.displayName,
              createdByUserId: authContext.userId,
              createdByMemberId: authContext.membershipId,
              createdByName: authContext.membership.displayName,
              idempotencyKey
            }
          ],
          { session }
        );

        const summary = await recalculateHouseholdBalancesInSession(authContext.householdId, session);

        const amountText = formatBdtPaisa(payload.amountPaisa, authContext.household?.currencySymbol || '৳');
        const [notification] = await Notification.create(
          [
            {
              householdId: authContext.householdId,
              type: NOTIFICATION_TYPES.DEPOSIT_CREATED,
              title: 'Balance Deposit Added',
              message: `${authContext.membership.displayName} added ${amountText} to ${targetMember.displayName}'s balance.`,
              actorUserId: authContext.userId,
              actorName: authContext.membership.displayName,
              referenceType: 'TRANSACTION',
              referenceId: tx._id,
              readByUserIds: [authContext.userId]
            }
          ],
          { session }
        );

        await AuditLog.create(
          [
            {
              householdId: authContext.householdId,
              action: AUDIT_ACTIONS.DEPOSIT_CREATED,
              actorUserId: authContext.userId,
              actorMemberId: authContext.membershipId,
              actorName: authContext.membership.displayName,
              targetType: 'TRANSACTION',
              targetId: tx._id,
              summary: `Added deposit ${amountText} for ${targetMember.displayName}`,
              afterState: {
                amountPaisa: tx.amountPaisa,
                targetMemberId: String(targetMember._id),
                effectiveDate: tx.effectiveDate
              },
              requestId
            }
          ],
          { session }
        );

        return {
          transaction: tx.toObject(),
          summary,
          notification: notification.toObject(),
          deduplicated: false
        };
      });
    });
  } catch (err) {
    if (err?.code === 11000 && idempotencyKey) {
      const existing = await Transaction.findOne({
        householdId: authContext.householdId,
        idempotencyKey
      }).lean();
      if (existing) {
        return { transaction: existing, deduplicated: true };
      }
    }
    throw err;
  }

  if (committed.deduplicated) {
    return { transaction: committed.transaction, deduplicated: true };
  }

  const txIdStr = String(committed.transaction._id);
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.DEPOSIT_CREATED,
    { transaction: committed.transaction, summary: committed.summary },
    { actorUserId: authContext.userId, eventId: `deposit:${txIdStr}:created` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.DASHBOARD_REFRESH,
    { reason: 'DEPOSIT_CREATED', transactionId: txIdStr },
    { actorUserId: authContext.userId, eventId: `dashboard:deposit:${txIdStr}` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.NOTIFICATION_CREATED,
    { notification: committed.notification },
    { actorUserId: authContext.userId, eventId: committed.notification.eventId }
  );

  return { transaction: committed.transaction, deduplicated: false };
}

/**
 * Any authenticated household member (regardless of negative balance) can record a shared expense.
 * Credits 100% of the expense amount to the selected `Paid By` member (or once to their active Combined Group),
 * splits equally across eligible active members on `effectiveDate`, and preserves an immutable snapshot.
 * `Paid By` is stored separately from `Created By`.
 */
export async function createExpenseTransaction(authContext, payload, idempotencyHeader, requestId = '') {
  const idempotencyKey = payload.idempotencyKey || idempotencyHeader || undefined;

  if (idempotencyKey) {
    const existing = await Transaction.findOne({
      householdId: authContext.householdId,
      idempotencyKey
    }).lean();
    if (existing) {
      return { transaction: existing, deduplicated: true };
    }
  }

  let committed;
  try {
    committed = await withHouseholdFinancialLock(authContext.householdId, async () => {
      if (idempotencyKey) {
        const existingInLock = await Transaction.findOne({
          householdId: authContext.householdId,
          idempotencyKey
        }).lean();
        if (existingInLock) {
          return { transaction: existingInLock, deduplicated: true };
        }
      }

      return runInTransaction(async (session) => {
        const allMembers = await Membership.find({ householdId: authContext.householdId })
          .session(session)
          .lean();

        const paidByMember = allMembers.find((m) => String(m._id) === String(payload.paidByMemberId));
        if (!paidByMember) {
          throw new NotFoundError('Selected Paid By member does not belong to this household');
        }
        if (!isMemberEligibleOnDate(paidByMember, payload.effectiveDate)) {
          throw new ValidationError(
            `Selected Paid By member (${paidByMember.displayName}) was not an eligible active member on ${payload.effectiveDate}.`
          );
        }

        const eligibleMembers = getEligibleMembersForDate(allMembers, payload.effectiveDate);
        if (eligibleMembers.length === 0) {
          throw new ValidationError(
            `No active household members were eligible on ${payload.effectiveDate}. Check member joining dates.`
          );
        }

        const shares = calculateEqualShares(payload.amountPaisa, eligibleMembers);
        const payerCombinedGroupId = paidByMember.activeCombinedGroupId || null;

        const [tx] = await Transaction.create(
          [
            {
              householdId: authContext.householdId,
              type: TRANSACTION_TYPES.EXPENSE,
              status: TRANSACTION_STATUSES.ACTIVE,
              title: payload.title.trim(),
              description: payload.description || '',
              amountPaisa: payload.amountPaisa,
              effectiveDate: payload.effectiveDate,
              yearMonth: payload.effectiveDate.slice(0, 7),
              paidByMemberId: paidByMember._id,
              paidByName: paidByMember.displayName,
              payerCreditPaisa: payload.amountPaisa,
              payerCombinedGroupId,
              createdByUserId: authContext.userId,
              createdByMemberId: authContext.membershipId,
              createdByName: authContext.membership.displayName,
              eligibleMemberIds: eligibleMembers.map((m) => m._id),
              shares,
              idempotencyKey
            }
          ],
          { session }
        );

        const summary = await recalculateHouseholdBalancesInSession(authContext.householdId, session);

        const currency = authContext.household?.currencySymbol || '৳';
        const totalText = formatBdtPaisa(payload.amountPaisa, currency);
        const shareText = formatBdtPaisa(shares[0].sharePaisa, currency);

        const [notification] = await Notification.create(
          [
            {
              householdId: authContext.householdId,
              type: NOTIFICATION_TYPES.EXPENSE_CREATED,
              title: `New Expense: ${tx.title}`,
              message: `${totalText} (${shareText}/member across ${shares.length}) · Paid by ${paidByMember.displayName}.`,
              actorUserId: authContext.userId,
              actorName: authContext.membership.displayName,
              referenceType: 'TRANSACTION',
              referenceId: tx._id,
              readByUserIds: [authContext.userId]
            }
          ],
          { session }
        );

        await AuditLog.create(
          [
            {
              householdId: authContext.householdId,
              action: AUDIT_ACTIONS.EXPENSE_CREATED,
              actorUserId: authContext.userId,
              actorMemberId: authContext.membershipId,
              actorName: authContext.membership.displayName,
              targetType: 'TRANSACTION',
              targetId: tx._id,
              summary: `Recorded expense "${tx.title}" (${totalText}, ${shares.length}-way split, payer credit to ${paidByMember.displayName})`,
              afterState: {
                title: tx.title,
                amountPaisa: tx.amountPaisa,
                payerCreditPaisa: tx.payerCreditPaisa,
                effectiveDate: tx.effectiveDate,
                paidByMemberId: String(paidByMember._id),
                payerCombinedGroupId: payerCombinedGroupId ? String(payerCombinedGroupId) : null,
                eligibleCount: shares.length
              },
              requestId
            }
          ],
          { session }
        );

        return {
          transaction: tx.toObject(),
          summary,
          notification: notification.toObject(),
          deduplicated: false
        };
      });
    });
  } catch (err) {
    if (err?.code === 11000 && idempotencyKey) {
      const existing = await Transaction.findOne({
        householdId: authContext.householdId,
        idempotencyKey
      }).lean();
      if (existing) {
        return { transaction: existing, deduplicated: true };
      }
    }
    throw err;
  }

  if (committed.deduplicated) {
    return { transaction: committed.transaction, deduplicated: true };
  }

  const txIdStr = String(committed.transaction._id);
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.EXPENSE_CREATED,
    { transaction: committed.transaction, summary: committed.summary },
    { actorUserId: authContext.userId, eventId: `expense:${txIdStr}:created` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.DASHBOARD_REFRESH,
    { reason: 'EXPENSE_CREATED', transactionId: txIdStr },
    { actorUserId: authContext.userId, eventId: `dashboard:expense:${txIdStr}` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.NOTIFICATION_CREATED,
    { notification: committed.notification },
    { actorUserId: authContext.userId, eventId: committed.notification.eventId }
  );

  return { transaction: committed.transaction, deduplicated: false };
}

function resolveTransactionSortOrder(sort = 'newest') {
  switch (sort) {
    case 'oldest':
      return { effectiveDate: 1, createdAt: 1 };
    case 'amount_desc':
      return { amountPaisa: -1, effectiveDate: -1, createdAt: -1 };
    case 'amount_asc':
      return { amountPaisa: 1, effectiveDate: -1, createdAt: -1 };
    case 'newest':
    default:
      return { effectiveDate: -1, createdAt: -1 };
  }
}

function compareTransactions(a, b, sort = 'newest') {
  const dateDiff = String(a.effectiveDate || '').localeCompare(String(b.effectiveDate || ''));
  const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;

  if (sort === 'oldest') {
    return dateDiff !== 0 ? dateDiff : timeA - timeB;
  }
  if (sort === 'amount_desc') {
    if (b.amountPaisa !== a.amountPaisa) return b.amountPaisa - a.amountPaisa;
    return dateDiff !== 0 ? -dateDiff : timeB - timeA;
  }
  if (sort === 'amount_asc') {
    if (a.amountPaisa !== b.amountPaisa) return a.amountPaisa - b.amountPaisa;
    return dateDiff !== 0 ? -dateDiff : timeB - timeA;
  }
  return dateDiff !== 0 ? -dateDiff : timeB - timeA;
}

/**
 * Queries household transactions with search, type, status, member, date range / month, sort, and pagination.
 */
export async function listHouseholdTransactions(householdId, query = {}) {
  const {
    page = 1,
    limit = 25,
    search,
    type,
    status,
    memberId,
    combinedGroupId,
    yearMonth,
    startDate,
    endDate,
    sort = 'newest'
  } = query;

  if (startDate && endDate && startDate > endDate) {
    throw new ValidationError('startDate must be on or before endDate');
  }

  const filter = { householdId };
  const andClauses = [];

  if (type) filter.type = type;
  if (status) filter.status = status;
  if (yearMonth) filter.yearMonth = yearMonth;
  if (startDate || endDate) {
    const dateRange = {};
    if (startDate) dateRange.$gte = startDate;
    if (endDate) dateRange.$lte = endDate;
    filter.effectiveDate = mongoose.trusted(dateRange);
  }
  if (memberId) {
    andClauses.push({
      $or: [
        { targetMemberId: memberId },
        { paidByMemberId: memberId },
        { createdByMemberId: memberId },
        { fromMemberId: memberId },
        { toMemberId: memberId },
        { 'shares.memberId': memberId }
      ]
    });
  }
  if (combinedGroupId) {
    const group = await CombinedGroup.findOne({ _id: combinedGroupId, householdId }).lean();
    if (!group) {
      throw new NotFoundError('Combined group not found');
    }
    const memberIdsFilter = mongoose.trusted({ $in: group.memberIds });
    andClauses.push({
      $or: [
        { combinedGroupId: group._id },
        { payerCombinedGroupId: group._id },
        { targetMemberId: memberIdsFilter },
        { paidByMemberId: memberIdsFilter },
        { createdByMemberId: memberIdsFilter },
        { fromMemberId: memberIdsFilter },
        { toMemberId: memberIdsFilter },
        { 'shares.memberId': memberIdsFilter }
      ]
    });
  }
  if (search) {
    const safeRegex = new RegExp(escapeRegex(search), 'i');
    andClauses.push({
      $or: [
        { title: safeRegex },
        { description: safeRegex },
        { paidByName: safeRegex },
        { targetMemberName: safeRegex },
        { createdByName: safeRegex },
        { fromMemberName: safeRegex },
        { toMemberName: safeRegex }
      ]
    });
  }

  if (andClauses.length === 1) {
    filter.$or = andClauses[0].$or;
  } else if (andClauses.length > 1) {
    filter.$and = andClauses;
  }

  const sortOrder = resolveTransactionSortOrder(sort);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Transaction.find(filter).sort(sortOrder).skip(skip).limit(limit).lean(),
    Transaction.countDocuments(filter)
  ]);

  return { items, page, limit, total };
}

/**
 * Returns full immutable transaction details along with backend-computed financial breakdown
 * (distinguishing Admin Deposits, Expense Payer Credits, and Expense Share Deductions)
 * and any related approval requests.
 */
export async function getTransactionDetails(householdId, transactionId, viewerUserId = null) {
  const [transaction, relatedRequests] = await Promise.all([
    Transaction.findOne({ _id: transactionId, householdId }).lean(),
    ApprovalRequest.find({ householdId, transactionId }).sort({ createdAt: -1 }).lean()
  ]);

  if (!transaction) {
    throw new NotFoundError('Transaction not found');
  }

  const isActive = transaction.status === TRANSACTION_STATUSES.ACTIVE;
  let financialBreakdown = null;

  if (transaction.type === TRANSACTION_TYPES.EXPENSE) {
    const payerIdStr = transaction.paidByMemberId ? String(transaction.paidByMemberId) : null;
    let payerGroup = null;
    if (transaction.payerCombinedGroupId) {
      payerGroup = await CombinedGroup.findOne({
        _id: transaction.payerCombinedGroupId,
        householdId
      }).lean();
    } else if (transaction.payerCombinedGroupId === undefined && payerIdStr) {
      payerGroup = await CombinedGroup.findOne({
        householdId,
        status: COMBINED_GROUP_STATUSES.ACTIVE,
        memberIds: transaction.paidByMemberId
      }).lean();
    }

    const memberImpacts = [];
    let payerSeenInShares = false;
    for (const share of transaction.shares || []) {
      const mId = String(share.memberId);
      const isPayer = payerIdStr === mId;
      if (isPayer) payerSeenInShares = true;
      const payerCreditPaisa = isActive && isPayer ? transaction.amountPaisa : 0;
      const sharePaisa = isActive ? share.sharePaisa : 0;
      memberImpacts.push({
        memberId: mId,
        memberName: share.memberName,
        isPayer,
        payerCreditPaisa,
        sharePaisa,
        netImpactPaisa: payerCreditPaisa - sharePaisa
      });
    }
    if (payerIdStr && !payerSeenInShares) {
      const payerCreditPaisa = isActive ? transaction.amountPaisa : 0;
      memberImpacts.unshift({
        memberId: payerIdStr,
        memberName: transaction.paidByName || 'Payer',
        isPayer: true,
        payerCreditPaisa,
        sharePaisa: 0,
        netImpactPaisa: payerCreditPaisa
      });
    }

    financialBreakdown = {
      entryCategory: 'EXPENSE_WITH_PAYER_CREDIT',
      expenseAmountPaisa: transaction.amountPaisa,
      payerCreditPaisa: isActive ? transaction.amountPaisa : 0,
      paidByMemberId: payerIdStr,
      paidByName: transaction.paidByName || '',
      payerCombinedGroupId: payerGroup ? String(payerGroup._id) : null,
      payerCombinedGroupName: payerGroup ? payerGroup.name : null,
      createdByName: transaction.createdByName || '',
      totalExpenseSharesPaisa: isActive
        ? (transaction.shares || []).reduce((sum, s) => sum + s.sharePaisa, 0)
        : 0,
      netHouseholdImpactPaisa: 0,
      memberImpacts
    };
  } else if (transaction.type === TRANSACTION_TYPES.DEPOSIT) {
    financialBreakdown = {
      entryCategory: 'ADMIN_DEPOSIT',
      adminDepositPaisa: isActive ? transaction.amountPaisa : 0,
      payerCreditPaisa: 0,
      totalExpenseSharesPaisa: 0,
      netHouseholdImpactPaisa: isActive ? transaction.amountPaisa : 0,
      memberImpacts: []
    };
  } else if (transaction.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
    financialBreakdown = {
      entryCategory: 'SETTLEMENT_TRANSFER',
      transferAmountPaisa: isActive ? transaction.amountPaisa : 0,
      payerCreditPaisa: 0,
      totalExpenseSharesPaisa: 0,
      netHouseholdImpactPaisa: 0,
      memberImpacts: []
    };
  }

  const enrichedRequests = viewerUserId
    ? relatedRequests.map((reqDoc) => ({
        ...reqDoc,
        viewerEligibility: evaluateApprovalEligibility(reqDoc, viewerUserId)
      }))
    : relatedRequests;

  return {
    transaction: {
      ...transaction,
      payerCreditPaisa:
        transaction.type === TRANSACTION_TYPES.EXPENSE
          ? transaction.payerCreditPaisa ?? transaction.amountPaisa
          : 0,
      financialBreakdown
    },
    financialBreakdown,
    approvalRequests: enrichedRequests
  };
}

/**
 * Builds the Main Household Dashboard payload strictly from backend financial calculations.
 * Provides total balance, deposits, expenses, active member count, monthly carry-forward summary,
 * member-wise current balances, recent transactions, expense trends, deposit history, and reconciliation.
 * Never exposes restricted household fields (e.g., inviteCode) or private user credentials.
 */
export async function getMainHouseholdDashboard(authContext, query = {}) {
  const householdId = authContext.householdId;
  const selectedMonth = query.yearMonth || getCurrentYearMonth();
  const trendMonths = Number.isInteger(query.trendMonths) ? query.trendMonths : 6;

  const [members, activeCombinedGroups, allTransactions, pendingRequestsCount, unreadNotificationsCount] =
    await Promise.all([
      Membership.find({ householdId }).sort({ isActive: -1, displayName: 1 }).lean(),
      CombinedGroup.find({ householdId, status: COMBINED_GROUP_STATUSES.ACTIVE })
        .sort({ combinedAt: -1 })
        .lean(),
      Transaction.find({ householdId }).sort({ effectiveDate: -1, createdAt: -1 }).lean(),
      ApprovalRequest.countDocuments({ householdId, status: REQUEST_STATUSES.PENDING }),
      safeCountUnreadNotifications(householdId, authContext.userId)
    ]);

  const sortedTransactions = [...allTransactions].sort((a, b) => compareTransactions(a, b, 'newest'));
  const financialSummary = computeBalancesFromLedger(members, sortedTransactions);
  const monthlyTrends = computeMonthlyTrendSeries(sortedTransactions, selectedMonth, trendMonths);
  const currentMonthReport = computeMonthlyCarryForwardReport(selectedMonth, members, sortedTransactions);

  const combinedGroups = activeCombinedGroups.map((group) =>
    buildCombinedGroupFinancialSummary(group, financialSummary.memberSummaries)
  );
  const groupedMemberIdSet = new Set(combinedGroups.flatMap((g) => g.memberIds));
  const displayBalances = [
    ...combinedGroups.map((group) => ({
      entityType: 'COMBINED_GROUP',
      id: group.id,
      name: group.name,
      memberCount: group.memberCount,
      memberIds: group.memberIds,
      members: group.members,
      totalDepositsPaisa: group.totalDepositsPaisa,
      totalExpensePayerCreditPaisa: group.totalExpensePayerCreditPaisa,
      totalExpenseSharePaisa: group.totalExpenseSharePaisa,
      netSettlementTransferPaisa: group.netSettlementTransferPaisa,
      currentBalancePaisa: group.currentBalancePaisa
    })),
    ...financialSummary.memberSummaries
      .filter((m) => !groupedMemberIdSet.has(m.memberId))
      .map((member) => ({
        entityType: 'MEMBER',
        id: member.memberId,
        name: member.displayName,
        memberCount: 1,
        memberIds: [member.memberId],
        isActive: member.isActive,
        role: member.role,
        avatarColorIndex: member.avatarColorIndex,
        totalDepositsPaisa: member.totalDepositsPaisa,
        totalExpensePayerCreditPaisa: member.totalExpensePayerCreditPaisa,
        totalExpenseSharePaisa: member.totalExpenseSharePaisa,
        netSettlementTransferPaisa: member.netSettlementTransferPaisa,
        currentBalancePaisa: member.currentBalancePaisa
      }))
  ];

  const viewerMembershipId = authContext.membershipId ? String(authContext.membershipId) : null;
  let viewerBalance = null;
  if (viewerMembershipId) {
    const viewerGroupEntry = displayBalances.find(
      (entry) =>
        entry.entityType === 'COMBINED_GROUP' &&
        Array.isArray(entry.memberIds) &&
        entry.memberIds.includes(viewerMembershipId)
    );
    if (viewerGroupEntry) {
      viewerBalance = {
        ...viewerGroupEntry,
        isCombined: true,
        viewerMembershipId
      };
    } else {
      const viewerMemberEntry = displayBalances.find(
        (entry) => entry.entityType === 'MEMBER' && entry.id === viewerMembershipId
      );
      if (viewerMemberEntry) {
        viewerBalance = {
          ...viewerMemberEntry,
          isCombined: false,
          viewerMembershipId
        };
      } else {
        const viewerSummary = financialSummary.memberSummaries.find(
          (m) => m.memberId === viewerMembershipId
        );
        if (viewerSummary) {
          viewerBalance = {
            entityType: 'MEMBER',
            id: viewerSummary.memberId,
            name: viewerSummary.displayName,
            memberCount: 1,
            memberIds: [viewerSummary.memberId],
            isActive: viewerSummary.isActive,
            role: viewerSummary.role,
            avatarColorIndex: viewerSummary.avatarColorIndex,
            totalDepositsPaisa: viewerSummary.totalDepositsPaisa,
            totalExpensePayerCreditPaisa: viewerSummary.totalExpensePayerCreditPaisa,
            totalExpenseSharePaisa: viewerSummary.totalExpenseSharePaisa,
            netSettlementTransferPaisa: viewerSummary.netSettlementTransferPaisa,
            currentBalancePaisa: viewerSummary.currentBalancePaisa,
            isCombined: false,
            viewerMembershipId
          };
        }
      }
    }
  }

  const depositHistory = sortedTransactions
    .filter((tx) => tx.type === TRANSACTION_TYPES.DEPOSIT && tx.status === TRANSACTION_STATUSES.ACTIVE)
    .slice(0, 15)
    .map((tx) => ({
      id: String(tx._id),
      title: tx.title,
      description: tx.description || '',
      amountPaisa: tx.amountPaisa,
      effectiveDate: tx.effectiveDate,
      yearMonth: tx.yearMonth || tx.effectiveDate.slice(0, 7),
      targetMemberId: tx.targetMemberId ? String(tx.targetMemberId) : null,
      targetMemberName: tx.targetMemberName || '',
      createdByName: tx.createdByName || '',
      createdAt: tx.createdAt || null
    }));

  const netDepositsMinusExpensesPaisa =
    financialSummary.totalDepositsPaisa - financialSummary.totalExpensesPaisa;
  const expenseNetImpactPaisa =
    financialSummary.totalExpensePayerCreditsPaisa - financialSummary.totalExpensesPaisa;
  const expectedHouseholdBalancePaisa =
    financialSummary.totalDepositsPaisa + expenseNetImpactPaisa;

  return {
    household: {
      id: String(authContext.household._id),
      name: authContext.household.name,
      currencyCode: authContext.household.currencyCode,
      currencySymbol: authContext.household.currencySymbol
    },
    generatedAt: new Date().toISOString(),
    timezone: 'UTC',
    selectedMonth,
    financialSummary,
    combinedGroups,
    displayBalances,
    viewerBalance,
    reconciliation: {
      isBalanced:
        financialSummary.totalHouseholdBalancePaisa === expectedHouseholdBalancePaisa &&
        expenseNetImpactPaisa === 0,
      totalMemberBalanceSumPaisa: financialSummary.totalHouseholdBalancePaisa,
      expectedHouseholdBalancePaisa,
      totalDepositsPaisa: financialSummary.totalDepositsPaisa,
      totalExpensePayerCreditsPaisa: financialSummary.totalExpensePayerCreditsPaisa,
      totalExpensesPaisa: financialSummary.totalExpensesPaisa,
      expenseNetImpactPaisa,
      netDepositsMinusExpensesPaisa
    },
    currentMonthReport,
    monthlyTrends,
    expenseTrends: monthlyTrends,
    depositHistory,
    pendingRequestsCount,
    unreadNotificationsCount,
    recentTransactions: sortedTransactions.slice(0, 10)
  };
}

/**
 * Builds an Individual Member Dashboard payload (accessible to all authorized members of the same household).
 * Computes all balances from the full household ledger so inactive members and historical expenses
 * remain 100% accurate and reconciled, while exposing only permitted household financial activity.
 */
export async function getIndividualMemberDashboard(householdId, memberId, optionsOrMonth = {}) {
  const opts =
    typeof optionsOrMonth === 'string'
      ? { yearMonth: optionsOrMonth }
      : optionsOrMonth || {};

  const selectedMonth = opts.yearMonth || getCurrentYearMonth();
  const { startDate, endDate, type, sort = 'newest' } = opts;

  if (startDate && endDate && startDate > endDate) {
    throw new ValidationError('startDate must be on or before endDate');
  }

  const [members, activeCombinedGroup, allTransactions, pendingApprovals] = await Promise.all([
    Membership.find({ householdId }).lean(),
    CombinedGroup.findOne({
      householdId,
      status: COMBINED_GROUP_STATUSES.ACTIVE,
      memberIds: memberId
    }).lean(),
    Transaction.find({ householdId }).sort({ effectiveDate: -1, createdAt: -1 }).lean(),
    ApprovalRequest.find({ householdId, status: REQUEST_STATUSES.PENDING }).lean()
  ]);

  const target = members.find((m) => String(m._id) === String(memberId));
  if (!target) {
    throw new NotFoundError('Household member not found');
  }

  const targetIdStr = String(memberId);
  const householdSummary = computeBalancesFromLedger(members, allTransactions);
  const memberSummary = householdSummary.memberSummaries.find((s) => s.memberId === targetIdStr);
  const monthlyReport = computeMonthlyCarryForwardReport(selectedMonth, members, allTransactions);
  const monthlyStatement = monthlyReport.memberStatements.find((s) => s.memberId === targetIdStr);
  const combinedGroupSummary = activeCombinedGroup
    ? buildCombinedGroupFinancialSummary(activeCombinedGroup, householdSummary.memberSummaries)
    : null;

  const memberTransactionsAll = allTransactions
    .filter((tx) => {
      if (tx.type === TRANSACTION_TYPES.DEPOSIT) {
        return String(tx.targetMemberId) === targetIdStr;
      }
      if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
        return (
          String(tx.fromMemberId) === targetIdStr || String(tx.toMemberId) === targetIdStr
        );
      }
      return (
        String(tx.paidByMemberId) === targetIdStr ||
        (tx.shares || []).some((s) => String(s.memberId) === targetIdStr)
      );
    })
    .map((tx) => {
      const isActive = tx.status === TRANSACTION_STATUSES.ACTIVE;
      if (tx.type === TRANSACTION_TYPES.DEPOSIT) {
        return {
          ...tx,
          memberImpact: {
            entryCategory: 'ADMIN_DEPOSIT',
            roleInTransaction: 'DEPOSIT_RECIPIENT',
            payerCreditPaisa: 0,
            sharePaisa: 0,
            signedImpactPaisa: isActive ? tx.amountPaisa : 0
          }
        };
      }
      if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
        const isRecipient = String(tx.toMemberId) === targetIdStr;
        return {
          ...tx,
          memberImpact: {
            entryCategory: 'SETTLEMENT_TRANSFER',
            roleInTransaction: 'GROUP_UNCOMBINE_SETTLEMENT',
            payerCreditPaisa: 0,
            sharePaisa: 0,
            signedImpactPaisa: isActive ? (isRecipient ? tx.amountPaisa : -tx.amountPaisa) : 0
          }
        };
      }
      const shareEntry = (tx.shares || []).find((s) => String(s.memberId) === targetIdStr);
      const sharePaisa = shareEntry ? shareEntry.sharePaisa : 0;
      const paidByMember = String(tx.paidByMemberId) === targetIdStr;
      const payerCreditPaisa = paidByMember && isActive ? tx.amountPaisa : 0;
      const activeSharePaisa = isActive ? sharePaisa : 0;
      const entryCategory = paidByMember
        ? shareEntry
          ? 'EXPENSE_PAYER_CREDIT_AND_SHARE'
          : 'EXPENSE_PAYER_CREDIT'
        : 'EXPENSE_SHARE_DEDUCTION';
      return {
        ...tx,
        memberImpact: {
          entryCategory,
          roleInTransaction: shareEntry ? 'SHARED_EXPENSE' : paidByMember ? 'PAID_BY_ONLY' : 'OTHER',
          paidByThisMember: paidByMember,
          payerCreditPaisa,
          sharePaisa,
          signedImpactPaisa: isActive ? payerCreditPaisa - activeSharePaisa : 0
        }
      };
    });

  let depositCount = 0;
  let expenseShareCount = 0;
  let paidByCount = 0;
  let totalPaidOutOfPocketPaisa = 0;

  for (const tx of memberTransactionsAll) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;
    if (tx.type === TRANSACTION_TYPES.DEPOSIT) {
      depositCount += 1;
    } else if (tx.type === TRANSACTION_TYPES.EXPENSE) {
      if (tx.memberImpact.sharePaisa > 0) expenseShareCount += 1;
      if (tx.memberImpact.paidByThisMember) {
        paidByCount += 1;
        totalPaidOutOfPocketPaisa += tx.amountPaisa;
      }
    }
  }

  const memberTxIdSet = new Set(memberTransactionsAll.map((tx) => String(tx._id)));
  const pendingApprovalRequestsCount = pendingApprovals.filter(
    (reqDoc) =>
      String(reqDoc.requesterMemberId) === targetIdStr ||
      memberTxIdSet.has(String(reqDoc.transactionId))
  ).length;

  const filteredTransactions = memberTransactionsAll
    .filter((tx) => {
      if (type && tx.type !== type) return false;
      if (startDate && tx.effectiveDate < startDate) return false;
      if (endDate && tx.effectiveDate > endDate) return false;
      return true;
    })
    .sort((a, b) => compareTransactions(a, b, sort));

  const sortedNewest = [...memberTransactionsAll].sort((a, b) => compareTransactions(a, b, 'newest'));

  return {
    generatedAt: new Date().toISOString(),
    timezone: 'UTC',
    memberName: memberSummary.displayName,
    memberSummary,
    isCombined: Boolean(combinedGroupSummary),
    combinedDashboardOnly: Boolean(combinedGroupSummary),
    redirectToCombinedGroupId: combinedGroupSummary ? combinedGroupSummary.id : null,
    activeCombinedGroup: combinedGroupSummary,
    selectedMonth,
    monthlyStatement,
    relevantActivity: {
      depositCount,
      expenseShareCount,
      paidByCount,
      totalPaidOutOfPocketPaisa,
      totalExpensePayerCreditPaisa: totalPaidOutOfPocketPaisa,
      pendingApprovalRequestsCount,
      recentDeposits: sortedNewest
        .filter((tx) => tx.type === TRANSACTION_TYPES.DEPOSIT && tx.status === TRANSACTION_STATUSES.ACTIVE)
        .slice(0, 5),
      recentExpenses: sortedNewest
        .filter((tx) => tx.type === TRANSACTION_TYPES.EXPENSE && tx.status === TRANSACTION_STATUSES.ACTIVE)
        .slice(0, 5)
    },
    transactions: filteredTransactions
  };
}

/**
 * Builds the Monthly Financial Summary with Opening/Closing Carry-Forward and 6-month trend.
 */
export async function getMonthlyFinancialSummary(householdId, yearMonth = getCurrentYearMonth()) {
  const [members, allTransactions] = await Promise.all([
    Membership.find({ householdId }).sort({ displayName: 1 }).lean(),
    Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).lean()
  ]);

  const report = computeMonthlyCarryForwardReport(yearMonth, members, allTransactions);
  const trends = computeMonthlyTrendSeries(allTransactions, yearMonth, 6);

  return {
    generatedAt: new Date().toISOString(),
    timezone: 'UTC',
    report,
    trends
  };
}
