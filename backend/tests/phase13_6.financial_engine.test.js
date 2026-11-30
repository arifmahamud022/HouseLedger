import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import {
  AUDIT_ACTIONS,
  AuditLog,
  Membership,
  Notification,
  ROLES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction
} from '../src/models/index.js';
import {
  calculateEqualShares,
  calculateHistoricalBalance,
  calculateHouseholdBalance,
  calculateMemberBalance,
  calculateMemberExpenseShare,
  calculateTotalDeposits,
  calculateTotalExpenses,
  computeMonthlyCarryForwardReport,
  getEligibleMembersForDate,
  recalculateTransactionSharesForCorrection,
  reconcileAndPersistHouseholdBalances,
  verifyLedgerReconciliation
} from '../src/services/financialEngine.service.js';
import { createExpenseTransaction } from '../src/services/transaction.service.js';

function makeMember(id, name, joiningDate = '2026-01-01', opts = {}) {
  return {
    _id: id,
    userId: `u_${id}`,
    displayName: name,
    role: opts.role || ROLES.MEMBER,
    isActive: opts.isActive ?? true,
    joiningDate,
    deactivatedDate: opts.deactivatedDate || '',
    totalDepositsPaisa: opts.totalDepositsPaisa ?? 0,
    totalExpenseSharePaisa: opts.totalExpenseSharePaisa ?? 0,
    currentBalancePaisa: opts.currentBalancePaisa ?? 0
  };
}

function makeDeposit(id, targetMemberId, amountPaisa, effectiveDate) {
  return {
    _id: id,
    type: TRANSACTION_TYPES.DEPOSIT,
    status: TRANSACTION_STATUSES.ACTIVE,
    targetMemberId,
    amountPaisa,
    effectiveDate,
    yearMonth: effectiveDate.slice(0, 7)
  };
}

function makeExpense(id, amountPaisa, effectiveDate, paidByMemberId, allMembers, opts = {}) {
  const eligible = getEligibleMembersForDate(allMembers, effectiveDate);
  const shares = calculateEqualShares(amountPaisa, eligible);
  return {
    _id: id,
    type: TRANSACTION_TYPES.EXPENSE,
    status: opts.status || TRANSACTION_STATUSES.ACTIVE,
    amountPaisa,
    effectiveDate,
    yearMonth: effectiveDate.slice(0, 7),
    paidByMemberId,
    createdByMemberId: opts.createdByMemberId || paidByMemberId,
    eligibleMemberIds: eligible.map((m) => m._id),
    shares
  };
}

describe('Phase 13.6 — Financial Calculation Engine (3/4/5-Member Households, Rounding, History & Corrections)', () => {
  it('computes 3-member household with multiple deposits, uneven division, Paid By payer credit, and negative member balance', () => {
    const m1 = makeMember('m1', 'Arif', '2026-01-01', { role: ROLES.ADMIN });
    const m2 = makeMember('m2', 'Rahim', '2026-01-01');
    const m3 = makeMember('m3', 'Karim', '2026-01-01');
    const members = [m1, m2, m3];

    const transactions = [
      // Multiple deposits across January & February
      makeDeposit('d1', 'm1', 100000, '2026-01-02'), // ৳1,000.00
      makeDeposit('d2', 'm1', 50000, '2026-02-01'),  // ৳500.00  -> Arif total deposit = 150,000
      makeDeposit('d3', 'm2', 20000, '2026-01-05'),  // ৳200.00  -> Rahim total deposit = 20,000
      // Karim has ZERO deposits

      // Uneven expense: 100,001 paisa (৳1,000.01) paid by Karim -> shares: 33,334 + 33,334 + 33,333
      makeExpense('e1', 100001, '2026-01-15', 'm3', members, { createdByMemberId: 'm1' }),
      // Second uneven expense in Feb: 50,000 paisa paid by Rahim -> shares: 16,667 + 16,667 + 16,666
      makeExpense('e2', 50000, '2026-02-10', 'm2', members, { createdByMemberId: 'm3' })
    ];

    assert.equal(calculateTotalDeposits(transactions), 170000);
    assert.equal(calculateTotalExpenses(transactions), 150001);

    // Individual member expense shares (deterministic sorted m1, m2, m3)
    assert.equal(calculateMemberExpenseShare('m1', transactions), 33334 + 16667); // 50,001
    assert.equal(calculateMemberExpenseShare('m2', transactions), 33334 + 16667); // 50,001
    assert.equal(calculateMemberExpenseShare('m3', transactions), 33333 + 16666); // 49,999

    // Member balances = Total Deposits + Expense Payer Credit - Total Expense Shares
    const arifBal = calculateMemberBalance('m1', transactions);
    const rahimBal = calculateMemberBalance('m2', transactions);
    const karimBal = calculateMemberBalance('m3', transactions);

    assert.equal(arifBal.totalExpensePayerCreditPaisa, 0);
    assert.equal(arifBal.currentBalancePaisa, 150000 + 0 - 50001);      // +99,999
    assert.equal(rahimBal.totalExpensePayerCreditPaisa, 50000);
    assert.equal(rahimBal.currentBalancePaisa, 20000 + 50000 - 50001);  // +19,999
    assert.equal(karimBal.totalExpensePayerCreditPaisa, 100001);
    assert.equal(karimBal.currentBalancePaisa, 0 + 100001 - 49999);     // +50,002

    // Household balance === sum of all member balances === totalDeposits + totalExpensePayerCredits - totalExpenses === totalDeposits
    const house = calculateHouseholdBalance(members, transactions);
    assert.equal(house.totalExpensePayerCreditsPaisa, 150001);
    assert.equal(house.totalHouseholdBalancePaisa, 99999 + 19999 + 50002); // +170,000
    assert.equal(house.totalHouseholdBalancePaisa, 170000);

    // Monthly carry-forward without reset: Opening(2026-02) === Closing(2026-01)
    const jan = computeMonthlyCarryForwardReport('2026-01', members, transactions);
    const feb = computeMonthlyCarryForwardReport('2026-02', members, transactions);
    assert.equal(jan.openingBalancePaisa, 0);
    assert.equal(jan.closingBalancePaisa, 120000); // Jan deposits 120,000 + Jan payer credits 100,001 - Jan expenses 100,001
    // Rahim went negative at the end of Jan (20,000 - 33,334 = -13,334) before paying e2 in Feb!
    assert.equal(jan.memberStatements.find((s) => s.memberId === 'm2').closingBalancePaisa, -13334);
    assert.equal(feb.openingBalancePaisa, jan.closingBalancePaisa);
    assert.equal(feb.closingBalancePaisa, 120000 + 50000 + 50000 - 50000); // +170,000
  });

  it('computes 4-member household with deterministic rounding and new member joining later without mutating historical expenses', () => {
    const m1 = makeMember('m1', 'Amina', '2026-01-01');
    const m2 = makeMember('m2', 'Bilal', '2026-01-01');
    const m3 = makeMember('m3', 'Chaya', '2026-01-01');
    const m4 = makeMember('m4', 'Danish', '2026-02-01'); // Joins Feb 1
    const allMembers = [m1, m2, m3, m4];

    // Jan expense (only m1, m2, m3 eligible) -> 90,000 / 3 = 30,000 each
    const janExp = makeExpense('e_jan', 90000, '2026-01-20', 'm1', allMembers);
    // Feb expense (all 4 eligible) -> 10,003 / 4 = 2,501, 2,501, 2,501, 2,500
    const febExp = makeExpense('e_feb', 10003, '2026-02-05', 'm4', allMembers);

    assert.equal(janExp.shares.length, 3);
    assert.deepEqual(
      febExp.shares.map((s) => s.sharePaisa),
      [2501, 2501, 2501, 2500]
    );
    assert.equal(febExp.shares.reduce((s, x) => s + x.sharePaisa, 0), 10003);

    const transactions = [
      makeDeposit('d1', 'm1', 50000, '2026-01-05'),
      makeDeposit('d2', 'm4', 10000, '2026-02-01'),
      janExp,
      febExp
    ];

    // Historical balance as of Jan 31 includes ONLY Jan transactions (m4 has 0 deposit, 0 share)
    const histJan = calculateHistoricalBalance('2026-01-31', allMembers, transactions);
    assert.equal(histJan.transactionCount, 2);
    assert.equal(histJan.totalHouseholdBalancePaisa, 50000); // 50,000 deposit + 90,000 payer credit - 90,000 expense shares
    const danishJan = histJan.memberSummaries.find((s) => s.memberId === 'm4');
    assert.equal(danishJan.totalExpenseSharePaisa, 0);
    assert.equal(danishJan.currentBalancePaisa, 0);

    // Final balance after Feb includes both (Danish paid e_feb = 10,003 -> credit +10,003, share -2,500)
    const histFeb = calculateHistoricalBalance('2026-02-28', allMembers, transactions);
    const danishFeb = histFeb.memberSummaries.find((s) => s.memberId === 'm4');
    assert.equal(danishFeb.totalDepositsPaisa, 10000);
    assert.equal(danishFeb.totalExpensePayerCreditPaisa, 10003);
    assert.equal(danishFeb.totalExpenseSharePaisa, 2500);
    assert.equal(danishFeb.currentBalancePaisa, 10000 + 10003 - 2500);
  });

  it('computes 5-member household uneven expense division and preserves original snapshot during approved amount correction', () => {
    const members = [
      makeMember('m1', 'M1', '2026-01-01'),
      makeMember('m2', 'M2', '2026-01-01'),
      makeMember('m3', 'M3', '2026-01-01'),
      makeMember('m4', 'M4', '2026-01-01'),
      makeMember('m5', 'M5', '2026-01-01')
    ];

    // 10,002 paisa across 5 members -> 2001, 2001, 2000, 2000, 2000 (sum === 10,002, max spread === 1)
    const exp = makeExpense('e5', 10002, '2026-01-10', 'm2', members);
    const shareValues = exp.shares.map((s) => s.sharePaisa);
    assert.deepEqual(shareValues, [2001, 2001, 2000, 2000, 2000]);
    assert.equal(shareValues.reduce((a, b) => a + b, 0), 10002);
    assert.equal(Math.max(...shareValues) - Math.min(...shareValues), 1);

    // Now a 6th member joins on 2026-01-20; correcting ONLY amount of `e5` (still dated 2026-01-10)
    // MUST preserve the original 5 eligible members snapshot (m6 excluded!)
    const membersWithM6 = [...members, makeMember('m6', 'M6', '2026-01-20')];
    const correctedSameDate = recalculateTransactionSharesForCorrection(exp, {
      amountPaisa: 15004,
      allMembers: membersWithM6
    });
    assert.equal(correctedSameDate.shares.length, 5);
    assert.deepEqual(
      correctedSameDate.shares.map((s) => s.sharePaisa),
      [3001, 3001, 3001, 3001, 3000]
    );
    assert.equal(correctedSameDate.shares.reduce((a, b) => a + b.sharePaisa, 0), 15004);

    // Changing date explicitly to 2026-01-25 re-evaluates date-eligible members (now all 6)
    const correctedNewDate = recalculateTransactionSharesForCorrection(exp, {
      amountPaisa: 12000,
      effectiveDate: '2026-01-25',
      allMembers: membersWithM6
    });
    assert.equal(correctedNewDate.shares.length, 6);
    assert.deepEqual(
      correctedNewDate.shares.map((s) => s.sharePaisa),
      [2000, 2000, 2000, 2000, 2000, 2000]
    );
  });
});

describe('Phase 13.6 — Concurrency Protection & Ledger Reconciliation Under Simultaneous Expense Submissions', () => {
  const originals = {};
  let householdId;
  let membersById;
  let transactionsById;
  let auditLogs;

  function makeQuery(result) {
    return {
      session() {
        return this;
      },
      lean() {
        if (!result) return Promise.resolve(null);
        if (Array.isArray(result)) return Promise.resolve(result.map((x) => ({ ...x })));
        return Promise.resolve({ ...result });
      },
      then(resolve, reject) {
        return Promise.resolve(result).then(resolve, reject);
      }
    };
  }

  beforeEach(() => {
    householdId = new mongoose.Types.ObjectId();
    membersById = new Map();
    transactionsById = new Map();
    auditLogs = [];

    for (let i = 1; i <= 4; i += 1) {
      const mid = new mongoose.Types.ObjectId();
      membersById.set(String(mid), {
        _id: mid,
        householdId,
        userId: new mongoose.Types.ObjectId(),
        displayName: `Member ${i}`,
        role: i === 1 ? ROLES.ADMIN : ROLES.MEMBER,
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        totalDepositsPaisa: 100000,
        totalExpenseSharePaisa: 0,
        currentBalancePaisa: 100000
      });
    }

    // Seed initial deposits in transaction ledger matching the 100,000 per member
    for (const m of membersById.values()) {
      const txId = new mongoose.Types.ObjectId();
      transactionsById.set(String(txId), {
        _id: txId,
        householdId,
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        title: 'Opening Deposit',
        amountPaisa: 100000,
        effectiveDate: '2026-01-01',
        yearMonth: '2026-01',
        targetMemberId: m._id,
        targetMemberName: m.displayName
      });
    }

    originals.startSession = mongoose.startSession;
    originals.membershipFind = Membership.find;
    originals.membershipBulkWrite = Membership.bulkWrite;
    originals.txFindOne = Transaction.findOne;
    originals.txFind = Transaction.find;
    originals.txCreate = Transaction.create;
    originals.notificationCreate = Notification.create;
    originals.auditLogCreate = AuditLog.create;

    mongoose.startSession = async () => ({
      async withTransaction(fn) {
        // Introduce async delay to deliberately expose any missing lock race condition
        await new Promise((r) => setTimeout(r, 3));
        await fn();
      },
      async endSession() {}
    });

    Membership.find = (filter) =>
      makeQuery(
        Array.from(membersById.values()).filter(
          (m) => !filter.householdId || String(m.householdId) === String(filter.householdId)
        )
      );

    Membership.bulkWrite = async (ops) => {
      // Simulate realistic async DB write latency
      await new Promise((r) => setTimeout(r, 2));
      for (const op of ops) {
        const existing = membersById.get(String(op.updateOne.filter._id));
        if (existing) Object.assign(existing, op.updateOne.update.$set);
      }
      return { modifiedCount: ops.length };
    };

    Transaction.findOne = (filter) => {
      const found = Array.from(transactionsById.values()).find(
        (t) =>
          String(t.householdId) === String(filter.householdId) &&
          filter.idempotencyKey &&
          t.idempotencyKey === filter.idempotencyKey
      );
      return makeQuery(found || null);
    };

    Transaction.find = (filter) =>
      makeQuery(
        Array.from(transactionsById.values()).filter((t) => {
          if (filter.householdId && String(t.householdId) !== String(filter.householdId)) return false;
          if (filter.status && t.status !== filter.status) return false;
          return true;
        })
      );

    Transaction.create = async (docs) => {
      const created = [];
      for (const raw of docs) {
        const doc = new Transaction(raw);
        await doc.validate();
        const plain = doc.toObject();
        transactionsById.set(String(plain._id), plain);
        created.push({ ...plain, toObject: () => ({ ...plain }) });
      }
      return created;
    };

    Notification.create = async (docs) =>
      (Array.isArray(docs) ? docs : [docs]).map((n) => ({
        ...n,
        eventId: 'evt-concurrent',
        toObject: () => ({ ...n, eventId: 'evt-concurrent' })
      }));

    AuditLog.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      auditLogs.push(...list);
      return list;
    };
  });

  afterEach(() => {
    mongoose.startSession = originals.startSession;
    Membership.find = originals.membershipFind;
    Membership.bulkWrite = originals.membershipBulkWrite;
    Transaction.findOne = originals.txFindOne;
    Transaction.find = originals.txFind;
    Transaction.create = originals.txCreate;
    Notification.create = originals.notificationCreate;
    AuditLog.create = originals.auditLogCreate;
  });

  it('prevents lost updates across 10 simultaneous expense submissions and maintains 0-paisa reconciliation drift', async () => {
    const memberList = Array.from(membersById.values());
    const [m1, m2, m3, m4] = memberList;

    const authFor = (m) => ({
      userId: String(m.userId),
      householdId: String(householdId),
      membershipId: String(m._id),
      membership: m,
      household: { _id: householdId, currencySymbol: '৳' }
    });

    // Submit 10 simultaneous expenses (including uneven amounts) + 2 duplicate idempotency retries
    const amounts = [10001, 5003, 7500, 12002, 3333, 8889, 4000, 9999, 6001, 13272];
    const expectedNewExpensesTotal = amounts.reduce((a, b) => a + b, 0); // 80,000 paisa

    const submissions = [
      ...amounts.map((amountPaisa, idx) => {
        const creator = memberList[idx % 4];
        const payer = memberList[(idx + 1) % 4];
        return createExpenseTransaction(
          authFor(creator),
          {
            title: `Concurrent Expense #${idx + 1}`,
            amountPaisa,
            effectiveDate: '2026-03-12',
            paidByMemberId: String(payer._id),
            idempotencyKey: `conc-key-${idx + 1}`
          },
          null,
          `req-${idx + 1}`
        );
      }),
      // Duplicate simultaneous submission of expense #1 (must deduplicate cleanly!)
      createExpenseTransaction(
        authFor(m1),
        {
          title: 'Concurrent Expense #1',
          amountPaisa: 10001,
          effectiveDate: '2026-03-12',
          paidByMemberId: String(m2._id),
          idempotencyKey: 'conc-key-1'
        },
        null,
        'req-dup-1'
      )
    ];

    const results = await Promise.all(submissions);
    const createdCount = results.filter((r) => !r.deduplicated).length;
    const deduplicatedCount = results.filter((r) => r.deduplicated).length;
    assert.equal(createdCount, 10);
    assert.equal(deduplicatedCount, 1);

    // Verify zero drift between cached Membership balances and immutable Transaction ledger
    const reconciliation = verifyLedgerReconciliation(
      Array.from(membersById.values()),
      Array.from(transactionsById.values())
    );
    assert.equal(reconciliation.isBalanced, true);
    assert.equal(reconciliation.householdBalanceMatchesNet, true);
    assert.equal(reconciliation.computed.totalDepositsPaisa, 400000);
    assert.equal(reconciliation.computed.totalExpensePayerCreditsPaisa, expectedNewExpensesTotal);
    assert.equal(reconciliation.computed.totalExpensesPaisa, expectedNewExpensesTotal);
    assert.equal(reconciliation.computed.totalHouseholdBalancePaisa, 400000);

    // Simulate cache corruption on m3 and verify reconcileAndPersistHouseholdBalances repairs it + logs audit
    m3.currentBalancePaisa = -999999;
    const repaired = await reconcileAndPersistHouseholdBalances(householdId, {
      actorUserId: m1.userId,
      actorMemberId: m1._id,
      actorName: m1.displayName,
      requestId: 'req-reconcile'
    });
    assert.equal(repaired.wasBalancedBefore, false);
    assert.equal(repaired.repairedCount, 1);
    assert.equal(repaired.householdBalanceMatchesNet, true);
    assert.equal(
      verifyLedgerReconciliation(
        Array.from(membersById.values()),
        Array.from(transactionsById.values())
      ).isBalanced,
      true
    );
    assert.equal(auditLogs.some((a) => a.action === AUDIT_ACTIONS.LEDGER_RECONCILED), true);
  });
});
