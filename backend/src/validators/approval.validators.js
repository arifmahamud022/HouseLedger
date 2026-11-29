import { z } from 'zod';
import { REQUEST_STATUSES } from '../models/constants.js';
import {
  amountPaisaSchema,
  isoDateSchema,
  objectIdSchema,
  paginationQuerySchema
} from './common.validators.js';

export const requestIdParamSchema = {
  params: z.object({
    requestId: objectIdSchema
  })
};

export const submitEditRequestSchema = {
  body: z.object({
    transactionId: objectIdSchema,
    reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(300),
    proposedChanges: z
      .object({
        title: z.string().trim().min(1).max(120).optional(),
        description: z.string().trim().max(500).optional(),
        amountPaisa: amountPaisaSchema.optional(),
        effectiveDate: isoDateSchema.optional(),
        date: isoDateSchema.optional(),
        paidByMemberId: objectIdSchema.optional(),
        paidBy: objectIdSchema.optional()
      })
      .transform((raw) => {
        const normalized = {};
        if (raw.title !== undefined) normalized.title = raw.title;
        if (raw.description !== undefined) normalized.description = raw.description;
        if (raw.amountPaisa !== undefined) normalized.amountPaisa = raw.amountPaisa;
        if (raw.effectiveDate !== undefined || raw.date !== undefined) {
          normalized.effectiveDate = raw.effectiveDate ?? raw.date;
        }
        if (raw.paidByMemberId !== undefined || raw.paidBy !== undefined) {
          normalized.paidByMemberId = raw.paidByMemberId ?? raw.paidBy;
        }
        return normalized;
      })
      .refine((changes) => Object.keys(changes).length > 0, {
        message: 'Provide at least one proposed field change'
      })
  })
};

export const submitDeleteRequestSchema = {
  body: z.object({
    transactionId: objectIdSchema,
    reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(300)
  })
};

export const decideRequestSchema = {
  params: z.object({
    requestId: objectIdSchema
  }),
  body: z.object({
    decisionNote: z.string().trim().max(300).optional().default('')
  })
};

export const listApprovalRequestsSchema = {
  query: paginationQuerySchema.extend({
    status: z.enum([REQUEST_STATUSES.PENDING, REQUEST_STATUSES.APPROVED, REQUEST_STATUSES.REJECTED]).optional()
  })
};
