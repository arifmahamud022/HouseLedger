import { TRANSACTION_TYPES } from '../models/constants.js';
import {
  createDepositTransaction,
  createExpenseTransaction,
  getIndividualMemberDashboard,
  getMainHouseholdDashboard,
  getMonthlyFinancialSummary,
  getTransactionDetails,
  listHouseholdTransactions
} from '../services/transaction.service.js';
import { asyncHandler, sendCreated, sendPaginated, sendSuccess } from '../utils/apiResponse.js';

export const createDepositController = asyncHandler(async (req, res) => {
  const { transaction, deduplicated } = await createDepositTransaction(
    req.auth,
    req.body,
    req.header('idempotency-key'),
    req.requestId
  );
  if (deduplicated) {
    return sendSuccess(res, transaction, 'Duplicate deposit request already processed');
  }
  return sendCreated(res, transaction, 'Deposit added successfully');
});

export const createExpenseController = asyncHandler(async (req, res) => {
  const { transaction, deduplicated } = await createExpenseTransaction(
    req.auth,
    req.body,
    req.header('idempotency-key'),
    req.requestId
  );
  if (deduplicated) {
    return sendSuccess(res, transaction, 'Duplicate expense request already processed');
  }
  return sendCreated(res, transaction, 'Shared expense added successfully');
});

export const listTransactionsController = asyncHandler(async (req, res) => {
  const result = await listHouseholdTransactions(req.auth.householdId, req.query);
  return sendPaginated(res, result.items, result, 'Transactions retrieved');
});

export const listDepositsController = asyncHandler(async (req, res) => {
  const result = await listHouseholdTransactions(req.auth.householdId, {
    ...req.query,
    type: TRANSACTION_TYPES.DEPOSIT
  });
  return sendPaginated(res, result.items, result, 'Deposits retrieved');
});

export const listExpensesController = asyncHandler(async (req, res) => {
  const result = await listHouseholdTransactions(req.auth.householdId, {
    ...req.query,
    type: TRANSACTION_TYPES.EXPENSE
  });
  return sendPaginated(res, result.items, result, 'Expenses retrieved');
});

export const getTransactionDetailsController = asyncHandler(async (req, res) => {
  const details = await getTransactionDetails(
    req.auth.householdId,
    req.params.transactionId,
    req.auth.userId
  );
  return sendSuccess(res, details, 'Transaction details retrieved');
});

export const getMainDashboardController = asyncHandler(async (req, res) => {
  const dashboard = await getMainHouseholdDashboard(req.auth, req.query);
  return sendSuccess(res, dashboard, 'Household dashboard retrieved');
});

export const getMemberDashboardController = asyncHandler(async (req, res) => {
  const dashboard = await getIndividualMemberDashboard(
    req.auth.householdId,
    req.params.memberId,
    req.query
  );
  return sendSuccess(res, dashboard, 'Member dashboard retrieved');
});

export const getMonthlySummaryController = asyncHandler(async (req, res) => {
  const summary = await getMonthlyFinancialSummary(req.auth.householdId, req.query.yearMonth);
  return sendSuccess(res, summary, 'Monthly financial summary retrieved');
});
