import { z } from 'zod';
import { COMBINED_GROUP_STATUSES, TRANSACTION_TYPES } from '../models/constants.js';
import { isoDateSchema, objectIdSchema, yearMonthSchema } from './common.validators.js';

export const createCombinedGroupSchema = {
  body: z
    .object({
      memberIds: z
        .array(objectIdSchema)
        .length(2, 'Exactly two household members must be selected to combine'),
      name: z.string().trim().min(2).max(120).optional()
    })
    .refine((data) => data.memberIds[0] !== data.memberIds[1], {
      message: 'Cannot combine a member with themselves',
      path: ['memberIds']
    })
};

export const combinedGroupIdParamSchema = {
  params: z.object({
    groupId: objectIdSchema
  })
};

export const listCombinedGroupsSchema = {
  query: z.object({
    status: z
      .enum([COMBINED_GROUP_STATUSES.ACTIVE, COMBINED_GROUP_STATUSES.UNCOMBINED, 'ALL'])
      .default(COMBINED_GROUP_STATUSES.ACTIVE)
  })
};

export const combinedGroupDashboardSchema = {
  params: z.object({
    groupId: objectIdSchema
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
    .refine((q) => !q.startDate || !q.endDate || q.startDate <= q.endDate, {
      message: 'startDate must be on or before endDate',
      path: ['startDate']
    })
};
