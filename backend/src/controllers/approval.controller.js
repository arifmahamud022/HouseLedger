import {
  approveTransactionRequest,
  getApprovalRequestDetails,
  listApprovalRequests,
  rejectTransactionRequest,
  submitDeleteRequest,
  submitEditRequest
} from '../services/approval.service.js';
import { asyncHandler, sendCreated, sendPaginated, sendSuccess } from '../utils/apiResponse.js';

export const submitEditRequestController = asyncHandler(async (req, res) => {
  const created = await submitEditRequest(req.auth, req.body, req.requestId);
  return sendCreated(res, created, 'Edit request submitted for peer approval');
});

export const submitDeleteRequestController = asyncHandler(async (req, res) => {
  const created = await submitDeleteRequest(req.auth, req.body, req.requestId);
  return sendCreated(res, created, 'Delete request submitted for peer approval');
});

export const listApprovalRequestsController = asyncHandler(async (req, res) => {
  const result = await listApprovalRequests(req.auth, req.query);
  return sendPaginated(res, result.items, result, 'Approval requests retrieved');
});

export const getApprovalRequestDetailsController = asyncHandler(async (req, res) => {
  const details = await getApprovalRequestDetails(req.auth, req.params.requestId);
  return sendSuccess(res, details, 'Approval request details retrieved');
});

export const approveRequestController = asyncHandler(async (req, res) => {
  const result = await approveTransactionRequest(
    req.auth,
    req.params.requestId,
    req.body.decisionNote,
    req.requestId
  );
  return sendSuccess(res, result, 'Request approved and household balances recalculated');
});

export const rejectRequestController = asyncHandler(async (req, res) => {
  const rejected = await rejectTransactionRequest(
    req.auth,
    req.params.requestId,
    req.body.decisionNote,
    req.requestId
  );
  return sendSuccess(res, rejected, 'Request rejected');
});
