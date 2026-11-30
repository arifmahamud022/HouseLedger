import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase, runInTransaction } from '../src/config/database.js';
import { loadEnvConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import {
  COMBINED_GROUP_STATUSES,
  CombinedGroup,
  Household,
  Membership,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction
} from '../src/models/index.js';
import {
  computeBalancesFromLedger,
  recalculateHouseholdBalancesInSession,
  verifyLedgerReconciliation,
  withHouseholdFinancialLock
} from '../src/services/financialEngine.service.js';

/**
 * Resolves the CombinedGroup ID (if any) that `payerMemberId` belonged to on `effectiveDate`.
 * Respects historical `combinedDate` and `uncombinedDate` boundaries so uncombined groups
 * retain accurate historical attribution without leaking into dates outside their active window.
 *
 * @param {string|import('mongoose').Types.ObjectId|null|undefined} payerMemberId
 * @param {string} effectiveDate - YYYY-MM-DD
 * @param {Array<object>} combinedGroups
 * @returns {string|null}
 */
export function resolveHistoricalCombinedGroupId(payerMemberId, effectiveDate, combinedGroups = []) {
  if (!payerMemberId || !effectiveDate || !Array.isArray(combinedGroups) || combinedGroups.length === 0) {
    return null;
  }
  const payerIdStr = String(payerMemberId);

  const matching = combinedGroups.filter((group) => {
    const memberIds = (group.memberIds || []).map((id) => String(id));
    if (!memberIds.includes(payerIdStr)) return false;

    const combinedDate = group.combinedDate || '';
    const uncombinedDate = group.uncombinedDate || '';

    if (combinedDate && effectiveDate < combinedDate) return false;
    if (uncombinedDate) {
      return effectiveDate < uncombinedDate;
    }
    return group.status === COMBINED_GROUP_STATUSES.ACTIVE;
  });

  if (matching.length === 0) return null;

  // Prefer the most recently combined group if multiple historical records exist
  matching.sort((a, b) => String(b.combinedDate || '').localeCompare(String(a.combinedDate || '')));
  return String(matching[0]._id ?? matching[0].id);
}

/**
 * Computes an idempotent migration plan for a single household without mutating any data.
 * Uses pure replacement (`$set`) semantics so repeated runs produce zero duplicate credits.
 *
 * @param {{ members: Array<object>, combinedGroups: Array<object>, transactions: Array<object> }} input
 */
export function planExpensePayerCreditMigration({ members = [], combinedGroups = [], transactions = [] }) {
  const transactionUpdates = [];
  const projectedTransactions = [];

  for (const tx of transactions) {
    const txId = String(tx._id ?? tx.id);
    const setFields = {};

    if (tx.type === TRANSACTION_TYPES.EXPENSE) {
      const expectedCredit = tx.amountPaisa;
      if (tx.payerCreditPaisa !== expectedCredit) {
        setFields.payerCreditPaisa = expectedCredit;
      }

      const existingGroupId = tx.payerCombinedGroupId ? String(tx.payerCombinedGroupId) : null;
      if (!existingGroupId && tx.paidByMemberId) {
        const historicalGroupId = resolveHistoricalCombinedGroupId(
          tx.paidByMemberId,
          tx.effectiveDate,
          combinedGroups
        );
        if (historicalGroupId) {
          setFields.payerCombinedGroupId = historicalGroupId;
        }
      }
    } else if (
      tx.type === TRANSACTION_TYPES.DEPOSIT ||
      tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER
    ) {
      if (tx.payerCreditPaisa !== 0) {
        setFields.payerCreditPaisa = 0;
      }
      if (tx.payerCombinedGroupId !== null && tx.payerCombinedGroupId !== undefined) {
        setFields.payerCombinedGroupId = null;
      }
    }

    if (Object.keys(setFields).length > 0) {
      transactionUpdates.push({
        transactionId: txId,
        type: tx.type,
        status: tx.status,
        effectiveDate: tx.effectiveDate,
        before: {
          payerCreditPaisa: tx.payerCreditPaisa ?? null,
          payerCombinedGroupId: tx.payerCombinedGroupId ? String(tx.payerCombinedGroupId) : null
        },
        set: setFields
      });
    }

    projectedTransactions.push({
      ...tx,
      ...setFields
    });
  }

  const activeTransactions = projectedTransactions.filter(
    (tx) => tx.status === TRANSACTION_STATUSES.ACTIVE
  );
  const preVerification = verifyLedgerReconciliation(members, activeTransactions);
  const expectedLedger = computeBalancesFromLedger(members, activeTransactions);

  const memberUpdates = [];
  const projectedMembers = members.map((member) => {
    const memberId = String(member._id ?? member.id);
    const expected = expectedLedger.memberSummaries.find((s) => s.memberId === memberId);
    if (!expected) return member;

    const changed =
      (member.totalDepositsPaisa ?? 0) !== expected.totalDepositsPaisa ||
      (member.totalExpensePayerCreditPaisa ?? 0) !== expected.totalExpensePayerCreditPaisa ||
      (member.totalExpenseSharePaisa ?? 0) !== expected.totalExpenseSharePaisa ||
      (member.netSettlementTransferPaisa ?? 0) !== expected.netSettlementTransferPaisa ||
      (member.currentBalancePaisa ?? 0) !== expected.currentBalancePaisa;

    if (changed) {
      memberUpdates.push({
        memberId,
        displayName: member.displayName,
        before: {
          totalDepositsPaisa: member.totalDepositsPaisa ?? 0,
          totalExpensePayerCreditPaisa: member.totalExpensePayerCreditPaisa ?? 0,
          totalExpenseSharePaisa: member.totalExpenseSharePaisa ?? 0,
          netSettlementTransferPaisa: member.netSettlementTransferPaisa ?? 0,
          currentBalancePaisa: member.currentBalancePaisa ?? 0
        },
        after: {
          totalDepositsPaisa: expected.totalDepositsPaisa,
          totalExpensePayerCreditPaisa: expected.totalExpensePayerCreditPaisa,
          totalExpenseSharePaisa: expected.totalExpenseSharePaisa,
          netSettlementTransferPaisa: expected.netSettlementTransferPaisa,
          currentBalancePaisa: expected.currentBalancePaisa
        },
        balanceDeltaPaisa: expected.currentBalancePaisa - (member.currentBalancePaisa ?? 0)
      });
    }

    return {
      ...member,
      totalDepositsPaisa: expected.totalDepositsPaisa,
      totalExpensePayerCreditPaisa: expected.totalExpensePayerCreditPaisa,
      totalExpenseSharePaisa: expected.totalExpenseSharePaisa,
      netSettlementTransferPaisa: expected.netSettlementTransferPaisa,
      currentBalancePaisa: expected.currentBalancePaisa
    };
  });

  const postPlanVerification = verifyLedgerReconciliation(projectedMembers, activeTransactions);

  return {
    transactionUpdates,
    memberUpdates,
    wasBalancedBefore: preVerification.isBalanced,
    willBeBalancedAfter: postPlanVerification.isBalanced,
    householdBalanceMatchesNet: postPlanVerification.householdBalanceMatchesNet,
    postPlanDiscrepancies: postPlanVerification.discrepancies,
    totals: {
      totalDepositsPaisa: expectedLedger.totalDepositsPaisa,
      totalExpensesPaisa: expectedLedger.totalExpensesPaisa,
      totalExpensePayerCreditsPaisa: expectedLedger.totalExpensePayerCreditsPaisa,
      totalHouseholdBalancePaisa: expectedLedger.totalHouseholdBalancePaisa
    }
  };
}

/**
 * Executes the idempotent historical Expense Payer Credit migration and Membership balance
 * reconciliation across all households (or a single specified `householdId`).
 *
 * Safety Guarantees:
 * - Pure `$set` writes (never `$inc`) — idempotent across unlimited re-runs, zero duplicate credits.
 * - Never alters historical dates, amounts, titles, paidBy/createdBy attributions, or equal-share snapshots.
 * - Optional `--dry-run` computes full impact without mutating any document.
 * - Optional `snapshotOutputPath` writes pre-migration state for auditability and targeted rollback.
 * - Executes each household inside `withHouseholdFinancialLock` + MongoDB ACID `runInTransaction`.
 * - Verifies post-migration 0-paisa reconciliation drift (`isBalanced === true`).
 */
export async function runExpensePayerCreditMigration({
  dryRun = false,
  householdId = null,
  snapshotOutputPath = null,
  log = createLogger('info')
} = {}) {
  const householdFilter = householdId ? { _id: householdId } : {};
  const households = await Household.find(householdFilter).lean();

  const report = {
    startedAt: new Date().toISOString(),
    dryRun: Boolean(dryRun),
    householdsProcessed: 0,
    totalTransactionsUpdated: 0,
    totalMembersReconciled: 0,
    allHouseholdsBalanced: true,
    households: []
  };

  const backupSnapshots = [];

  for (const household of households) {
    const hId = String(household._id);
    const householdResult = await withHouseholdFinancialLock(hId, async () => {
      const [members, combinedGroups, transactions] = await Promise.all([
        Membership.find({ householdId: household._id }).lean(),
        CombinedGroup.find({ householdId: household._id }).lean(),
        Transaction.find({ householdId: household._id }).lean()
      ]);

      const plan = planExpensePayerCreditMigration({ members, combinedGroups, transactions });

      if (!plan.willBeBalancedAfter) {
        throw new Error(
          `Migration safety abort for household ${hId}: planned post-migration state is not balanced ` +
            `(discrepancies=${plan.postPlanDiscrepancies.length})`
        );
      }

      if (snapshotOutputPath) {
        backupSnapshots.push({
          householdId: hId,
          householdName: household.name || '',
          capturedAt: new Date().toISOString(),
          transactionUpdatesBefore: plan.transactionUpdates.map((u) => ({
            transactionId: u.transactionId,
            before: u.before
          })),
          memberBalancesBefore: plan.memberUpdates.map((m) => ({
            memberId: m.memberId,
            displayName: m.displayName,
            before: m.before
          }))
        });
      }

      let appliedTransactionUpdates = 0;
      let appliedMemberReconciliations = 0;
      let verifiedPostMigration = plan.willBeBalancedAfter;

      if (!dryRun && (plan.transactionUpdates.length > 0 || plan.memberUpdates.length > 0)) {
        await runInTransaction(async (session) => {
          if (plan.transactionUpdates.length > 0) {
            const txBulkOps = plan.transactionUpdates.map((update) => ({
              updateOne: {
                filter: { _id: update.transactionId, householdId: household._id },
                update: { $set: update.set }
              }
            }));
            await Transaction.bulkWrite(txBulkOps, { session });
            appliedTransactionUpdates = txBulkOps.length;
          }

          await recalculateHouseholdBalancesInSession(household._id, session);
          appliedMemberReconciliations = plan.memberUpdates.length;

          // Post-write in-session verification before committing
          const [updatedMembers, updatedActiveTxs] = await Promise.all([
            Membership.find({ householdId: household._id }).session(session).lean(),
            Transaction.find({
              householdId: household._id,
              status: TRANSACTION_STATUSES.ACTIVE
            })
              .session(session)
              .lean()
          ]);
          const postVerify = verifyLedgerReconciliation(updatedMembers, updatedActiveTxs);
          verifiedPostMigration = postVerify.isBalanced;

          if (!postVerify.isBalanced) {
            throw new Error(
              `Post-migration reconciliation invariant failed for household ${hId}: ` +
                `${postVerify.discrepancies.length} discrepancy(ies) detected`
            );
          }
        });
      }

      return {
        householdId: hId,
        householdName: household.name || '',
        wasBalancedBefore: plan.wasBalancedBefore,
        plannedTransactionUpdates: plan.transactionUpdates.length,
        plannedMemberUpdates: plan.memberUpdates.length,
        appliedTransactionUpdates,
        appliedMemberReconciliations,
        verifiedBalanced: verifiedPostMigration,
        totals: plan.totals,
        memberDeltas: plan.memberUpdates.map((m) => ({
          memberId: m.memberId,
          displayName: m.displayName,
          balanceDeltaPaisa: m.balanceDeltaPaisa
        }))
      };
    });

    report.householdsProcessed += 1;
    report.totalTransactionsUpdated += dryRun
      ? householdResult.plannedTransactionUpdates
      : householdResult.appliedTransactionUpdates;
    report.totalMembersReconciled += dryRun
      ? householdResult.plannedMemberUpdates
      : householdResult.appliedMemberReconciliations;
    if (!householdResult.verifiedBalanced) {
      report.allHouseholdsBalanced = false;
    }
    report.households.push(householdResult);
  }

  if (snapshotOutputPath) {
    const resolvedPath = path.resolve(snapshotOutputPath);
    await fs.writeFile(
      resolvedPath,
      JSON.stringify(
        {
          migration: 'migrateExpensePayerCredits',
          dryRun: Boolean(dryRun),
          capturedAt: report.startedAt,
          households: backupSnapshots
        },
        null,
        2
      ),
      'utf8'
    );
    report.snapshotOutputPath = resolvedPath;
  }

  report.completedAt = new Date().toISOString();
  log.info(
    {
      dryRun: report.dryRun,
      householdsProcessed: report.householdsProcessed,
      totalTransactionsUpdated: report.totalTransactionsUpdated,
      totalMembersReconciled: report.totalMembersReconciled,
      allHouseholdsBalanced: report.allHouseholdsBalanced
    },
    dryRun
      ? 'Expense Payer Credit migration dry-run completed'
      : 'Expense Payer Credit migration completed and reconciled'
  );

  return report;
}

function parseCliArgs(argv) {
  const options = {
    dryRun: false,
    householdId: null,
    snapshotOutputPath: null
  };

  for (const arg of argv) {
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg.startsWith('--household-id=')) {
      const value = arg.slice('--household-id='.length).trim();
      if (!mongoose.Types.ObjectId.isValid(value)) {
        throw new Error(`Invalid --household-id ObjectId: ${value}`);
      }
      options.householdId = value;
    } else if (arg.startsWith('--snapshot-out=')) {
      options.snapshotOutputPath = arg.slice('--snapshot-out='.length).trim();
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return options;
}

async function main() {
  const cliOptions = parseCliArgs(process.argv.slice(2));
  const config = loadEnvConfig();
  const log = createLogger(config.logLevel);

  await connectDatabase(config.mongodbUri, log);
  try {
    const report = await runExpensePayerCreditMigration({
      ...cliOptions,
      log
    });
    // Emit machine-readable report to stdout for deployment/audit logs
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.allHouseholdsBalanced) {
      process.exitCode = 1;
    }
  } finally {
    await disconnectDatabase(log);
  }
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  main().catch((err) => {
    console.error('[migrateExpensePayerCredits] Migration failed:', err.message);
    process.exit(1);
  });
}
