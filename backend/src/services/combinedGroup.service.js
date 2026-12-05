import mongoose from 'mongoose';
import { runInTransaction } from '../config/database.js';
import {
  AUDIT_ACTIONS,
  AuditLog,
  COMBINED_GROUP_STATUSES,
  CombinedGroup,
  Membership,
  NOTIFICATION_TYPES,
  Notification,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction
} from '../models/index.js';
import {
  buildCombinedGroupFinancialSummary,
  computeBalancesFromLedger,
  computeMonthlyCarryForwardReport,
  formatBdtPaisa,
  recalculateHouseholdBalancesInSession,
  splitCombinedBalanceDeterministically,
  withHouseholdFinancialLock
} from './financialEngine.service.js';
import { SOCKET_EVENTS } from '../socket/socketEvents.js';
import { emitHouseholdEvent } from '../socket/socketManager.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/AppError.js';

function getTodayUtcDate() {
  return new Date().toISOString().slice(0, 10);
}

function getCurrentYearMonth() {
  return new Date().toISOString().slice(0, 7);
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

function computeUncombinePlan(group, memberSummaries) {
  const summary = buildCombinedGroupFinancialSummary(group, memberSummaries);
  const memberById = new Map(summary.members.map((m) => [String(m.memberId), m]));
  const targets = splitCombinedBalanceDeterministically(summary.currentBalancePaisa, summary.memberIds);

  const firstId = targets[0].memberId;
  const secondId = targets[1].memberId;
  const firstMember = memberById.get(firstId);
  const secondMember = memberById.get(secondId);

  const firstBefore = firstMember?.currentBalancePaisa ?? 0;
  const secondBefore = secondMember?.currentBalancePaisa ?? 0;
  const firstTarget = targets[0].targetBalancePaisa;
  const secondTarget = targets[1].targetBalancePaisa;

  const deltaFirst = firstTarget - firstBefore; // deltaSecond === -deltaFirst
  const transferAmountPaisa = Math.abs(deltaFirst);

  let fromMember = null;
  let toMember = null;
  if (deltaFirst > 0) {
    fromMember = secondMember;
    toMember = firstMember;
  } else if (deltaFirst < 0) {
    fromMember = firstMember;
    toMember = secondMember;
  }

  return {
    groupSummary: summary,
    combinedBalancePaisa: summary.currentBalancePaisa,
    beforeBalances: [
      {
        memberId: firstId,
        displayName: firstMember?.displayName || 'Member',
        balancePaisa: firstBefore
      },
      {
        memberId: secondId,
        displayName: secondMember?.displayName || 'Member',
        balancePaisa: secondBefore
      }
    ],
    afterBalances: [
      {
        memberId: firstId,
        displayName: firstMember?.displayName || 'Member',
        balancePaisa: firstTarget
      },
      {
        memberId: secondId,
        displayName: secondMember?.displayName || 'Member',
        balancePaisa: secondTarget
      }
    ],
    transferAmountPaisa,
    fromMemberId: fromMember ? String(fromMember.memberId) : null,
    fromMemberName: fromMember?.displayName || '',
    toMemberId: toMember ? String(toMember.memberId) : null,
    toMemberName: toMember?.displayName || ''
  };
}

/**
 * Lists combined groups for a household enriched with live backend-computed financial totals.
 */
export async function listCombinedGroups(householdId, { status = 'ACTIVE' } = {}) {
  const filter = { householdId };
  if (status && status !== 'ALL') {
    filter.status = status;
  }

  const [groups, members, activeTransactions] = await Promise.all([
    CombinedGroup.find(filter).sort({ status: 1, combinedAt: -1 }).lean(),
    Membership.find({ householdId }).lean(),
    Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).lean()
  ]);

  const ledger = computeBalancesFromLedger(members, activeTransactions);

  return groups.map((group) => buildCombinedGroupFinancialSummary(group, ledger.memberSummaries));
}

/**
 * Returns a single combined group with live backend-computed financial totals.
 */
export async function getCombinedGroupById(householdId, groupId) {
  const [group, members, activeTransactions] = await Promise.all([
    CombinedGroup.findOne({ _id: groupId, householdId }).lean(),
    Membership.find({ householdId }).lean(),
    Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).lean()
  ]);

  if (!group) {
    throw new NotFoundError('Combined group not found');
  }

  const ledger = computeBalancesFromLedger(members, activeTransactions);
  return buildCombinedGroupFinancialSummary(group, ledger.memberSummaries);
}

/**
 * Admin-only: combines two active, ungrouped household members into one Combined Group.
 * Both members keep their individual login accounts and count as 2 separate shares in expenses.
 */
export async function createCombinedGroup(authContext, payload, requestId = '') {
  const householdId = authContext.householdId;
  const rawMemberIds = (payload.memberIds || []).map(String);

  if (rawMemberIds.length !== 2) {
    throw new ValidationError('Exactly two members must be selected to create a Combined Group');
  }
  if (rawMemberIds[0] === rawMemberIds[1]) {
    throw new ValidationError('Cannot combine a member with themselves');
  }

  const canonicalIds = [...rawMemberIds].sort((a, b) => a.localeCompare(b));
  const combinedDate = getTodayUtcDate();

  let committed;
  try {
    committed = await withHouseholdFinancialLock(householdId, () =>
      runInTransaction(async (session) => {
        const selectedMembers = await Membership.find({
          _id: mongoose.trusted({ $in: canonicalIds }),
          householdId
        })
          .session(session)
          .lean();

        if (selectedMembers.length !== 2) {
          throw new NotFoundError('Both selected members must belong to this household');
        }

        const orderedMembers = canonicalIds.map((id) =>
          selectedMembers.find((m) => String(m._id) === id)
        );

        for (const member of orderedMembers) {
          if (!member.isActive) {
            throw new ValidationError(
              `Cannot combine inactive member "${member.displayName}". Only active members can be combined.`
            );
          }
          if (member.activeCombinedGroupId) {
            throw new ConflictError(
              `Member "${member.displayName}" already belongs to an active Combined Group`
            );
          }
        }

        const overlappingGroup = await CombinedGroup.findOne({
          householdId,
          status: COMBINED_GROUP_STATUSES.ACTIVE,
          memberIds: mongoose.trusted({ $in: canonicalIds })
        })
          .session(session)
          .lean();

        if (overlappingGroup) {
          throw new ConflictError('One or both selected members already belong to an active Combined Group');
        }

        const defaultName = `${orderedMembers[0].displayName} & ${orderedMembers[1].displayName}`;
        const groupName = payload.name?.trim() ? payload.name.trim() : defaultName;

        const [createdGroup] = await CombinedGroup.create(
          [
            {
              householdId,
              name: groupName,
              status: COMBINED_GROUP_STATUSES.ACTIVE,
              memberIds: orderedMembers.map((m) => m._id),
              membersSnapshot: orderedMembers.map((m) => ({
                memberId: m._id,
                userId: m.userId,
                displayName: m.displayName
              })),
              combinedAt: new Date(),
              combinedDate,
              combinedByUserId: authContext.userId,
              combinedByName: authContext.membership.displayName
            }
          ],
          { session }
        );

        await Membership.updateMany(
          { _id: mongoose.trusted({ $in: orderedMembers.map((m) => m._id) }), householdId },
          { $set: { activeCombinedGroupId: createdGroup._id } },
          { session }
        );

        const [allMembers, activeTransactions] = await Promise.all([
          Membership.find({ householdId }).session(session).lean(),
          Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).session(session).lean()
        ]);
        const ledger = computeBalancesFromLedger(allMembers, activeTransactions);
        const groupSummary = buildCombinedGroupFinancialSummary(createdGroup.toObject(), ledger.memberSummaries);

        const currency = authContext.household?.currencySymbol || '৳';
        const combinedBalanceText = formatBdtPaisa(groupSummary.currentBalancePaisa, currency);

        const [notification] = await Notification.create(
          [
            {
              householdId,
              type: NOTIFICATION_TYPES.MEMBERS_COMBINED,
              title: 'Members Combined',
              message: `${authContext.membership.displayName} combined ${orderedMembers[0].displayName} & ${orderedMembers[1].displayName} (Combined balance: ${combinedBalanceText}).`,
              actorUserId: authContext.userId,
              actorName: authContext.membership.displayName,
              referenceType: 'COMBINED_GROUP',
              referenceId: createdGroup._id,
              readByUserIds: [authContext.userId]
            }
          ],
          { session }
        );

        await AuditLog.create(
          [
            {
              householdId,
              action: AUDIT_ACTIONS.MEMBERS_COMBINED,
              actorUserId: authContext.userId,
              actorMemberId: authContext.membershipId,
              actorName: authContext.membership.displayName,
              targetType: 'COMBINED_GROUP',
              targetId: createdGroup._id,
              summary: `Combined ${orderedMembers[0].displayName} and ${orderedMembers[1].displayName} into "${groupName}"`,
              afterState: {
                combinedGroupId: String(createdGroup._id),
                name: groupName,
                memberIds: canonicalIds,
                combinedBalancePaisa: groupSummary.currentBalancePaisa
              },
              requestId
            }
          ],
          { session }
        );

        return {
          group: groupSummary,
          notification: notification.toObject()
        };
      })
    );
  } catch (err) {
    if (err?.code === 11000) {
      throw new ConflictError('One or both selected members already belong to an active Combined Group');
    }
    throw err;
  }

  const groupIdStr = String(committed.group.id);
  emitHouseholdEvent(
    householdId,
    SOCKET_EVENTS.COMBINED_GROUP_CREATED,
    { combinedGroup: committed.group },
    { actorUserId: authContext.userId, eventId: `combined_group:${groupIdStr}:created` }
  );
  emitHouseholdEvent(
    householdId,
    SOCKET_EVENTS.DASHBOARD_REFRESH,
    { reason: 'MEMBERS_COMBINED', combinedGroupId: groupIdStr },
    { actorUserId: authContext.userId, eventId: `dashboard:combine:${groupIdStr}` }
  );
  emitHouseholdEvent(
    householdId,
    SOCKET_EVENTS.NOTIFICATION_CREATED,
    { notification: committed.notification },
    { actorUserId: authContext.userId, eventId: committed.notification.eventId }
  );

  return committed.group;
}

/**
 * Admin-only read-only preview of the exact 50/50 balance split before uncombining.
 */
export async function getUncombinePreview(householdId, groupId) {
  const [group, members, activeTransactions] = await Promise.all([
    CombinedGroup.findOne({ _id: groupId, householdId }).lean(),
    Membership.find({ householdId }).lean(),
    Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).lean()
  ]);

  if (!group) {
    throw new NotFoundError('Combined group not found');
  }
  if (group.status !== COMBINED_GROUP_STATUSES.ACTIVE) {
    throw new ConflictError('This combined group has already been uncombined');
  }

  const ledger = computeBalancesFromLedger(members, activeTransactions);
  const plan = computeUncombinePlan(group, ledger.memberSummaries);

  return {
    groupId: String(group._id),
    groupName: group.name,
    combinedBalancePaisa: plan.combinedBalancePaisa,
    beforeBalances: plan.beforeBalances,
    afterBalances: plan.afterBalances,
    transferAmountPaisa: plan.transferAmountPaisa,
    fromMemberId: plan.fromMemberId,
    fromMemberName: plan.fromMemberName,
    toMemberId: plan.toMemberId,
    toMemberName: plan.toMemberName
  };
}

/**
 * Admin-only: atomically uncombines an ACTIVE Combined Group.
 * Divides the group's current combined balance equally (positive, zero, or negative) using
 * deterministic paisa remainder allocation via a single zero-sum BALANCE_TRANSFER settlement
 * record so zero money is duplicated or lost and all historical transactions stay intact.
 */
export async function uncombineCombinedGroup(authContext, groupId, requestId = '') {
  const householdId = authContext.householdId;
  const uncombinedDate = getTodayUtcDate();

  const committed = await withHouseholdFinancialLock(householdId, () =>
    runInTransaction(async (session) => {
      const group = await CombinedGroup.findOne({
        _id: groupId,
        householdId
      }).session(session);

      if (!group) {
        throw new NotFoundError('Combined group not found');
      }
      if (group.status !== COMBINED_GROUP_STATUSES.ACTIVE) {
        throw new ConflictError('This combined group has already been uncombined');
      }

      const [allMembers, activeTransactions] = await Promise.all([
        Membership.find({ householdId }).session(session).lean(),
        Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).session(session).lean()
      ]);

      const ledgerBefore = computeBalancesFromLedger(allMembers, activeTransactions);
      const plan = computeUncombinePlan(group.toObject(), ledgerBefore.memberSummaries);

      let settlementTx = null;
      if (plan.transferAmountPaisa > 0 && plan.fromMemberId && plan.toMemberId) {
        const [createdTx] = await Transaction.create(
          [
            {
              householdId,
              type: TRANSACTION_TYPES.BALANCE_TRANSFER,
              status: TRANSACTION_STATUSES.ACTIVE,
              title: `Uncombine Settlement: ${group.name}`,
              description: `Equal 50/50 balance split on uncombining "${group.name}" (${plan.fromMemberName} → ${plan.toMemberName}).`,
              amountPaisa: plan.transferAmountPaisa,
              effectiveDate: uncombinedDate,
              yearMonth: uncombinedDate.slice(0, 7),
              fromMemberId: plan.fromMemberId,
              fromMemberName: plan.fromMemberName,
              toMemberId: plan.toMemberId,
              toMemberName: plan.toMemberName,
              combinedGroupId: group._id,
              createdByUserId: authContext.userId,
              createdByMemberId: authContext.membershipId,
              createdByName: authContext.membership.displayName
            }
          ],
          { session }
        );
        settlementTx = createdTx.toObject();
      }

      const settlementRecord = {
        combinedBalancePaisa: plan.combinedBalancePaisa,
        beforeBalances: plan.beforeBalances,
        afterBalances: plan.afterBalances,
        transferAmountPaisa: plan.transferAmountPaisa,
        fromMemberId: plan.fromMemberId,
        toMemberId: plan.toMemberId,
        settlementTransactionId: settlementTx ? settlementTx._id : null
      };

      group.status = COMBINED_GROUP_STATUSES.UNCOMBINED;
      group.uncombinedAt = new Date();
      group.uncombinedDate = uncombinedDate;
      group.uncombinedByUserId = authContext.userId;
      group.uncombinedByName = authContext.membership.displayName;
      group.uncombineSettlement = settlementRecord;
      await group.save({ session });

      await Membership.updateMany(
        { _id: mongoose.trusted({ $in: group.memberIds }), householdId },
        { $set: { activeCombinedGroupId: null } },
        { session }
      );

      const summaryAfter = await recalculateHouseholdBalancesInSession(householdId, session);
      const groupSummaryAfter = buildCombinedGroupFinancialSummary(
        group.toObject(),
        summaryAfter.memberSummaries
      );

      const currency = authContext.household?.currencySymbol || '৳';
      const splitSummaryText = `${plan.afterBalances[0].displayName}: ${formatBdtPaisa(
        plan.afterBalances[0].balancePaisa,
        currency
      )}, ${plan.afterBalances[1].displayName}: ${formatBdtPaisa(
        plan.afterBalances[1].balancePaisa,
        currency
      )}`;

      const [notification] = await Notification.create(
        [
          {
            householdId,
            type: NOTIFICATION_TYPES.MEMBERS_UNCOMBINED,
            title: 'Combined Group Uncombined',
            message: `${authContext.membership.displayName} uncombined "${group.name}". Split balances — ${splitSummaryText}.`,
            actorUserId: authContext.userId,
            actorName: authContext.membership.displayName,
            referenceType: 'COMBINED_GROUP',
            referenceId: group._id,
            readByUserIds: [authContext.userId]
          }
        ],
        { session }
      );

      await AuditLog.create(
        [
          {
            householdId,
            action: AUDIT_ACTIONS.MEMBERS_UNCOMBINED,
            actorUserId: authContext.userId,
            actorMemberId: authContext.membershipId,
            actorName: authContext.membership.displayName,
            targetType: 'COMBINED_GROUP',
            targetId: group._id,
            summary: `Uncombined "${group.name}" (50/50 split of ${formatBdtPaisa(
              plan.combinedBalancePaisa,
              currency
            )})`,
            beforeState: {
              status: COMBINED_GROUP_STATUSES.ACTIVE,
              combinedBalancePaisa: plan.combinedBalancePaisa,
              beforeBalances: plan.beforeBalances
            },
            afterState: {
              status: COMBINED_GROUP_STATUSES.UNCOMBINED,
              afterBalances: plan.afterBalances,
              transferAmountPaisa: plan.transferAmountPaisa,
              settlementTransactionId: settlementTx ? String(settlementTx._id) : null
            },
            requestId
          }
        ],
        { session }
      );

      return {
        group: groupSummaryAfter,
        settlementTransaction: settlementTx,
        householdSummary: summaryAfter,
        notification: notification.toObject()
      };
    })
  );

  const groupIdStr = String(committed.group.id);
  emitHouseholdEvent(
    householdId,
    SOCKET_EVENTS.COMBINED_GROUP_UNCOMBINED,
    {
      combinedGroup: committed.group,
      settlementTransaction: committed.settlementTransaction,
      summary: committed.householdSummary
    },
    { actorUserId: authContext.userId, eventId: `combined_group:${groupIdStr}:uncombined` }
  );
  emitHouseholdEvent(
    householdId,
    SOCKET_EVENTS.DASHBOARD_REFRESH,
    { reason: 'MEMBERS_UNCOMBINED', combinedGroupId: groupIdStr },
    { actorUserId: authContext.userId, eventId: `dashboard:uncombine:${groupIdStr}` }
  );
  emitHouseholdEvent(
    householdId,
    SOCKET_EVENTS.NOTIFICATION_CREATED,
    { notification: committed.notification },
    { actorUserId: authContext.userId, eventId: committed.notification.eventId }
  );

  return {
    combinedGroup: committed.group,
    settlementTransaction: committed.settlementTransaction,
    householdSummary: committed.householdSummary
  };
}

/**
 * Builds the Combined Group Dashboard & unified transaction history (shared household visibility).
 * Preserves original transaction creators, payers, and individual share attribution with zero duplication.
 */
export async function getCombinedGroupDashboard(householdId, groupId, options = {}) {
  const selectedMonth = options.yearMonth || getCurrentYearMonth();
  const { startDate, endDate, type, sort = 'newest' } = options;

  if (startDate && endDate && startDate > endDate) {
    throw new ValidationError('startDate must be on or before endDate');
  }

  const [group, members, allTransactions] = await Promise.all([
    CombinedGroup.findOne({ _id: groupId, householdId }).lean(),
    Membership.find({ householdId }).lean(),
    Transaction.find({ householdId }).sort({ effectiveDate: -1, createdAt: -1 }).lean()
  ]);

  if (!group) {
    throw new NotFoundError('Combined group not found');
  }

  const groupMemberIdSet = new Set((group.memberIds || []).map(String));
  const householdSummary = computeBalancesFromLedger(members, allTransactions);
  const groupSummary = buildCombinedGroupFinancialSummary(group, householdSummary.memberSummaries);
  const monthlyReport = computeMonthlyCarryForwardReport(selectedMonth, members, allTransactions);

  const memberMonthlyStatements = monthlyReport.memberStatements.filter((s) =>
    groupMemberIdSet.has(String(s.memberId))
  );
  const monthlyStatement = {
    yearMonth: selectedMonth,
    openingBalancePaisa: memberMonthlyStatements.reduce((s, m) => s + m.openingBalancePaisa, 0),
    monthlyDepositsPaisa: memberMonthlyStatements.reduce((s, m) => s + m.monthlyDepositsPaisa, 0),
    monthlyExpensePayerCreditPaisa: memberMonthlyStatements.reduce(
      (s, m) => s + (m.monthlyExpensePayerCreditPaisa || 0),
      0
    ),
    monthlyExpenseSharePaisa: memberMonthlyStatements.reduce(
      (s, m) => s + m.monthlyExpenseSharePaisa,
      0
    ),
    monthlyNetTransfersPaisa: memberMonthlyStatements.reduce(
      (s, m) => s + (m.monthlyNetTransfersPaisa || 0),
      0
    ),
    closingBalancePaisa: memberMonthlyStatements.reduce((s, m) => s + m.closingBalancePaisa, 0),
    memberStatements: memberMonthlyStatements
  };

  // Deduplicated unified transaction history for both members, keeping original Created By & Paid By intact
  const unifiedTransactions = allTransactions
    .filter((tx) => {
      if (tx.type === TRANSACTION_TYPES.DEPOSIT) {
        return groupMemberIdSet.has(String(tx.targetMemberId));
      }
      if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
        return (
          String(tx.combinedGroupId) === String(group._id) ||
          groupMemberIdSet.has(String(tx.fromMemberId)) ||
          groupMemberIdSet.has(String(tx.toMemberId))
        );
      }
      return (
        groupMemberIdSet.has(String(tx.paidByMemberId)) ||
        groupMemberIdSet.has(String(tx.createdByMemberId)) ||
        (tx.shares || []).some((s) => groupMemberIdSet.has(String(s.memberId)))
      );
    })
    .map((tx) => {
      const isActive = tx.status === TRANSACTION_STATUSES.ACTIVE;

      if (tx.type === TRANSACTION_TYPES.DEPOSIT) {
        return {
          ...tx,
          groupImpact: {
            entryCategory: 'ADMIN_DEPOSIT',
            roleInTransaction: 'DEPOSIT_RECIPIENT',
            payerCreditPaisa: 0,
            combinedSharePaisa: 0,
            memberShares: [],
            signedImpactPaisa: isActive ? tx.amountPaisa : 0
          }
        };
      }

      if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
        const fromInGroup = groupMemberIdSet.has(String(tx.fromMemberId));
        const toInGroup = groupMemberIdSet.has(String(tx.toMemberId));
        let signedImpactPaisa = 0;
        if (isActive) {
          if (toInGroup && !fromInGroup) signedImpactPaisa = tx.amountPaisa;
          else if (fromInGroup && !toInGroup) signedImpactPaisa = -tx.amountPaisa;
          // Internal transfer between the two grouped members sums to 0 at the group level
        }
        return {
          ...tx,
          groupImpact: {
            entryCategory: 'SETTLEMENT_TRANSFER',
            roleInTransaction: 'GROUP_UNCOMBINE_SETTLEMENT',
            payerCreditPaisa: 0,
            combinedSharePaisa: 0,
            memberShares: [],
            signedImpactPaisa
          }
        };
      }

      const groupShares = (tx.shares || []).filter((s) => groupMemberIdSet.has(String(s.memberId)));
      const combinedSharePaisa = groupShares.reduce((sum, s) => sum + s.sharePaisa, 0);
      const paidByGroupMember = groupMemberIdSet.has(String(tx.paidByMemberId));
      // Credit full expense amount ONCE to the active Combined Group if either member was Paid By
      const payerCreditPaisa = paidByGroupMember && isActive ? tx.amountPaisa : 0;
      const activeCombinedSharePaisa = isActive ? combinedSharePaisa : 0;
      const entryCategory = paidByGroupMember
        ? groupShares.length > 0
          ? 'EXPENSE_PAYER_CREDIT_AND_SHARE'
          : 'EXPENSE_PAYER_CREDIT'
        : 'EXPENSE_SHARE_DEDUCTION';
      return {
        ...tx,
        groupImpact: {
          entryCategory,
          roleInTransaction: groupShares.length > 0 ? 'COMBINED_SHARED_EXPENSE' : 'PAID_OR_CREATED_ONLY',
          paidByGroupMember,
          payerCreditPaisa,
          combinedSharePaisa,
          memberShares: groupShares,
          signedImpactPaisa: isActive ? payerCreditPaisa - activeCombinedSharePaisa : 0
        }
      };
    });

  const filteredTransactions = unifiedTransactions
    .filter((tx) => {
      if (type && tx.type !== type) return false;
      if (startDate && tx.effectiveDate < startDate) return false;
      if (endDate && tx.effectiveDate > endDate) return false;
      return true;
    })
    .sort((a, b) => compareTransactions(a, b, sort));

  return {
    generatedAt: new Date().toISOString(),
    timezone: 'UTC',
    selectedMonth,
    combinedGroup: groupSummary,
    monthlyStatement,
    activitySummary: {
      totalTransactionsCount: unifiedTransactions.length,
      activeDepositCount: unifiedTransactions.filter(
        (t) => t.status === TRANSACTION_STATUSES.ACTIVE && t.type === TRANSACTION_TYPES.DEPOSIT
      ).length,
      activeExpenseCount: unifiedTransactions.filter(
        (t) =>
          t.status === TRANSACTION_STATUSES.ACTIVE &&
          t.type === TRANSACTION_TYPES.EXPENSE &&
          t.groupImpact.combinedSharePaisa > 0
      ).length
    },
    transactions: filteredTransactions
  };
}
