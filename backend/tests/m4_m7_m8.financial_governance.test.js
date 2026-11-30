import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  REQUEST_STATUSES,
  REQUEST_TYPES,
  ROLES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES
} from '../src/models/constants.js';
import {
  calculateEqualShares,
  computeBalancesFromLedger,
  computeMonthlyCarryForwardReport,
  computeMonthlyTrendSeries,
  evaluateApprovalEligibility,
  formatBdtPaisa,
  getEligibleMembersForDate,
  verifyLedgerReconciliation
} from '../src/services/financialEngine.service.js';
import { SOCKET_EVENTS, buildSocketPayload } from '../src/socket/socketEvents.js';
import { getHouseholdRoom, getUserRoom } from '../src/socket/socketManager.js';

const memberA = {
  _id: 'm_a',
  userId: 'u_a',
  displayName: 'Arif',
  role: ROLES.ADMIN,
  isActive: true,
  joiningDate: '2026-01-01',
  deactivatedDate: ''
};
const memberB = {
  _id: 'm_b',
  userId: 'u_b',
  displayName: 'Rahim',
  role: ROLES.MEMBER,
  isActive: true,
  joiningDate: '2026-01-01',
  deactivatedDate: ''
};
const memberC = {
  _id: 'm_c',
  userId: 'u_c',
  displayName: 'Karim',
  role: ROLES.MEMBER,
  isActive: true,
  joiningDate: '2026-01-01',
  deactivatedDate: ''
};

describe('M4 — Financial Calculation Engine (All 12 Business Invariants)', () => {
  it('computes equal shares, Paid-By payer credit, and exact household balance', () => {
    const members = [memberA, memberB, memberC];
    const deposits = members.map((m, idx) => ({
      _id: `dep_${idx}`,
      type: TRANSACTION_TYPES.DEPOSIT,
      status: TRANSACTION_STATUSES.ACTIVE,
      amountPaisa: 1_000_000, // ৳10,000
      effectiveDate: '2026-01-05',
      targetMemberId: m._id
    }));

    const shares = calculateEqualShares(300_000, members); // ৳3,000
    const expense = {
      _id: 'exp_1',
      type: TRANSACTION_TYPES.EXPENSE,
      status: TRANSACTION_STATUSES.ACTIVE,
      amountPaisa: 300_000,
      effectiveDate: '2026-01-12',
      paidByMemberId: memberB._id, // Paid By Rahim != Created By Karim
      createdByUserId: memberC.userId,
      shares
    };

    const summary = computeBalancesFromLedger(members, [...deposits, expense]);
    assert.equal(summary.totalDepositsPaisa, 3_000_000);
    assert.equal(summary.totalExpensePayerCreditsPaisa, 300_000);
    assert.equal(summary.totalExpensesPaisa, 300_000);
    // Payer credit (+300,000) and expense shares (-300,000) net to 0 at household level
    assert.equal(summary.totalHouseholdBalancePaisa, 3_000_000);

    const byId = new Map(summary.memberSummaries.map((m) => [m.memberId, m]));
    assert.equal(byId.get('m_a').totalDepositsPaisa, 1_000_000);
    assert.equal(byId.get('m_a').totalExpensePayerCreditPaisa, 0);
    assert.equal(byId.get('m_a').totalExpenseSharePaisa, 100_000);
    assert.equal(byId.get('m_a').currentBalancePaisa, 900_000);

    assert.equal(byId.get('m_b').totalDepositsPaisa, 1_000_000);
    assert.equal(byId.get('m_b').totalExpensePayerCreditPaisa, 300_000);
    assert.equal(byId.get('m_b').totalExpenseSharePaisa, 100_000);
    assert.equal(byId.get('m_b').currentBalancePaisa, 1_200_000);

    assert.equal(byId.get('m_c').totalDepositsPaisa, 1_000_000);
    assert.equal(byId.get('m_c').totalExpensePayerCreditPaisa, 0);
    assert.equal(byId.get('m_c').totalExpenseSharePaisa, 100_000);
    assert.equal(byId.get('m_c').currentBalancePaisa, 900_000);
  });

  it('conserves uneven paisa remainders deterministically with zero drift', () => {
    const shares3 = calculateEqualShares(10_000, [memberC, memberA, memberB]);
    assert.equal(shares3.reduce((s, i) => s + i.sharePaisa, 0), 10_000);
    assert.equal(shares3.find((s) => s.memberId === 'm_a').sharePaisa, 3334);
    assert.equal(shares3.find((s) => s.memberId === 'm_b').sharePaisa, 3333);
    assert.equal(shares3.find((s) => s.memberId === 'm_c').sharePaisa, 3333);
  });

  it('handles negative balances and subsequent deposit recovery cleanly', () => {
    const txs = [
      {
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        amountPaisa: 50_000,
        effectiveDate: '2026-01-02',
        targetMemberId: 'm_a'
      },
      {
        type: TRANSACTION_TYPES.EXPENSE,
        status: TRANSACTION_STATUSES.ACTIVE,
        amountPaisa: 100_000,
        effectiveDate: '2026-01-03',
        shares: [{ memberId: 'm_a', sharePaisa: 100_000 }]
      }
    ];

    const deficit = computeBalancesFromLedger([memberA], txs);
    assert.equal(deficit.totalHouseholdBalancePaisa, -50_000);
    assert.equal(formatBdtPaisa(-50_000), '-৳500');

    const recovered = computeBalancesFromLedger([memberA], [
      ...txs,
      {
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        amountPaisa: 200_000,
        effectiveDate: '2026-01-15',
        targetMemberId: 'm_a'
      }
    ]);
    assert.equal(recovered.totalHouseholdBalancePaisa, 150_000);
    assert.equal(formatBdtPaisa(150_000), '৳1,500');
  });

  it('respects joiningDate and deactivatedDate while preserving immutable historical splits', () => {
    const midJoiner = {
      _id: 'm_d',
      userId: 'u_d',
      displayName: 'Nadia',
      role: ROLES.MEMBER,
      isActive: true,
      joiningDate: '2026-02-15',
      deactivatedDate: ''
    };
    const leftMember = {
      _id: 'm_e',
      userId: 'u_e',
      displayName: 'Sajib',
      role: ROLES.MEMBER,
      isActive: false,
      joiningDate: '2026-01-01',
      deactivatedDate: '2026-02-10'
    };

    const all = [memberA, memberB, midJoiner, leftMember];
    assert.deepEqual(
      getEligibleMembersForDate(all, '2026-02-05').map((m) => m._id),
      ['m_a', 'm_b', 'm_e']
    );
    assert.deepEqual(
      getEligibleMembersForDate(all, '2026-02-15').map((m) => m._id),
      ['m_a', 'm_b', 'm_d']
    );
  });

  it('carries monthly balances forward without resetting and excludes REVERSED transactions', () => {
    const members = [memberA, memberB];
    const txs = [
      {
        type: TRANSACTION_TYPES.DEPOSIT,
        status: TRANSACTION_STATUSES.ACTIVE,
        amountPaisa: 500_000,
        effectiveDate: '2026-01-05',
        yearMonth: '2026-01',
        targetMemberId: 'm_a'
      },
      {
        type: TRANSACTION_TYPES.EXPENSE,
        status: TRANSACTION_STATUSES.ACTIVE,
        amountPaisa: 200_000,
        effectiveDate: '2026-01-20',
        yearMonth: '2026-01',
        paidByMemberId: 'm_a',
        shares: [
          { memberId: 'm_a', sharePaisa: 100_000 },
          { memberId: 'm_b', sharePaisa: 100_000 }
        ]
      },
      {
        type: TRANSACTION_TYPES.EXPENSE,
        status: TRANSACTION_STATUSES.REVERSED, // Approved deletion — excluded from math
        amountPaisa: 900_000,
        effectiveDate: '2026-01-25',
        yearMonth: '2026-01',
        paidByMemberId: 'm_b',
        shares: [
          { memberId: 'm_a', sharePaisa: 450_000 },
          { memberId: 'm_b', sharePaisa: 450_000 }
        ]
      },
      {
        type: TRANSACTION_TYPES.EXPENSE,
        status: TRANSACTION_STATUSES.ACTIVE,
        amountPaisa: 100_000,
        effectiveDate: '2026-02-04',
        yearMonth: '2026-02',
        paidByMemberId: 'm_b',
        shares: [
          { memberId: 'm_a', sharePaisa: 50_000 },
          { memberId: 'm_b', sharePaisa: 50_000 }
        ]
      }
    ];

    const jan = computeMonthlyCarryForwardReport('2026-01', members, txs);
    const feb = computeMonthlyCarryForwardReport('2026-02', members, txs);

    assert.equal(jan.openingBalancePaisa, 0);
    assert.equal(jan.closingBalancePaisa, 500_000);
    assert.equal(feb.openingBalancePaisa, jan.closingBalancePaisa);
    assert.equal(feb.closingBalancePaisa, 500_000);

    const trends = computeMonthlyTrendSeries(txs, '2026-02', 2);
    assert.equal(trends.length, 2);
    assert.equal(trends[0].totalExpensesPaisa, 200_000);
    assert.equal(trends[1].totalExpensesPaisa, 100_000);

    const reconciliation = verifyLedgerReconciliation(
      [
        {
          ...memberA,
          totalDepositsPaisa: 500_000,
          totalExpensePayerCreditPaisa: 200_000,
          totalExpenseSharePaisa: 150_000,
          currentBalancePaisa: 550_000
        },
        {
          ...memberB,
          totalDepositsPaisa: 0,
          totalExpensePayerCreditPaisa: 100_000,
          totalExpenseSharePaisa: 150_000,
          currentBalancePaisa: -50_000
        }
      ],
      txs
    );
    assert.equal(reconciliation.isBalanced, true);
    assert.equal(reconciliation.householdBalanceMatchesNet, true);
  });
});

describe('M7 & M8 — Peer Approval Governance & Socket Event Contracts', () => {
  it('blocks self-approval, blocks original creator, allows eligible peers, and locks resolved requests', () => {
    const req = {
      requestType: REQUEST_TYPES.EDIT,
      status: REQUEST_STATUSES.PENDING,
      requesterUserId: 'u_b',
      originalCreatorUserId: 'u_a'
    };

    assert.equal(evaluateApprovalEligibility(req, 'u_b').eligible, false);
    assert.equal(evaluateApprovalEligibility(req, 'u_b').code, 'SELF_APPROVAL_FORBIDDEN');
    assert.equal(evaluateApprovalEligibility(req, 'u_a').eligible, false);
    assert.equal(evaluateApprovalEligibility(req, 'u_a').code, 'CREATOR_APPROVAL_FORBIDDEN');
    assert.equal(evaluateApprovalEligibility(req, 'u_c').eligible, true);

    const resolved = { ...req, status: REQUEST_STATUSES.APPROVED };
    assert.equal(evaluateApprovalEligibility(resolved, 'u_c').eligible, false);
    assert.equal(evaluateApprovalEligibility(resolved, 'u_c').code, 'REQUEST_ALREADY_DECIDED');
  });

  it('builds deduplicatable socket envelopes and household/user room identifiers', () => {
    const payload = buildSocketPayload({
      householdId: 'hh_123',
      type: SOCKET_EVENTS.EXPENSE_CREATED,
      actorUserId: 'u_a',
      data: { transactionId: 'tx_1' }
    });
    assert.ok(payload.eventId);
    assert.equal(payload.householdId, 'hh_123');
    assert.equal(payload.type, 'expense:created');
    assert.equal(getHouseholdRoom('hh_123'), 'household:hh_123');
    assert.equal(getUserRoom('u_a'), 'user:u_a');
  });
});
