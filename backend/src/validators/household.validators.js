import { z } from 'zod';
import { ROLES } from '../models/constants.js';
import { passwordPolicySchema } from './auth.validators.js';
import { isoDateSchema, objectIdSchema, paginationQuerySchema } from './common.validators.js';

export const memberIdParamSchema = {
  params: z.object({
    memberId: objectIdSchema
  })
};

const todayIsoString = () => new Date().toISOString().slice(0, 10);

export const createMemberSchema = {
  body: z
    .object({
      fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80).optional(),
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80).optional(),
      email: z.string().trim().toLowerCase().email('Enter a valid email address'),
      temporaryPassword: passwordPolicySchema.optional(),
      initialPassword: passwordPolicySchema.optional(),
      phone: z.string().trim().max(30).optional().default(''),
      role: z.enum([ROLES.ADMIN, ROLES.MEMBER]).default(ROLES.MEMBER),
      joiningDate: isoDateSchema.optional(),
      avatarColorIndex: z.number().int().min(0).max(15).optional().default(0)
    })
    .refine((data) => Boolean(data.fullName || data.name), {
      message: 'Full name is required',
      path: ['fullName']
    })
    .refine((data) => Boolean(data.temporaryPassword || data.initialPassword), {
      message: 'Initial temporary password is required',
      path: ['temporaryPassword']
    })
    .transform((data) => ({
      fullName: data.fullName || data.name,
      email: data.email,
      temporaryPassword: data.temporaryPassword || data.initialPassword,
      phone: data.phone,
      role: data.role,
      joiningDate: data.joiningDate || todayIsoString(),
      avatarColorIndex: data.avatarColorIndex
    }))
};

export const resetMemberPasswordSchema = {
  params: z.object({
    memberId: objectIdSchema
  }),
  body: z
    .object({
      temporaryPassword: passwordPolicySchema.optional(),
      newPassword: passwordPolicySchema.optional()
    })
    .refine((data) => Boolean(data.temporaryPassword || data.newPassword), {
      message: 'Temporary password is required',
      path: ['temporaryPassword']
    })
    .transform((data) => ({
      temporaryPassword: data.temporaryPassword || data.newPassword
    }))
};

export const updateMemberSchema = {
  params: z.object({
    memberId: objectIdSchema
  }),
  body: z
    .object({
      displayName: z.string().trim().min(2).max(80).optional(),
      fullName: z.string().trim().min(2).max(80).optional(),
      name: z.string().trim().min(2).max(80).optional(),
      email: z.string().trim().toLowerCase().email('Enter a valid email address').optional(),
      phone: z.string().trim().max(30).optional(),
      role: z.enum([ROLES.ADMIN, ROLES.MEMBER]).optional(),
      joiningDate: isoDateSchema.optional(),
      avatarColorIndex: z.number().int().min(0).max(15).optional()
    })
    .transform((data) => {
      const normalized = {};
      const resolvedName = data.displayName ?? data.fullName ?? data.name;
      if (resolvedName !== undefined) normalized.displayName = resolvedName;
      if (data.email !== undefined) normalized.email = data.email;
      if (data.phone !== undefined) normalized.phone = data.phone;
      if (data.role !== undefined) normalized.role = data.role;
      if (data.joiningDate !== undefined) normalized.joiningDate = data.joiningDate;
      if (data.avatarColorIndex !== undefined) normalized.avatarColorIndex = data.avatarColorIndex;
      return normalized;
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update'
    })
};

export const toggleMemberStatusSchema = {
  params: z.object({
    memberId: objectIdSchema
  }),
  body: z.object({
    isActive: z.boolean(),
    effectiveDate: isoDateSchema.optional()
  })
};

export const memberStatusActionSchema = {
  params: z.object({
    memberId: objectIdSchema
  }),
  body: z
    .object({
      effectiveDate: isoDateSchema.optional()
    })
    .optional()
    .default({})
};

export const updateProfileSchema = {
  body: z
    .object({
      fullName: z.string().trim().min(2).max(80).optional(),
      name: z.string().trim().min(2).max(80).optional(),
      email: z.string().trim().toLowerCase().email('Enter a valid email address').optional(),
      phone: z.string().trim().max(30).optional(),
      avatarColorIndex: z.number().int().min(0).max(15).optional()
    })
    .transform((data) => {
      const normalized = {};
      const resolvedName = data.fullName ?? data.name;
      if (resolvedName !== undefined) normalized.fullName = resolvedName;
      if (data.email !== undefined) normalized.email = data.email;
      if (data.phone !== undefined) normalized.phone = data.phone;
      if (data.avatarColorIndex !== undefined) normalized.avatarColorIndex = data.avatarColorIndex;
      return normalized;
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one profile field must be provided'
    })
};

export const updateHouseholdSettingsSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(80).optional(),
      address: z.string().trim().max(200).optional(),
      notes: z.string().trim().max(500).optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one setting to update'
    })
};

export const listAuditLogsSchema = {
  query: paginationQuerySchema.extend({
    action: z.string().trim().max(60).optional()
  })
};
