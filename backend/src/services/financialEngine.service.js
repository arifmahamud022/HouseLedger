import { runInTransaction } from '../config/database.js';
import {
  AUDIT_ACTIONS,
  AuditLog,
  Membership,
  REQUEST_STATUSES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction
} from '../models/index.js';
import { ValidationError } from '../utils/AppError.js';

/**
 * Per-household async mutex queue.
 * Serializes simultaneous financial mutations for the same householdId to prevent
 * lost balance updates or race conditions during concurrent deposits/expenses/approvals,
 * while allowing distinct households to execute concurrently.
 */
const householdLockQueues = new Map();

export async function withHouseholdFinancialLock(householdId, work) {
  const key = String(householdId);
  const previous = householdLockQueues.get(key) || Promise.resolve();

  let releaseCurrent;
  const currentGate = new Promise((resolve) => {
    releaseCurrent = resolve;
  });

  const chainedTail = previous.catch(() => {}).then(() => currentGate);
  householdLockQueues.set(key, chainedTail);

  await previous.catch(() => {});
  try {
    return await work();
  } finally {
    releaseCurrent();
    if (householdLockQueues.get(key) === chainedTail) {
      householdLockQueues.delete(key);
    }
  }
}

/**
 * Pure Financial Business Logic Engine (Milestone M4 + Expense Payer Credit Rule).
 *
 * Invariants:
 * 1. All monetary values are integer minor units (paisa: 1 BDT = 100 paisa).
 * 2. Member Balance = Total Deposits + Total Expense Payer Credits - Total Expense Shares + Net Settlement Transfers.
 * 3. Household Balance = Sum of all member balances === Total Deposits (every active expense has net household impact = 0).
 * 4. Every expense is equally divided among all eligible active members at `effectiveDate`.
 * 5. `Paid By` receives an expense-linked payer credit equal to the full expense amount (strictly separate from Admin Deposits)
 *    and is deducted their individual equal expense share like every other eligible member.
 *    If `Paid By` belongs to a Combined Group, the credit is applied ONCE to that member (flowing once into the group balance),
 *    while both group members receive their individual expense share deductions.
 * 6. New members participate only from their `joiningDate` (`joiningDate <= effectiveDate`).
 * 7. Deactivated members are excluded on/after `deactivatedDate` (`effectiveDate < deactivatedDate`).
 * 8. Historical expenses preserve immutable snapshots and NEVER change when members join/leave.
 * 9. Negative balances are allowed and NEVER restrict any feature.
 * 10. Monthly balances carry forward without resetting (`Opening(M) === Closing(M-1)`).
 */

/**
 * Determines if a member is eligible to share an expense on `effectiveDate` (YYYY-MM-DD).
 * When `activeIntervals` history is present, checks whether `effectiveDate` falls inside
 * any active `[startDate, endDate)` window so reactivated members are NOT retroactively pulled
 * into expenses dated during their inactive gap.
 * Legacy documents without `activeIntervals` fall back to `joiningDate`/`deactivatedDate`/`isActive`.
 */
export function isMemberEligibleOnDate(member, effectiveDate) {
  if (!member || !member.joiningDate || !effectiveDate) return false;

  if (Array.isArray(member.activeIntervals) && member.activeIntervals.length > 0) {
    return member.activeIntervals.some(
      (interval) =>
        Boolean(interval?.startDate) &&
        interval.startDate <= effectiveDate &&
        (!interval.endDate || effectiveDate < interval.endDate)
    );
  }

  const joinedInTime = member.joiningDate <= effectiveDate;
  const notDeactivated = member.deactivatedDate
    ? effectiveDate < member.deactivatedDate
    : Boolean(member.isActive);
  return joinedInTime && notDeactivated;
}

/**
 * Returns eligible members for `effectiveDate`, deterministically sorted by member ID string.
 */
export function getEligibleMembersForDate(members, effectiveDate) {
  return [...members]
    .filter((m) => isMemberEligibleOnDate(m, effectiveDate))
    .sort((a, b) => String(a._id ?? a.id).localeCompare(String(b._id ?? b.id)));
}

/**
 * Splits `amountPaisa` equally across `eligibleMembers` with deterministic paisa remainder
 * allocation (1 paisa to each of the first `remainder` sorted members).
 * Guarantees: sum(shares.sharePaisa) === amountPaisa (exact conservation, zero drift).
 */
export function calculateEqualShares(amountPaisa, eligibleMembers) {
  if (!Number.isSafeInteger(amountPaisa) || amountPaisa <= 0) {
    throw new ValidationError('Expense amountPaisa must be a positive safe integer');
  }
  if (!Array.isArray(eligibleMembers) || eligibleMembers.length === 0) {
    throw new ValidationError('At least one eligible active member is required on the expense date');
  }

  const sorted = [...eligibleMembers].sort((a, b) =>
    String(a._id ?? a.id).localeCompare(String(b._id ?? b.id))
  );

  const count = sorted.length;
  const baseShare = Math.floor(amountPaisa / count);
  const remainder = amountPaisa % count;

  if (baseShare === 0 && remainder < count) {
    throw new ValidationError(
      `Amount (${amountPaisa} paisa) is too small to split across ${count} eligible members`
    );
  }

  return sorted.map((member, index) => ({
    memberId: member._id ?? member.id,
    userId: member.userId,
    memberName: member.displayName || member.fullName || 'Member',
    sharePaisa: baseShare + (index < remainder ? 1 : 0)
  }));
}

/**
 * Computes exact per-member and total household balances from the active ledger.
 * Each active EXPENSE credits the selected `paidByMemberId` with the full expense amount
 * (as an expense-linked payer credit, distinct from Admin Deposits) and deducts each
 * eligible member's locked equal share.
 *
 * Member Net Change on an Expense = Paid Amount Credit - Individual Expense Share.
 * Net Household Change on an Expense = +amountPaisa - sum(shares) = 0.
 */
export function computeBalancesFromLedger(members, transactions) {
  const depositsByMember = new Map();
  const payerCreditsByMember = new Map();
  const expenseSharesByMember = new Map();
  const transfersByMember = new Map();

  let totalDepositsPaisa = 0;
  let totalExpensesPaisa = 0;
  let totalExpensePayerCreditsPaisa = 0;

  for (const tx of transactions) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;

    if (tx.type === TRANSACTION_TYPES.DEPOSIT) {
      totalDepositsPaisa += tx.amountPaisa;
      if (tx.targetMemberId) {
        const key = String(tx.targetMemberId);
        depositsByMember.set(key, (depositsByMember.get(key) || 0) + tx.amountPaisa);
      }
    } else if (tx.type === TRANSACTION_TYPES.EXPENSE) {
      totalExpensesPaisa += tx.amountPaisa;
      if (tx.paidByMemberId) {
        const payerKey = String(tx.paidByMemberId);
        const creditPaisa = tx.amountPaisa;
        payerCreditsByMember.set(payerKey, (payerCreditsByMember.get(payerKey) || 0) + creditPaisa);
        totalExpensePayerCreditsPaisa += creditPaisa;
      }
      for (const share of tx.shares || []) {
        const key = String(share.memberId);
        expenseSharesByMember.set(key, (expenseSharesByMember.get(key) || 0) + share.sharePaisa);
      }
    } else if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
      // Zero-sum internal settlement (e.g., uncombine 50/50 equalization):
      // never alters totalDepositsPaisa, totalExpensesPaisa, or household total balance.
      if (tx.fromMemberId) {
        const fromKey = String(tx.fromMemberId);
        transfersByMember.set(fromKey, (transfersByMember.get(fromKey) || 0) - tx.amountPaisa);
      }
      if (tx.toMemberId) {
        const toKey = String(tx.toMemberId);
        transfersByMember.set(toKey, (transfersByMember.get(toKey) || 0) + tx.amountPaisa);
      }
    }
  }

  const memberSummaries = members.map((member) => {
    const memberId = String(member._id ?? member.id);
    const deposits = depositsByMember.get(memberId) || 0;
    const expensePayerCredit = payerCreditsByMember.get(memberId) || 0;
    const expenseShare = expenseSharesByMember.get(memberId) || 0;
    const netTransfers = transfersByMember.get(memberId) || 0;
    const currentBalance = deposits + expensePayerCredit - expenseShare + netTransfers;

    return {
      memberId,
      userId: member.userId ? String(member.userId) : null,
      displayName: member.displayName || member.fullName,
      role: member.role,
      isActive: Boolean(member.isActive),
      joiningDate: member.joiningDate,
      deactivatedDate: member.deactivatedDate || '',
      avatarColorIndex: member.avatarColorIndex ?? 0,
      activeCombinedGroupId: member.activeCombinedGroupId ? String(member.activeCombinedGroupId) : null,
      totalDepositsPaisa: deposits,
      totalExpensePayerCreditPaisa: expensePayerCredit,
      totalExpenseSharePaisa: expenseShare,
      netSettlementTransferPaisa: netTransfers,
      currentBalancePaisa: currentBalance
    };
  });

  const totalHouseholdBalancePaisa = memberSummaries.reduce(
    (sum, item) => sum + item.currentBalancePaisa,
    0
  );

  return {
    totalHouseholdBalancePaisa,
    totalDepositsPaisa,
    totalExpensesPaisa,
    totalExpensePayerCreditsPaisa,
    activeMembersCount: members.filter((m) => m.isActive).length,
    totalMembersCount: members.length,
    memberSummaries
  };
}

/**
 * Calculates total active deposits in integer paisa, optionally filtered by memberId, yearMonth, or upToDate.
 */
export function calculateTotalDeposits(transactions, { memberId, yearMonth, upToDate } = {}) {
  let total = 0;
  for (const tx of transactions) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;
    if (tx.type !== TRANSACTION_TYPES.DEPOSIT) continue;
    if (upToDate && tx.effectiveDate > upToDate) continue;
    if (yearMonth && (tx.yearMonth || tx.effectiveDate?.slice(0, 7)) !== yearMonth) continue;
    if (memberId && String(tx.targetMemberId) !== String(memberId)) continue;
    total += tx.amountPaisa;
  }
  return total;
}

/**
 * Calculates total active household expenses in integer paisa, optionally filtered by yearMonth or upToDate.
 */
export function calculateTotalExpenses(transactions, { yearMonth, upToDate } = {}) {
  let total = 0;
  for (const tx of transactions) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;
    if (tx.type !== TRANSACTION_TYPES.EXPENSE) continue;
    if (upToDate && tx.effectiveDate > upToDate) continue;
    if (yearMonth && (tx.yearMonth || tx.effectiveDate?.slice(0, 7)) !== yearMonth) continue;
    total += tx.amountPaisa;
  }
  return total;
}

/**
 * Calculates a single member's total expense-linked payer credits in integer paisa
 * from active EXPENSE transactions where `paidByMemberId === memberId`.
 */
export function calculateMemberExpensePayerCredit(
  memberId,
  transactions,
  { yearMonth, upToDate } = {}
) {
  const targetId = String(memberId);
  let total = 0;
  for (const tx of transactions) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;
    if (tx.type !== TRANSACTION_TYPES.EXPENSE) continue;
    if (upToDate && tx.effectiveDate > upToDate) continue;
    if (yearMonth && (tx.yearMonth || tx.effectiveDate?.slice(0, 7)) !== yearMonth) continue;
    if (tx.paidByMemberId && String(tx.paidByMemberId) === targetId) {
      total += tx.amountPaisa;
    }
  }
  return total;
}

/**
 * Calculates total active expense-linked payer credits in integer paisa across all expenses.
 */
export function calculateTotalExpensePayerCredits(transactions, { yearMonth, upToDate } = {}) {
  let total = 0;
  for (const tx of transactions) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;
    if (tx.type !== TRANSACTION_TYPES.EXPENSE) continue;
    if (upToDate && tx.effectiveDate > upToDate) continue;
    if (yearMonth && (tx.yearMonth || tx.effectiveDate?.slice(0, 7)) !== yearMonth) continue;
    if (tx.paidByMemberId) {
      total += tx.amountPaisa;
    }
  }
  return total;
}

/**
 * Calculates a single member's total expense shares in integer paisa strictly from preserved
 * historical transaction share snapshots.
 */
export function calculateMemberExpenseShare(memberId, transactions, { yearMonth, upToDate } = {}) {
  const targetId = String(memberId);
  let total = 0;
  for (const tx of transactions) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;
    if (tx.type !== TRANSACTION_TYPES.EXPENSE) continue;
    if (upToDate && tx.effectiveDate > upToDate) continue;
    if (yearMonth && (tx.yearMonth || tx.effectiveDate?.slice(0, 7)) !== yearMonth) continue;
    for (const share of tx.shares || []) {
      if (String(share.memberId) === targetId) {
        total += share.sharePaisa;
      }
    }
  }
  return total;
}

/**
 * Calculates a single member's net zero-sum settlement transfers in integer paisa.
 */
export function calculateMemberNetTransfers(memberId, transactions, { yearMonth, upToDate } = {}) {
  const targetId = String(memberId);
  let net = 0;
  for (const tx of transactions) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;
    if (tx.type !== TRANSACTION_TYPES.BALANCE_TRANSFER) continue;
    if (upToDate && tx.effectiveDate > upToDate) continue;
    if (yearMonth && (tx.yearMonth || tx.effectiveDate?.slice(0, 7)) !== yearMonth) continue;
    if (String(tx.toMemberId) === targetId) net += tx.amountPaisa;
    if (String(tx.fromMemberId) === targetId) net -= tx.amountPaisa;
  }
  return net;
}

/**
 * Calculates a single member's exact balance:
 * Member Balance = Total Deposits + Total Expense Payer Credits - Total Expense Shares + Net Settlement Transfers.
 */
export function calculateMemberBalance(memberId, transactions, options = {}) {
  const totalDepositsPaisa = calculateTotalDeposits(transactions, { ...options, memberId });
  const totalExpensePayerCreditPaisa = calculateMemberExpensePayerCredit(
    memberId,
    transactions,
    options
  );
  const totalExpenseSharePaisa = calculateMemberExpenseShare(memberId, transactions, options);
  const netSettlementTransferPaisa = calculateMemberNetTransfers(memberId, transactions, options);
  return {
    memberId: String(memberId),
    totalDepositsPaisa,
    totalExpensePayerCreditPaisa,
    totalExpenseSharePaisa,
    netSettlementTransferPaisa,
    currentBalancePaisa:
      totalDepositsPaisa +
      totalExpensePayerCreditPaisa -
      totalExpenseSharePaisa +
      netSettlementTransferPaisa
  };
}

/**
 * Deterministically divides a combined integer-paisa balance (positive, zero, or negative)
 * into two equal halves across canonically sorted member IDs [m1, m2].
 * Guarantees exact conservation: target1 + target2 === combinedBalancePaisa.
 */
export function splitCombinedBalanceDeterministically(combinedBalancePaisa, memberIds) {
  if (!Number.isSafeInteger(combinedBalancePaisa)) {
    throw new ValidationError('combinedBalancePaisa must be a safe integer in paisa');
  }
  if (!Array.isArray(memberIds) || memberIds.length !== 2) {
    throw new ValidationError('Exactly two member IDs are required for a combined balance split');
  }

  const sortedIds = [...memberIds].map(String).sort((a, b) => a.localeCompare(b));
  if (sortedIds[0] === sortedIds[1]) {
    throw new ValidationError('Combined group members must be distinct');
  }

  const baseHalf = Math.floor(combinedBalancePaisa / 2);
  const remainder = combinedBalancePaisa - baseHalf * 2; // Always 0 or +1 even for negative numbers
  const firstTarget = baseHalf + remainder;
  const secondTarget = baseHalf;

  return [
    { memberId: sortedIds[0], targetBalancePaisa: firstTarget },
    { memberId: sortedIds[1], targetBalancePaisa: secondTarget }
  ];
}

/**
 * Aggregates financial metrics for a CombinedGroup from already-computed individual member summaries.
 * Both members remain separate individuals for expense-sharing math; the group shows their exact sum.
 * Because an expense's payer credit is assigned to the single selected `paidByMemberId`,
 * summing the two members' payer credits reflects the full credit ONCE (never duplicated).
 */
export function buildCombinedGroupFinancialSummary(group, memberSummaries) {
  const byId = new Map(memberSummaries.map((m) => [String(m.memberId), m]));
  const memberIds = (group.memberIds || []).map(String);
  const members = memberIds.map((id) => {
    const summary = byId.get(id);
    const snap = (group.membersSnapshot || []).find((s) => String(s.memberId) === id);
    return (
      summary || {
        memberId: id,
        userId: snap?.userId ? String(snap.userId) : null,
        displayName: snap?.displayName || 'Member',
        isActive: false,
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 0,
        totalExpenseSharePaisa: 0,
        netSettlementTransferPaisa: 0,
        currentBalancePaisa: 0
      }
    );
  });

  const totalDepositsPaisa = members.reduce((sum, m) => sum + (m.totalDepositsPaisa || 0), 0);
  const totalExpensePayerCreditPaisa = members.reduce(
    (sum, m) => sum + (m.totalExpensePayerCreditPaisa || 0),
    0
  );
  const totalExpenseSharePaisa = members.reduce((sum, m) => sum + (m.totalExpenseSharePaisa || 0), 0);
  const netSettlementTransferPaisa = members.reduce(
    (sum, m) => sum + (m.netSettlementTransferPaisa || 0),
    0
  );
  const currentBalancePaisa = members.reduce((sum, m) => sum + (m.currentBalancePaisa || 0), 0);

  return {
    id: String(group._id ?? group.id),
    householdId: String(group.householdId),
    name: group.name,
    status: group.status,
    memberIds,
    memberCount: memberIds.length,
    combinedAt: group.combinedAt || null,
    combinedDate: group.combinedDate || '',
    combinedByName: group.combinedByName || '',
    uncombinedAt: group.uncombinedAt || null,
    uncombinedDate: group.uncombinedDate || '',
    uncombinedByName: group.uncombinedByName || '',
    uncombineSettlement: group.uncombineSettlement || null,
    totalDepositsPaisa,
    totalExpensePayerCreditPaisa,
    totalExpenseSharePaisa,
    netSettlementTransferPaisa,
    currentBalancePaisa,
    members
  };
}

/**
 * Calculates the total household balance as the exact sum of all member balances.
 */
export function calculateHouseholdBalance(members, transactions, options = {}) {
  const memberBalances = members.map((member) => {
    const memberId = String(member._id ?? member.id);
    const bal = calculateMemberBalance(memberId, transactions, options);
    return {
      ...bal,
      displayName: member.displayName || member.fullName,
      isActive: Boolean(member.isActive)
    };
  });

  const totalDepositsPaisa = calculateTotalDeposits(transactions, options);
  const totalExpensesPaisa = calculateTotalExpenses(transactions, options);
  const totalExpensePayerCreditsPaisa = calculateTotalExpensePayerCredits(transactions, options);
  const totalHouseholdBalancePaisa = memberBalances.reduce(
    (sum, item) => sum + item.currentBalancePaisa,
    0
  );

  return {
    totalHouseholdBalancePaisa,
    totalDepositsPaisa,
    totalExpensesPaisa,
    totalExpensePayerCreditsPaisa,
    memberBalances
  };
}

/**
 * Calculates historical per-member and household balances strictly as of `asOfDate` (YYYY-MM-DD, inclusive),
 * preserving all immutable expense share snapshots without altering historical records.
 */
export function calculateHistoricalBalance(asOfDate, members, transactions) {
  if (!asOfDate || !/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
    throw new ValidationError('asOfDate must be formatted as YYYY-MM-DD');
  }
  const filteredTransactions = transactions.filter(
    (tx) => tx.status === TRANSACTION_STATUSES.ACTIVE && tx.effectiveDate <= asOfDate
  );
  const summary = computeBalancesFromLedger(members, filteredTransactions);
  return {
    asOfDate,
    transactionCount: filteredTransactions.length,
    ...summary
  };
}

/**
 * Explicit transaction correction share recalculator used ONLY during approved EDIT workflows.
 * - Preserves the original historical `eligibleMemberIds` snapshot when `effectiveDate` is unchanged
 *   (never silently pulls later-joined members into a historical expense).
 * - Re-evaluates date-eligible members ONLY when an approved edit explicitly changes `effectiveDate`.
 */
export function recalculateTransactionSharesForCorrection(
  transaction,
  { amountPaisa, effectiveDate, allMembers }
) {
  if (!transaction || transaction.type !== TRANSACTION_TYPES.EXPENSE) {
    throw new ValidationError('Share recalculation applies only to EXPENSE transactions');
  }
  const targetAmount = amountPaisa ?? transaction.amountPaisa;
  const targetDate = effectiveDate ?? transaction.effectiveDate;
  const dateChanged = Boolean(effectiveDate && effectiveDate !== transaction.effectiveDate);

  let eligibleMembers;
  if (dateChanged) {
    eligibleMembers = getEligibleMembersForDate(allMembers, targetDate);
  } else {
    const snapshotIds = new Set((transaction.eligibleMemberIds || []).map((id) => String(id)));
    eligibleMembers = allMembers.filter((m) => snapshotIds.has(String(m._id ?? m.id)));
  }

  if (eligibleMembers.length === 0) {
    throw new ValidationError(
      `No eligible household members available for corrected expense date ${targetDate}`
    );
  }

  const shares = calculateEqualShares(targetAmount, eligibleMembers);
  return {
    effectiveDate: targetDate,
    yearMonth: targetDate.slice(0, 7),
    amountPaisa: targetAmount,
    eligibleMemberIds: eligibleMembers.map((m) => m._id ?? m.id),
    shares
  };
}

/**
 * Computes monthly carry-forward financial statement for `yearMonth` ("YYYY-MM").
 * Opening Balance(YYYY-MM) === Closing Balance of all active transactions strictly before YYYY-MM-01.
 */
export function computeMonthlyCarryForwardReport(yearMonth, members, transactions) {
  const monthStart = `${yearMonth}-01`;
  const openingByMember = new Map();
  const monthlyDepositsByMember = new Map();
  const monthlyPayerCreditsByMember = new Map();
  const monthlyExpensesByMember = new Map();
  const monthlyTransfersByMember = new Map();

  let monthlyDepositsPaisa = 0;
  let monthlyExpensesPaisa = 0;
  let monthlyExpensePayerCreditsPaisa = 0;
  let depositCount = 0;
  let expenseCount = 0;

  for (const tx of transactions) {
    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;

    if (tx.effectiveDate < monthStart) {
      if (tx.type === TRANSACTION_TYPES.DEPOSIT && tx.targetMemberId) {
        const key = String(tx.targetMemberId);
        openingByMember.set(key, (openingByMember.get(key) || 0) + tx.amountPaisa);
      } else if (tx.type === TRANSACTION_TYPES.EXPENSE) {
        if (tx.paidByMemberId) {
          const payerKey = String(tx.paidByMemberId);
          openingByMember.set(payerKey, (openingByMember.get(payerKey) || 0) + tx.amountPaisa);
        }
        for (const share of tx.shares || []) {
          const key = String(share.memberId);
          openingByMember.set(key, (openingByMember.get(key) || 0) - share.sharePaisa);
        }
      } else if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
        if (tx.fromMemberId) {
          const fromKey = String(tx.fromMemberId);
          openingByMember.set(fromKey, (openingByMember.get(fromKey) || 0) - tx.amountPaisa);
        }
        if (tx.toMemberId) {
          const toKey = String(tx.toMemberId);
          openingByMember.set(toKey, (openingByMember.get(toKey) || 0) + tx.amountPaisa);
        }
      }
    } else if ((tx.yearMonth || tx.effectiveDate.slice(0, 7)) === yearMonth) {
      if (tx.type === TRANSACTION_TYPES.DEPOSIT) {
        depositCount += 1;
        monthlyDepositsPaisa += tx.amountPaisa;
        if (tx.targetMemberId) {
          const key = String(tx.targetMemberId);
          monthlyDepositsByMember.set(key, (monthlyDepositsByMember.get(key) || 0) + tx.amountPaisa);
        }
      } else if (tx.type === TRANSACTION_TYPES.EXPENSE) {
        expenseCount += 1;
        monthlyExpensesPaisa += tx.amountPaisa;
        if (tx.paidByMemberId) {
          const payerKey = String(tx.paidByMemberId);
          monthlyPayerCreditsByMember.set(
            payerKey,
            (monthlyPayerCreditsByMember.get(payerKey) || 0) + tx.amountPaisa
          );
          monthlyExpensePayerCreditsPaisa += tx.amountPaisa;
        }
        for (const share of tx.shares || []) {
          const key = String(share.memberId);
          monthlyExpensesByMember.set(key, (monthlyExpensesByMember.get(key) || 0) + share.sharePaisa);
        }
      } else if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
        if (tx.fromMemberId) {
          const fromKey = String(tx.fromMemberId);
          monthlyTransfersByMember.set(fromKey, (monthlyTransfersByMember.get(fromKey) || 0) - tx.amountPaisa);
        }
        if (tx.toMemberId) {
          const toKey = String(tx.toMemberId);
          monthlyTransfersByMember.set(toKey, (monthlyTransfersByMember.get(toKey) || 0) + tx.amountPaisa);
        }
      }
    }
  }

  const memberStatements = members.map((member) => {
    const memberId = String(member._id ?? member.id);
    const opening = openingByMember.get(memberId) || 0;
    const deposits = monthlyDepositsByMember.get(memberId) || 0;
    const payerCredit = monthlyPayerCreditsByMember.get(memberId) || 0;
    const expenseShare = monthlyExpensesByMember.get(memberId) || 0;
    const netTransfers = monthlyTransfersByMember.get(memberId) || 0;
    return {
      memberId,
      displayName: member.displayName || member.fullName,
      isActive: Boolean(member.isActive),
      openingBalancePaisa: opening,
      monthlyDepositsPaisa: deposits,
      monthlyExpensePayerCreditPaisa: payerCredit,
      monthlyExpenseSharePaisa: expenseShare,
      monthlyNetTransfersPaisa: netTransfers,
      closingBalancePaisa: opening + deposits + payerCredit - expenseShare + netTransfers
    };
  });

  const openingBalancePaisa = memberStatements.reduce((sum, s) => sum + s.openingBalancePaisa, 0);
  const closingBalancePaisa =
    openingBalancePaisa +
    monthlyDepositsPaisa +
    monthlyExpensePayerCreditsPaisa -
    monthlyExpensesPaisa;

  return {
    yearMonth,
    openingBalancePaisa,
    monthlyDepositsPaisa,
    monthlyExpensesPaisa,
    monthlyExpensePayerCreditsPaisa,
    closingBalancePaisa,
    depositCount,
    expenseCount,
    memberStatements
  };
}

/**
 * Generates a trailing N-month trend array ending at `endYearMonth` ("YYYY-MM").
 */
export function computeMonthlyTrendSeries(transactions, endYearMonth, monthCount = 6) {
  const [endYearStr, endMonthStr] = endYearMonth.split('-');
  const endYear = Number.parseInt(endYearStr, 10);
  const endMonthIndex = Number.parseInt(endMonthStr, 10) - 1;

  const months = [];
  for (let offset = monthCount - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(endYear, endMonthIndex - offset, 1));
    const ym = date.toISOString().slice(0, 7);
    const shortLabel = date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    months.push({ yearMonth: ym, shortLabel });
  }

  return months.map(({ yearMonth, shortLabel }) => {
    let totalExpensesPaisa = 0;
    let totalDepositsPaisa = 0;

    for (const tx of transactions) {
      if (tx.status !== TRANSACTION_STATUSES.ACTIVE) continue;
      if ((tx.yearMonth || tx.effectiveDate.slice(0, 7)) !== yearMonth) continue;
      if (tx.type === TRANSACTION_TYPES.EXPENSE) totalExpensesPaisa += tx.amountPaisa;
      if (tx.type === TRANSACTION_TYPES.DEPOSIT) totalDepositsPaisa += tx.amountPaisa;
    }

    return {
      yearMonth,
      shortLabel,
      totalExpensesPaisa,
      totalDepositsPaisa
    };
  });
}

/**
 * Evaluates whether `reviewerUserId` is permitted to approve or reject `approvalRequest`.
 * Rules:
 * - Request must be PENDING.
 * - Requester CANNOT approve/reject their own request.
 * - Original transaction creator CANNOT approve/reject changes on their own transaction.
 * - Any other household member IS eligible (regardless of balance or role).
 */
export function evaluateApprovalEligibility(approvalRequest, reviewerUserId) {
  const uid = String(reviewerUserId);
  if (approvalRequest.status !== REQUEST_STATUSES.PENDING) {
    return {
      eligible: false,
      code: 'REQUEST_ALREADY_DECIDED',
      reason: `This request has already been ${approvalRequest.status.toLowerCase()}.`
    };
  }
  if (uid === String(approvalRequest.requesterUserId)) {
    return {
      eligible: false,
      code: 'SELF_APPROVAL_FORBIDDEN',
      reason: 'You cannot approve or reject your own request.'
    };
  }
  if (uid === String(approvalRequest.originalCreatorUserId)) {
    return {
      eligible: false,
      code: 'CREATOR_APPROVAL_FORBIDDEN',
      reason: 'Original transaction creators cannot approve or reject requests for their own transactions.'
    };
  }
  return { eligible: true, code: null, reason: null };
}

/**
 * Verifies reconciliation integrity between materialized Membership balance caches
 * and freshly recomputed Transaction ledger balances.
 *
 * Accounting Invariant:
 * - Total Expense Payer Credits === Total Active Expenses (net household impact of any expense = 0).
 * - Sum of all member balances === Total Deposits + Total Expense Payer Credits - Total Expenses === Total Deposits.
 */
export function verifyLedgerReconciliation(members, transactions) {
  const computed = computeBalancesFromLedger(members, transactions);
  const discrepancies = [];

  for (const summary of computed.memberSummaries) {
    const member = members.find((m) => String(m._id ?? m.id) === summary.memberId);
    if (!member) continue;
    if (
      member.totalDepositsPaisa !== summary.totalDepositsPaisa ||
      (member.totalExpensePayerCreditPaisa ?? 0) !== summary.totalExpensePayerCreditPaisa ||
      member.totalExpenseSharePaisa !== summary.totalExpenseSharePaisa ||
      (member.netSettlementTransferPaisa ?? 0) !== summary.netSettlementTransferPaisa ||
      member.currentBalancePaisa !== summary.currentBalancePaisa
    ) {
      discrepancies.push({
        memberId: summary.memberId,
        cachedBalancePaisa: member.currentBalancePaisa,
        expectedBalancePaisa: summary.currentBalancePaisa,
        deltaPaisa: summary.currentBalancePaisa - member.currentBalancePaisa
      });
    }
  }

  const expectedHouseholdBalancePaisa =
    computed.totalDepositsPaisa +
    computed.totalExpensePayerCreditsPaisa -
    computed.totalExpensesPaisa;
  const expenseCreditsMatchExpenses =
    computed.totalExpensePayerCreditsPaisa === computed.totalExpensesPaisa;

  return {
    isBalanced: discrepancies.length === 0 && expenseCreditsMatchExpenses,
    expenseCreditsMatchExpenses,
    householdBalanceMatchesNet:
      computed.totalHouseholdBalancePaisa === expectedHouseholdBalancePaisa &&
      expenseCreditsMatchExpenses,
    discrepancies,
    computed
  };
}

/**
 * Recomputes and persists exact materialized balances on every Membership document
 * inside an active MongoDB ACID transaction session after any deposit, expense, edit, reversal, or uncombine.
 */
export async function recalculateHouseholdBalancesInSession(householdId, session) {
  const [members, activeTransactions] = await Promise.all([
    Membership.find({ householdId }).session(session).lean(),
    Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).session(session).lean()
  ]);

  const summary = computeBalancesFromLedger(members, activeTransactions);

  if (summary.memberSummaries.length > 0) {
    const bulkOps = summary.memberSummaries.map((item) => ({
      updateOne: {
        filter: { _id: item.memberId, householdId },
        update: {
          $set: {
            totalDepositsPaisa: item.totalDepositsPaisa,
            totalExpensePayerCreditPaisa: item.totalExpensePayerCreditPaisa,
            totalExpenseSharePaisa: item.totalExpenseSharePaisa,
            netSettlementTransferPaisa: item.netSettlementTransferPaisa,
            currentBalancePaisa: item.currentBalancePaisa
          }
        }
      }
    }));

    await Membership.bulkWrite(bulkOps, { session });
  }

  return summary;
}

/**
 * Concurrency-safe ledger reconciliation & recalculation service.
 * Verifies cached Membership balances against the immutable active Transaction ledger,
 * repairs any drift inside an ACID transaction, and appends a LEDGER_RECONCILED audit record.
 */
export async function reconcileAndPersistHouseholdBalances(
  householdId,
  { actorUserId = null, actorMemberId = null, actorName = 'System Reconciler', requestId = '' } = {}
) {
  return withHouseholdFinancialLock(householdId, () =>
    runInTransaction(async (session) => {
      const [members, activeTransactions] = await Promise.all([
        Membership.find({ householdId }).session(session).lean(),
        Transaction.find({ householdId, status: TRANSACTION_STATUSES.ACTIVE }).session(session).lean()
      ]);

      const verification = verifyLedgerReconciliation(members, activeTransactions);

      if (!verification.isBalanced && verification.computed.memberSummaries.length > 0) {
        const bulkOps = verification.computed.memberSummaries.map((item) => ({
          updateOne: {
            filter: { _id: item.memberId, householdId },
            update: {
              $set: {
                totalDepositsPaisa: item.totalDepositsPaisa,
                totalExpensePayerCreditPaisa: item.totalExpensePayerCreditPaisa,
                totalExpenseSharePaisa: item.totalExpenseSharePaisa,
                netSettlementTransferPaisa: item.netSettlementTransferPaisa,
                currentBalancePaisa: item.currentBalancePaisa
              }
            }
          }
        }));
        await Membership.bulkWrite(bulkOps, { session });

        if (actorUserId) {
          await AuditLog.create(
            [
              {
                householdId,
                action: AUDIT_ACTIONS.LEDGER_RECONCILED,
                actorUserId,
                actorMemberId,
                actorName,
                targetType: 'LEDGER',
                targetId: householdId,
                summary: `Reconciled ${verification.discrepancies.length} member balance cache(s) from immutable ledger`,
                afterState: {
                  discrepanciesRepaired: verification.discrepancies.length,
                  totalHouseholdBalancePaisa: verification.computed.totalHouseholdBalancePaisa
                },
                requestId
              }
            ],
            { session }
          );
        }
      }

      return {
        wasBalancedBefore: verification.isBalanced,
        repairedCount: verification.discrepancies.length,
        discrepancies: verification.discrepancies,
        householdBalanceMatchesNet: verification.householdBalanceMatchesNet,
        summary: verification.computed
      };
    })
  );
}

/**
 * Formats integer paisa to human-readable BDT string (e.g. -50000 -> "-৳500", 125050 -> "৳1,250.50").
 */
export function formatBdtPaisa(paisa, symbol = '৳') {
  const isNegative = paisa < 0;
  const absPaisa = Math.abs(paisa);
  const whole = Math.floor(absPaisa / 100).toLocaleString('en-US');
  const frac = absPaisa % 100;
  const formatted = frac === 0 ? whole : `${whole}.${String(frac).padStart(2, '0')}`;
  return `${isNegative ? '-' : ''}${symbol}${formatted}`;
}
