import { Router } from 'express';
import {
  approveRequestController,
  getApprovalRequestDetailsController,
  listApprovalRequestsController,
  rejectRequestController,
  submitDeleteRequestController,
  submitEditRequestController
} from '../controllers/approval.controller.js';
import {
  authorizeApprovalDecision,
  authorizeApprovalTransactionSubmission
} from '../middleware/approval.middleware.js';
import { authenticate, requireHouseholdContext } from '../middleware/auth.middleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  decideRequestSchema,
  listApprovalRequestsSchema,
  requestIdParamSchema,
  submitDeleteRequestSchema,
  submitEditRequestSchema
} from '../validators/approval.validators.js';

export function createApprovalRoutes(rateLimiters) {
  const router = Router();
  const mutateGuard = rateLimiters?.mutationLimiter ? [rateLimiters.mutationLimiter] : [];

  router.use(authenticate, requireHouseholdContext);

  router.get('/', validateRequest(listApprovalRequestsSchema), listApprovalRequestsController);
  router.get('/:requestId', validateRequest(requestIdParamSchema), getApprovalRequestDetailsController);
  router.post(
    '/edit',
    ...mutateGuard,
    validateRequest(submitEditRequestSchema),
    authorizeApprovalTransactionSubmission,
    submitEditRequestController
  );
  router.post(
    '/delete',
    ...mutateGuard,
    validateRequest(submitDeleteRequestSchema),
    authorizeApprovalTransactionSubmission,
    submitDeleteRequestController
  );
  router.post(
    '/:requestId/approve',
    ...mutateGuard,
    validateRequest(decideRequestSchema),
    authorizeApprovalDecision,
    approveRequestController
  );
  router.post(
    '/:requestId/reject',
    ...mutateGuard,
    validateRequest(decideRequestSchema),
    authorizeApprovalDecision,
    rejectRequestController
  );

  return router;
}
