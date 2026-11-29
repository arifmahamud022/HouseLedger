import { z } from 'zod';
import { TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/constants.js';
import {
  amountPaisaSchema,
  isoDateSchema,
  objectIdSchema,
  paginationQuerySchema,
  yearMonthSchema
} from './common.validators.js';

export const createDepositSchema = {
  body: z
    .object({
      targetMemberId: objectIdSchema.optional(),
      memberId: objectIdSchema.optional(),
      amountPaisa: amountPaisaSchema,
      effectiveDate: isoDateSchema.optional(),
      date: isoDateSchema.optional(),
      title: z.string().trim().min(1).max(120).optional().default('Balance Deposit'),
      description: z.string().trim().max(500).optional().default(''),
      idempotencyKey: z.string().trim().min(8).max(128).optional()
    })
    .refine((data) => Boolean(data.targetMemberId || data.memberId), {
      message: 'targetMemberId is required',
      path: ['targetMemberId']
    })
    .refine((data) => Boolean(data.effectiveDate || data.date), {
      message: 'effectiveDate (YYYY-MM-DD) is required',
      path: ['effectiveDate']
    })
    .transform((data) => ({
      targetMemberId: data.targetMemberId || data.memberId,
      amountPaisa: data.amountPaisa,
      effectiveDate: data.effectiveDate || data.date,
      title: data.title,
      description: data.description,
      idempotencyKey: data.idempotencyKey
    }))
};

export const createExpenseSchema = {
  body: z
    .object({
      // Free-text title only — no predefined category field; client shares/createdBy strictly stripped
      title: z.string().trim().min(1, 'Expense title is required').max(120),
      amountPaisa: amountPaisaSchema,
      effectiveDate: isoDateSchema.optional(),
      date: isoDateSchema.optional(),
      paidByMemberId: objectIdSchema.optional(),
      paidBy: objectIdSchema.optional(),
      description: z.string().trim().max(500).optional().default(''),
      idempotencyKey: z.string().trim().min(8).max(128).optional()
    })
    .refine((data) => Boolean(data.effectiveDate || data.date), {
      message: 'effectiveDate (YYYY-MM-DD) is required',
      path: ['effectiveDate']
    })
    .refine((data) => Boolean(data.paidByMemberId || data.paidBy), {
      message: 'paidByMemberId is required',
      path: ['paidByMemberId']
    })
    .transform((data) => ({
      title: data.title,
      amountPaisa: data.amountPaisa,
      effectiveDate: data.effectiveDate || data.date,
      paidByMemberId: data.paidByMemberId || data.paidBy,
      description: data.description,
      idempotencyKey: data.idempotencyKey
    }))
};

export const transactionIdParamSchema = {
  params: z.object({
    transactionId: objectIdSchema
  })
};

export const listTransactionsSchema = {
  query: paginationQuerySchema
    .extend({
      search: z.string().trim().max(120).optional(),
      type: z
        .enum([
          TRANSACTION_TYPES.DEPOSIT,
          TRANSACTION_TYPES.EXPENSE,
          TRANSACTION_TYPES.BALANCE_TRANSFER
        ])
        .optional(),
      status: z.enum([TRANSACTION_STATUSES.ACTIVE, TRANSACTION_STATUSES.REVERSED]).optional(),
      memberId: objectIdSchema.optional(),
      combinedGroupId: objectIdSchema.optional(),
      yearMonth: yearMonthSchema.optional(),
      startDate: isoDateSchema.optional(),
      endDate: isoDateSchema.optional(),
      fromDate: isoDateSchema.optional(),
      toDate: isoDateSchema.optional(),
      sort: z.enum(['newest', 'oldest', 'amount_desc', 'amount_asc']).default('newest')
    })
    .transform((raw) => ({
      page: raw.page,
      limit: raw.limit,
      search: raw.search,
      type: raw.type,
      status: raw.status,
      memberId: raw.memberId,
      combinedGroupId: raw.combinedGroupId,
      yearMonth: raw.yearMonth,
      startDate: raw.startDate ?? raw.fromDate,
      endDate: raw.endDate ?? raw.toDate,
      sort: raw.sort
    }))
    .refine(
      (q) => !q.startDate || !q.endDate || q.startDate <= q.endDate,
      {
        message: 'startDate must be on or before endDate',
        path: ['startDate']
      }
    )
};

export const householdDashboardQuerySchema = {
  query: z.object({
    yearMonth: yearMonthSchema.optional(),
    trendMonths: z.coerce.number().int().min(1).max(12).default(6)
  })
};

export const monthlySummaryQuerySchema = {
  query: z.object({
    yearMonth: yearMonthSchema.optional()
  })
};

export const memberDashboardParamSchema = {
  params: z.object({
    memberId: objectIdSchema
  }),
  query: z
    .object({
      yearMonth: yearMonthSchema.optional(),
      startDate: isoDateSchema.optional(),
      endDate: isoDateSchema.optional(),
      type: z
        .enum([
          TRANSACTION_TYPES.DEPOSIT,
          TRANSACTION_TYPES.EXPENSE,
          TRANSACTION_TYPES.BALANCE_TRANSFER
        ])
        .optional(),
      sort: z.enum(['newest', 'oldest', 'amount_desc', 'amount_asc']).default('newest')
    })
    .refine(
      (q) => !q.startDate || !q.endDate || q.startDate <= q.endDate,
      {
        message: 'startDate must be on or before endDate',
        path: ['startDate']
      }
    )
};
