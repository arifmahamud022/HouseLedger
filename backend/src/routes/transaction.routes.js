import { Router } from 'express';
import { getCombinedGroupDashboardController } from '../controllers/combinedGroup.controller.js';
import {
  createDepositController,
  createExpenseController,
  getMainDashboardController,
  getMemberDashboardController,
  getMonthlySummaryController,
  getTransactionDetailsController,
  listDepositsController,
  listExpensesController,
  listTransactionsController
} from '../controllers/transaction.controller.js';
import {
  authenticate,
  requireAdmin,
  requireHouseholdContext
} from '../middleware/auth.middleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { combinedGroupDashboardSchema } from '../validators/combinedGroup.validators.js';
import {
  createDepositSchema,
  createExpenseSchema,
  householdDashboardQuerySchema,
  listTransactionsSchema,
  memberDashboardParamSchema,
  monthlySummaryQuerySchema,
  transactionIdParamSchema
} from '../validators/transaction.validators.js';

export function createTransactionRoutes(rateLimiters) {
  const router = Router();
  const mutateGuard = rateLimiters?.mutationLimiter ? [rateLimiters.mutationLimiter] : [];

  router.use(authenticate, requireHouseholdContext);

  router.get('/', validateRequest(listTransactionsSchema), listTransactionsController);
  router.get('/deposits', validateRequest(listTransactionsSchema), listDepositsController);
  router.get('/expenses', validateRequest(listTransactionsSchema), listExpensesController);
  router.get('/:transactionId', validateRequest(transactionIdParamSchema), getTransactionDetailsController);
  router.post('/deposits', requireAdmin, ...mutateGuard, validateRequest(createDepositSchema), createDepositController);
  router.post('/expenses', ...mutateGuard, validateRequest(createExpenseSchema), createExpenseController);

  return router;
}

export function createDashboardRoutes() {
  const router = Router();
  router.use(authenticate, requireHouseholdContext);

  router.get('/household', validateRequest(householdDashboardQuerySchema), getMainDashboardController);
  router.get('/members/:memberId', validateRequest(memberDashboardParamSchema), getMemberDashboardController);
  router.get(
    '/combined-groups/:groupId',
    validateRequest(combinedGroupDashboardSchema),
    getCombinedGroupDashboardController
  );
  router.get('/monthly-summary', validateRequest(monthlySummaryQuerySchema), getMonthlySummaryController);

  return router;
}
