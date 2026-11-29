import { ApprovalRequest, TRANSACTION_STATUSES, Transaction } from '../models/index.js';
import { evaluateApprovalEligibility } from '../services/financialEngine.service.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError
} from '../utils/AppError.js';

/**
 * Authorization middleware for submitting EDIT or DELETE approval requests.
 * Enforces household isolation (404 on cross-household IDs) and ensures
 * only ACTIVE transactions can enter the approval workflow.
 */
export async function authorizeApprovalTransactionSubmission(req, _res, next) {
  try {
    const transactionId = req.body?.transactionId;
    const householdId = req.auth?.householdId;

    if (!householdId || !transactionId) {
      return next();
    }

    const tx = await Transaction.findOne({
      _id: transactionId,
      householdId
    }).lean();

    if (!tx) {
      return next(new NotFoundError('Target transaction not found'));
    }

    if (tx.status !== TRANSACTION_STATUSES.ACTIVE) {
      return next(new ValidationError('Only ACTIVE transactions can be modified or reversed'));
    }

    req.targetTransaction = tx;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Authorization middleware for approving or rejecting an approval request.
 * Enforces:
 * 1. Strict household isolation (other households receive 404).
 * 2. Only PENDING requests can be decided (already processed -> 409).
 * 3. Requester cannot approve/reject their own request (403 — applies to Admin and Members equally).
 * 4. Original transaction creator cannot approve/reject requests on that transaction (403 — applies to Admin and Members equally).
 *
 * Note: Service layer re-verifies inside the household financial lock + atomic DB transaction
 * to prevent concurrent TOCTOU double-approvals.
 */
export async function authorizeApprovalDecision(req, _res, next) {
  try {
    const approvalRequestId = req.params?.requestId;
    const householdId = req.auth?.householdId;
    const reviewerUserId = req.auth?.userId;

    const approvalRequest = await ApprovalRequest.findOne({
      _id: approvalRequestId,
      householdId
    }).lean();

    if (!approvalRequest) {
      return next(new NotFoundError('Approval request not found'));
    }

    const eligibility = evaluateApprovalEligibility(approvalRequest, reviewerUserId);
    if (!eligibility.eligible) {
      if (eligibility.code === 'REQUEST_ALREADY_DECIDED') {
        return next(new ConflictError(eligibility.reason));
      }
      return next(new AuthorizationError(eligibility.reason));
    }

    req.approvalRequest = approvalRequest;
    return next();
  } catch (err) {
    return next(err);
  }
}
