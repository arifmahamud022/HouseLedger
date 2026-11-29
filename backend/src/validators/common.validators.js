import mongoose from 'mongoose';
import { z } from 'zod';
import { ISO_DATE_REGEX, YEAR_MONTH_REGEX } from '../models/constants.js';

export const objectIdSchema = z
  .string()
  .trim()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid MongoDB ObjectId');

export const isoDateSchema = z
  .string()
  .trim()
  .regex(ISO_DATE_REGEX, 'Date must be formatted as YYYY-MM-DD')
  .refine((val) => {
    const parsed = new Date(`${val}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === val;
  }, 'Invalid calendar date');

export const yearMonthSchema = z
  .string()
  .trim()
  .regex(YEAR_MONTH_REGEX, 'Month must be formatted as YYYY-MM');

export const amountPaisaSchema = z
  .number()
  .int('Amount must be an integer in paisa')
  .min(1, 'Amount must be greater than zero')
  .max(100_000_000_000, 'Amount exceeds maximum limit');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});
