import { runInTransaction } from '../config/database.js';
import {
  AUDIT_ACTIONS,
  ApprovalRequest,
  AuditLog,
  Membership,
  NOTIFICATION_TYPES,
  Notification,
  REQUEST_STATUSES,
  REQUEST_TYPES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  Transaction
} from '../models/index.js';
import {
  evaluateApprovalEligibility,
  isMemberEligibleOnDate,
  recalculateHouseholdBalancesInSession,
  recalculateTransactionSharesForCorrection,
  withHouseholdFinancialLock
} from './financialEngine.service.js';
import { SOCKET_EVENTS } from '../socket/socketEvents.js';
import { emitHouseholdEvent } from '../socket/socketManager.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError
} from '../utils/AppError.js';

function buildOriginalSnapshot(tx) {
  return {
    type: tx.type,
    title: tx.title,
    description: tx.description || '',
    amountPaisa: tx.amountPaisa,
    effectiveDate: tx.effectiveDate,
    paidByMemberId: tx.paidByMemberId || null,
    paidByName: tx.paidByName || '',
    payerCreditPaisa:
      tx.type === TRANSACTION_TYPES.EXPENSE
        ? tx.payerCreditPaisa ?? tx.amountPaisa
        : 0,
    payerCombinedGroupId: tx.payerCombinedGroupId || null,
    targetMemberId: tx.targetMemberId || null,
    targetMemberName: tx.targetMemberName || ''
  };
}

/**
 * Any household member may submit an EDIT request on an ACTIVE transaction.
 * The original transaction remains untouched until approved by an eligible peer.
 */
export async function submitEditRequest(authContext, payload, requestId = '') {
  const committed = await withHouseholdFinancialLock(authContext.householdId, () =>
    runInTransaction(async (session) => {
      const tx = await Transaction.findOne({
        _id: payload.transactionId,
        householdId: authContext.householdId
      }).session(session);

      if (!tx) throw new NotFoundError('Target transaction not found');
      if (tx.status !== TRANSACTION_STATUSES.ACTIVE) {
        throw new ValidationError('Only ACTIVE transactions can be edited');
      }
      if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
        throw new ValidationError('System balance settlement transfers cannot be edited');
      }

      const existingPending = await ApprovalRequest.findOne({
        householdId: authContext.householdId,
        transactionId: tx._id,
        status: REQUEST_STATUSES.PENDING
      }).session(session);

      if (existingPending) {
        throw new ConflictError('A pending approval request already exists for this transaction');
      }

      const proposedChanges = { ...payload.proposedChanges };

      const targetEffectiveDate = proposedChanges.effectiveDate || tx.effectiveDate;

      if (proposedChanges.paidByMemberId) {
        if (tx.type !== TRANSACTION_TYPES.EXPENSE) {
          throw new ValidationError('paidByMemberId applies only to EXPENSE transactions');
        }
        const paidByMember = await Membership.findOne({
          _id: proposedChanges.paidByMemberId,
          householdId: authContext.householdId
        })
          .session(session)
          .lean();
        if (!paidByMember) {
          throw new NotFoundError('Proposed Paid By member not found in this household');
        }
        if (!isMemberEligibleOnDate(paidByMember, targetEffectiveDate)) {
          throw new ValidationError(
            `Proposed Paid By member (${paidByMember.displayName}) was not an eligible active member on ${targetEffectiveDate}.`
          );
        }
        proposedChanges.paidByName = paidByMember.displayName;
      } else if (
        tx.type === TRANSACTION_TYPES.EXPENSE &&
        proposedChanges.effectiveDate &&
        proposedChanges.effectiveDate !== tx.effectiveDate &&
        tx.paidByMemberId
      ) {
        const currentPayer = await Membership.findOne({
          _id: tx.paidByMemberId,
          householdId: authContext.householdId
        })
          .session(session)
          .lean();
        if (currentPayer && !isMemberEligibleOnDate(currentPayer, targetEffectiveDate)) {
          throw new ValidationError(
            `Current Paid By member (${currentPayer.displayName}) was not an eligible active member on ${targetEffectiveDate}. Please select an eligible payer.`
          );
        }
      }

      if (
        tx.type === TRANSACTION_TYPES.EXPENSE &&
        ((proposedChanges.effectiveDate && proposedChanges.effectiveDate !== tx.effectiveDate) ||
          (proposedChanges.amountPaisa !== undefined && proposedChanges.amountPaisa !== tx.amountPaisa))
      ) {
        const allMembers = await Membership.find({ householdId: authContext.householdId })
          .session(session)
          .lean();
        recalculateTransactionSharesForCorrection(tx, {
          amountPaisa: proposedChanges.amountPaisa,
          effectiveDate: proposedChanges.effectiveDate,
          allMembers
        });
      }

      let approvalReq;
      try {
        [approvalReq] = await ApprovalRequest.create(
          [
            {
              householdId: authContext.householdId,
              transactionId: tx._id,
              requestType: REQUEST_TYPES.EDIT,
              status: REQUEST_STATUSES.PENDING,
              reason: payload.reason,
              requesterUserId: authContext.userId,
              requesterMemberId: authContext.membershipId,
              requesterName: authContext.membership.displayName,
              originalCreatorUserId: tx.createdByUserId,
              originalCreatorName: tx.createdByName,
              originalSnapshot: buildOriginalSnapshot(tx),
              proposedChanges
            }
          ],
          { session }
        );
      } catch (err) {
        if (err?.code === 11000) {
          throw new ConflictError('A pending approval request already exists for this transaction');
        }
        throw err;
      }

    const [notification] = await Notification.create(
      [
        {
          householdId: authContext.householdId,
          type: NOTIFICATION_TYPES.REQUEST_SUBMITTED,
          title: 'Edit Approval Requested',
          message: `${authContext.membership.displayName} requested an edit to "${tx.title}".`,
          actorUserId: authContext.userId,
          actorName: authContext.membership.displayName,
          referenceType: 'APPROVAL_REQUEST',
          referenceId: approvalReq._id,
          readByUserIds: [authContext.userId]
        }
      ],
      { session }
    );

    await AuditLog.create(
      [
        {
          householdId: authContext.householdId,
          action: AUDIT_ACTIONS.EDIT_REQUEST_SUBMITTED,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'APPROVAL_REQUEST',
          targetId: approvalReq._id,
          summary: `Submitted edit request for "${tx.title}"`,
          beforeState: buildOriginalSnapshot(tx),
          afterState: proposedChanges,
          requestId
        }
      ],
      { session }
    );

      return {
        approvalRequest: approvalReq.toObject(),
        notification: notification.toObject()
      };
    })
  );

  const reqIdStr = String(committed.approvalRequest._id);
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.APPROVAL_CREATED,
    { request: committed.approvalRequest },
    { actorUserId: authContext.userId, eventId: `approval:${reqIdStr}:created` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.NOTIFICATION_CREATED,
    { notification: committed.notification },
    { actorUserId: authContext.userId, eventId: committed.notification.eventId }
  );

  return committed.approvalRequest;
}

/**
 * Any household member may submit a DELETE (reversal) request on an ACTIVE transaction.
 * No silent hard deletion ever occurs.
 */
export async function submitDeleteRequest(authContext, payload, requestId = '') {
  const committed = await withHouseholdFinancialLock(authContext.householdId, () =>
    runInTransaction(async (session) => {
      const tx = await Transaction.findOne({
        _id: payload.transactionId,
        householdId: authContext.householdId
      }).session(session);

      if (!tx) throw new NotFoundError('Target transaction not found');
      if (tx.status !== TRANSACTION_STATUSES.ACTIVE) {
        throw new ValidationError('Only ACTIVE transactions can be reversed');
      }
      if (tx.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
        throw new ValidationError('System balance settlement transfers cannot be deleted');
      }

      const existingPending = await ApprovalRequest.findOne({
        householdId: authContext.householdId,
        transactionId: tx._id,
        status: REQUEST_STATUSES.PENDING
      }).session(session);

      if (existingPending) {
        throw new ConflictError('A pending approval request already exists for this transaction');
      }

      let approvalReq;
      try {
        [approvalReq] = await ApprovalRequest.create(
          [
            {
              householdId: authContext.householdId,
              transactionId: tx._id,
              requestType: REQUEST_TYPES.DELETE,
              status: REQUEST_STATUSES.PENDING,
              reason: payload.reason,
              requesterUserId: authContext.userId,
              requesterMemberId: authContext.membershipId,
              requesterName: authContext.membership.displayName,
              originalCreatorUserId: tx.createdByUserId,
              originalCreatorName: tx.createdByName,
              originalSnapshot: buildOriginalSnapshot(tx),
              proposedChanges: null
            }
          ],
          { session }
        );
      } catch (err) {
        if (err?.code === 11000) {
          throw new ConflictError('A pending approval request already exists for this transaction');
        }
        throw err;
      }

    const [notification] = await Notification.create(
      [
        {
          householdId: authContext.householdId,
          type: NOTIFICATION_TYPES.REQUEST_SUBMITTED,
          title: 'Delete Approval Requested',
          message: `${authContext.membership.displayName} requested deletion of "${tx.title}".`,
          actorUserId: authContext.userId,
          actorName: authContext.membership.displayName,
          referenceType: 'APPROVAL_REQUEST',
          referenceId: approvalReq._id,
          readByUserIds: [authContext.userId]
        }
      ],
      { session }
    );

    await AuditLog.create(
      [
        {
          householdId: authContext.householdId,
          action: AUDIT_ACTIONS.DELETE_REQUEST_SUBMITTED,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'APPROVAL_REQUEST',
          targetId: approvalReq._id,
          summary: `Submitted delete request for "${tx.title}"`,
          beforeState: buildOriginalSnapshot(tx),
          requestId
        }
      ],
      { session }
    );

      return {
        approvalRequest: approvalReq.toObject(),
        notification: notification.toObject()
      };
    })
  );

  const reqIdStr = String(committed.approvalRequest._id);
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.APPROVAL_CREATED,
    { request: committed.approvalRequest },
    { actorUserId: authContext.userId, eventId: `approval:${reqIdStr}:created` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.NOTIFICATION_CREATED,
    { notification: committed.notification },
    { actorUserId: authContext.userId, eventId: committed.notification.eventId }
  );

  return committed.approvalRequest;
}

/**
 * Lists approval requests for the household with computed viewer eligibility flag.
 */
export async function listApprovalRequests(authContext, { page = 1, limit = 25, status }) {
  const filter = { householdId: authContext.householdId };
  if (status) filter.status = status;

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    ApprovalRequest.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ApprovalRequest.countDocuments(filter)
  ]);

  const enriched = items.map((reqDoc) => ({
    ...reqDoc,
    viewerEligibility: evaluateApprovalEligibility(reqDoc, authContext.userId)
  }));

  return { items: enriched, page, limit, total };
}

export async function getApprovalRequestDetails(authContext, approvalRequestId) {
  const reqDoc = await ApprovalRequest.findOne({
    _id: approvalRequestId,
    householdId: authContext.householdId
  }).lean();

  if (!reqDoc) throw new NotFoundError('Approval request not found');

  const transaction = await Transaction.findOne({
    _id: reqDoc.transactionId,
    householdId: authContext.householdId
  }).lean();

  return {
    request: {
      ...reqDoc,
      viewerEligibility: evaluateApprovalEligibility(reqDoc, authContext.userId)
    },
    transaction
  };
}

/**
 * Atomically approves a PENDING request:
 * - Enforces peer governance (NEVER requester, NEVER original transaction creator).
 * - Uses atomic conditional update (`status: PENDING`) to prevent concurrent double-approval.
 * - For EDIT: updates transaction fields and recomputes equal shares if amount/date changed.
 * - For DELETE: marks transaction `REVERSED` (never hard-deletes).
 * - Recalculates all member & household balances inside the same ACID session.
 */
export async function approveTransactionRequest(authContext, approvalRequestId, decisionNote = '', requestId = '') {
  const committed = await withHouseholdFinancialLock(authContext.householdId, () =>
    runInTransaction(async (session) => {
      const existing = await ApprovalRequest.findOne({
        _id: approvalRequestId,
        householdId: authContext.householdId
      }).session(session);

    if (!existing) throw new NotFoundError('Approval request not found');

    const eligibility = evaluateApprovalEligibility(existing, authContext.userId);
    if (!eligibility.eligible) {
      if (eligibility.code === 'REQUEST_ALREADY_DECIDED') {
        throw new ConflictError(eligibility.reason);
      }
      throw new AuthorizationError(eligibility.reason);
    }

    const now = new Date();
    const claimed = await ApprovalRequest.findOneAndUpdate(
      {
        _id: existing._id,
        householdId: authContext.householdId,
        status: REQUEST_STATUSES.PENDING
      },
      {
        $set: {
          status: REQUEST_STATUSES.APPROVED,
          reviewerUserId: authContext.userId,
          reviewerMemberId: authContext.membershipId,
          reviewerName: authContext.membership.displayName,
          decisionNote,
          decidedAt: now
        }
      },
      { new: true, session }
    );

    if (!claimed) {
      throw new ConflictError('This approval request was already decided concurrently');
    }

    const tx = await Transaction.findOne({
      _id: claimed.transactionId,
      householdId: authContext.householdId
    }).session(session);

    if (!tx || tx.status !== TRANSACTION_STATUSES.ACTIVE) {
      throw new ConflictError('Target transaction is no longer active');
    }

    const beforeTxState = buildOriginalSnapshot(tx);

    if (claimed.requestType === REQUEST_TYPES.DELETE) {
      tx.status = TRANSACTION_STATUSES.REVERSED;
      tx.reversedAt = now;
      tx.reversedByRequestId = claimed._id;
      tx.lastApprovalRequestId = claimed._id;
      tx.revisionCount += 1;
      await tx.save({ session });
    } else {
      const changes = claimed.proposedChanges || {};
      const dateChanged = Boolean(changes.effectiveDate && changes.effectiveDate !== tx.effectiveDate);
      const amountChanged = Boolean(changes.amountPaisa && changes.amountPaisa !== tx.amountPaisa);

      if (tx.type === TRANSACTION_TYPES.EXPENSE && (dateChanged || amountChanged)) {
        const allMembers = await Membership.find({ householdId: authContext.householdId })
          .session(session)
          .lean();

        const recalculated = recalculateTransactionSharesForCorrection(tx, {
          amountPaisa: changes.amountPaisa,
          effectiveDate: changes.effectiveDate,
          allMembers
        });

        tx.amountPaisa = recalculated.amountPaisa;
        tx.effectiveDate = recalculated.effectiveDate;
        tx.yearMonth = recalculated.yearMonth;
        tx.eligibleMemberIds = recalculated.eligibleMemberIds;
        tx.shares = recalculated.shares;
      } else {
        if (changes.amountPaisa !== undefined) tx.amountPaisa = changes.amountPaisa;
        if (changes.effectiveDate !== undefined) {
          tx.effectiveDate = changes.effectiveDate;
          tx.yearMonth = changes.effectiveDate.slice(0, 7);
        }
      }

      if (changes.title !== undefined) tx.title = changes.title;
      if (changes.description !== undefined) tx.description = changes.description;
      if (tx.type === TRANSACTION_TYPES.EXPENSE) {
        if (changes.paidByMemberId) {
          const updatedPayer = await Membership.findOne({
            _id: changes.paidByMemberId,
            householdId: authContext.householdId
          })
            .session(session)
            .lean();
          if (!updatedPayer) {
            throw new NotFoundError('Proposed Paid By member not found in this household');
          }
          if (!isMemberEligibleOnDate(updatedPayer, tx.effectiveDate)) {
            throw new ValidationError(
              `Proposed Paid By member (${updatedPayer.displayName}) was not an eligible active member on ${tx.effectiveDate}.`
            );
          }
          tx.paidByMemberId = updatedPayer._id;
          tx.paidByName = updatedPayer.displayName;
          tx.payerCombinedGroupId = updatedPayer.activeCombinedGroupId || null;
        } else if (dateChanged && tx.paidByMemberId) {
          const currentPayer = await Membership.findOne({
            _id: tx.paidByMemberId,
            householdId: authContext.householdId
          })
            .session(session)
            .lean();
          if (!currentPayer || !isMemberEligibleOnDate(currentPayer, tx.effectiveDate)) {
            throw new ValidationError(
              `Existing Paid By member (${tx.paidByName || 'Member'}) was not an eligible active member on ${tx.effectiveDate}.`
            );
          }
        }
        tx.payerCreditPaisa = tx.amountPaisa;
      }

      tx.lastApprovalRequestId = claimed._id;
      tx.revisionCount += 1;
      await tx.save({ session });
    }

    const summary = await recalculateHouseholdBalancesInSession(authContext.householdId, session);

    const [notification] = await Notification.create(
      [
        {
          householdId: authContext.householdId,
          type: NOTIFICATION_TYPES.REQUEST_APPROVED,
          title: `${claimed.requestType} Request Approved`,
          message: `${authContext.membership.displayName} approved the ${claimed.requestType.toLowerCase()} request for "${tx.title}". Balances recalculated.`,
          actorUserId: authContext.userId,
          actorName: authContext.membership.displayName,
          referenceType: 'APPROVAL_REQUEST',
          referenceId: claimed._id,
          readByUserIds: [authContext.userId]
        }
      ],
      { session }
    );

    await AuditLog.create(
      [
        {
          householdId: authContext.householdId,
          action: AUDIT_ACTIONS.REQUEST_APPROVED,
          actorUserId: authContext.userId,
          actorMemberId: authContext.membershipId,
          actorName: authContext.membership.displayName,
          targetType: 'APPROVAL_REQUEST',
          targetId: claimed._id,
          summary: `Approved ${claimed.requestType} request for "${tx.title}"`,
          beforeState: beforeTxState,
          afterState: {
            decision: REQUEST_STATUSES.APPROVED,
            requestType: claimed.requestType,
            requesterUserId: claimed.requesterUserId,
            requesterName: claimed.requesterName,
            reviewerUserId: authContext.userId,
            reviewerName: authContext.membership.displayName,
            decidedAt: now,
            decisionNote,
            transactionId: tx._id,
            status: tx.status,
            title: tx.title,
            amountPaisa: tx.amountPaisa,
            paidByMemberId: tx.paidByMemberId || null,
            paidByName: tx.paidByName || '',
            payerCreditPaisa:
              tx.type === TRANSACTION_TYPES.EXPENSE && tx.status === TRANSACTION_STATUSES.ACTIVE
                ? tx.payerCreditPaisa
                : 0,
            payerCombinedGroupId: tx.payerCombinedGroupId || null,
            effectiveDate: tx.effectiveDate,
            revisionCount: tx.revisionCount,
            reversedAt: tx.reversedAt || null
          },
          requestId
        }
      ],
      { session }
    );

      return {
        approvalRequest: claimed.toObject(),
        transaction: tx.toObject(),
        summary,
        notification: notification.toObject()
      };
    })
  );

  const reqIdStr = String(committed.approvalRequest._id);
  const txIdStr = String(committed.transaction._id);
  const rev = committed.transaction.revisionCount ?? 1;

  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.APPROVAL_APPROVED,
    {
      request: committed.approvalRequest,
      transaction: committed.transaction,
      summary: committed.summary
    },
    { actorUserId: authContext.userId, eventId: `approval:${reqIdStr}:approved` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.TRANSACTION_UPDATED,
    {
      transaction: committed.transaction,
      requestType: committed.approvalRequest.requestType,
      approvalRequestId: reqIdStr,
      summary: committed.summary
    },
    { actorUserId: authContext.userId, eventId: `tx:${txIdStr}:rev:${rev}:updated` }
  );
  if (committed.transaction.type === TRANSACTION_TYPES.EXPENSE) {
    emitHouseholdEvent(
      authContext.householdId,
      SOCKET_EVENTS.EXPENSE_UPDATED,
      {
        transaction: committed.transaction,
        approvalRequestId: reqIdStr,
        summary: committed.summary
      },
      { actorUserId: authContext.userId, eventId: `exp:${txIdStr}:rev:${rev}:updated` }
    );
    emitHouseholdEvent(
      authContext.householdId,
      SOCKET_EVENTS.EXPENSE_CORRECTED,
      {
        transaction: committed.transaction,
        requestType: committed.approvalRequest.requestType,
        approvalRequestId: reqIdStr,
        summary: committed.summary
      },
      { actorUserId: authContext.userId, eventId: `exp:${txIdStr}:rev:${rev}:corrected` }
    );
  }
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.DASHBOARD_REFRESH,
    { reason: 'APPROVAL_APPROVED', requestId: reqIdStr, transactionId: txIdStr },
    { actorUserId: authContext.userId, eventId: `dashboard:approval:${reqIdStr}:approved` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.NOTIFICATION_CREATED,
    { notification: committed.notification },
    { actorUserId: authContext.userId, eventId: committed.notification.eventId }
  );

  return committed;
}

/**
 * Atomically rejects a PENDING request (blocks self-rejection & original-creator rejection).
 */
export async function rejectTransactionRequest(authContext, approvalRequestId, decisionNote = '', requestId = '') {
  const committed = await withHouseholdFinancialLock(authContext.householdId, () =>
    runInTransaction(async (session) => {
      const existing = await ApprovalRequest.findOne({
        _id: approvalRequestId,
        householdId: authContext.householdId
      }).session(session);

      if (!existing) throw new NotFoundError('Approval request not found');

      const eligibility = evaluateApprovalEligibility(existing, authContext.userId);
      if (!eligibility.eligible) {
        if (eligibility.code === 'REQUEST_ALREADY_DECIDED') {
          throw new ConflictError(eligibility.reason);
        }
        throw new AuthorizationError(eligibility.reason);
      }

      const now = new Date();
      const claimed = await ApprovalRequest.findOneAndUpdate(
        {
          _id: existing._id,
          householdId: authContext.householdId,
          status: REQUEST_STATUSES.PENDING
        },
        {
          $set: {
            status: REQUEST_STATUSES.REJECTED,
            reviewerUserId: authContext.userId,
            reviewerMemberId: authContext.membershipId,
            reviewerName: authContext.membership.displayName,
            decisionNote,
            decidedAt: now
          }
        },
        { new: true, session }
      );

      if (!claimed) {
        throw new ConflictError('This approval request was already decided concurrently');
      }

      const [notification] = await Notification.create(
        [
          {
            householdId: authContext.householdId,
            type: NOTIFICATION_TYPES.REQUEST_REJECTED,
            title: `${claimed.requestType} Request Rejected`,
            message: `${authContext.membership.displayName} rejected the ${claimed.requestType.toLowerCase()} request for "${claimed.originalSnapshot.title}".`,
            actorUserId: authContext.userId,
            actorName: authContext.membership.displayName,
            referenceType: 'APPROVAL_REQUEST',
            referenceId: claimed._id,
            readByUserIds: [authContext.userId]
          }
        ],
        { session }
      );

      await AuditLog.create(
        [
          {
            householdId: authContext.householdId,
            action: AUDIT_ACTIONS.REQUEST_REJECTED,
            actorUserId: authContext.userId,
            actorMemberId: authContext.membershipId,
            actorName: authContext.membership.displayName,
            targetType: 'APPROVAL_REQUEST',
            targetId: claimed._id,
            summary: `Rejected ${claimed.requestType} request for "${claimed.originalSnapshot.title}"`,
            beforeState: claimed.originalSnapshot,
            afterState: {
              decision: REQUEST_STATUSES.REJECTED,
              requestType: claimed.requestType,
              requesterUserId: claimed.requesterUserId,
              requesterName: claimed.requesterName,
              reviewerUserId: authContext.userId,
              reviewerName: authContext.membership.displayName,
              decidedAt: now,
              decisionNote,
              transactionId: claimed.transactionId
            },
            requestId
          }
        ],
        { session }
      );

      return {
        approvalRequest: claimed.toObject(),
        notification: notification.toObject()
      };
    })
  );

  const reqIdStr = String(committed.approvalRequest._id);
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.APPROVAL_REJECTED,
    { request: committed.approvalRequest },
    { actorUserId: authContext.userId, eventId: `approval:${reqIdStr}:rejected` }
  );
  emitHouseholdEvent(
    authContext.householdId,
    SOCKET_EVENTS.NOTIFICATION_CREATED,
    { notification: committed.notification },
    { actorUserId: authContext.userId, eventId: committed.notification.eventId }
  );

  return committed.approvalRequest;
}
