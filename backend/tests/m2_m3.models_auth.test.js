import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import mongoose from 'mongoose';
import {
  ApprovalRequest,
  Household,
  Membership,
  REQUEST_STATUSES,
  REQUEST_TYPES,
  ROLES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction,
  User
} from '../src/models/index.js';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken
} from '../src/services/token.service.js';

const oid = () => new mongoose.Types.ObjectId();

const jwtConfig = {
  accessSecret: 'unit-test-access-secret-minimum-32-characters-001',
  refreshSecret: 'unit-test-refresh-secret-minimum-32-characters-002',
  accessExpiresIn: '15m',
  refreshExpiresIn: '30d'
};

describe('M2 — Mongoose Schemas & Domain Invariants', () => {
  it('validates Household with BDT defaults and auto-generated invite code', async () => {
    const household = new Household({
      name: 'Dhaka Residence',
      createdByUserId: oid()
    });
    await household.validate();
    assert.equal(household.currencyCode, 'BDT');
    assert.equal(household.currencySymbol, '৳');
    assert.equal(household.inviteCode.length, 8);
  });

  it('sanitizes passwordHash and refreshTokens out of User JSON output', () => {
    const user = new User({
      fullName: 'Arif Mahamud',
      email: 'arif@example.com',
      passwordHash: '$2a$12$hashedvalueplaceholder',
      refreshTokens: [{ tokenHash: 'abc', expiresAt: new Date(Date.now() + 60000) }]
    });
    const json = user.toJSON();
    assert.equal(json.passwordHash, undefined);
    assert.equal(json.refreshTokens, undefined);
    assert.equal(json.email, 'arif@example.com');
  });

  it('rejects EXPENSE Transaction when shares do not sum exactly to amountPaisa', async () => {
    const m1 = oid();
    const m2 = oid();
    const u1 = oid();
    const u2 = oid();

    const invalidTx = new Transaction({
      householdId: oid(),
      type: TRANSACTION_TYPES.EXPENSE,
      status: TRANSACTION_STATUSES.ACTIVE,
      title: 'Electricity Bill',
      amountPaisa: 10000,
      effectiveDate: '2026-03-10',
      paidByMemberId: m1,
      paidByName: 'Arif',
      createdByUserId: u1,
      createdByMemberId: m1,
      createdByName: 'Arif',
      eligibleMemberIds: [m1, m2],
      shares: [
        { memberId: m1, userId: u1, memberName: 'Arif', sharePaisa: 4000 },
        { memberId: m2, userId: u2, memberName: 'Rahim', sharePaisa: 5000 }
      ]
    });

    await assert.rejects(() => invalidTx.validate(), /Sum of expense shares/);
  });

  it('allows negative currentBalancePaisa on Membership without validation errors', async () => {
    const membership = new Membership({
      householdId: oid(),
      userId: oid(),
      displayName: 'Rahim',
      role: ROLES.MEMBER,
      isActive: true,
      joiningDate: '2026-01-01',
      totalDepositsPaisa: 50000,
      totalExpenseSharePaisa: 100000,
      currentBalancePaisa: -50000
    });
    await membership.validate();
    assert.equal(membership.currentBalancePaisa, -50000);
  });

  it('blocks self-approval and original-creator approval at ApprovalRequest schema level', async () => {
    const requesterUid = oid();
    const creatorUid = oid();
    const peerUid = oid();

    const base = {
      householdId: oid(),
      transactionId: oid(),
      requestType: REQUEST_TYPES.DELETE,
      status: REQUEST_STATUSES.PENDING,
      reason: 'Duplicate grocery entry',
      requesterUserId: requesterUid,
      requesterMemberId: oid(),
      requesterName: 'Rahim',
      originalCreatorUserId: creatorUid,
      originalCreatorName: 'Arif',
      originalSnapshot: {
        type: TRANSACTION_TYPES.EXPENSE,
        title: 'Groceries',
        amountPaisa: 300000,
        effectiveDate: '2026-03-01'
      }
    };

    const selfApprove = new ApprovalRequest({ ...base, reviewerUserId: requesterUid });
    await assert.rejects(() => selfApprove.validate(), /Requester cannot approve/);

    const creatorApprove = new ApprovalRequest({ ...base, reviewerUserId: creatorUid });
    await assert.rejects(() => creatorApprove.validate(), /Original transaction creator cannot approve/);

    const peerApprove = new ApprovalRequest({ ...base, reviewerUserId: peerUid });
    await peerApprove.validate();
  });
});

describe('M3 — JWT Token Signing, Verification & Hashing', () => {
  it('signs and verifies access & refresh tokens with strict type enforcement', () => {
    const userId = oid();
    const householdId = oid();
    const membershipId = oid();

    const access = signAccessToken(
      { userId, householdId, membershipId, role: ROLES.ADMIN, tokenVersion: 2 },
      jwtConfig
    );
    const decodedAccess = verifyAccessToken(access, jwtConfig);
    assert.equal(decodedAccess.sub, String(userId));
    assert.equal(decodedAccess.hid, String(householdId));
    assert.equal(decodedAccess.role, ROLES.ADMIN);
    assert.equal(decodedAccess.tv, 2);

    const refresh = signRefreshToken({ userId, tokenVersion: 2 }, jwtConfig);
    const decodedRefresh = verifyRefreshToken(refresh.token, jwtConfig);
    assert.equal(decodedRefresh.sub, String(userId));
    assert.equal(hashToken(refresh.token), refresh.tokenHash);

    // Cross-type token rejection
    assert.throws(() => verifyAccessToken(refresh.token, jwtConfig), /Invalid authentication token/);
    assert.throws(() => verifyRefreshToken(access, jwtConfig), /Invalid refresh token/);
  });
});
