import { z } from 'zod';

export const loginSchema = {
  body: z.object({
    email: z.string().trim().toLowerCase().email('Enter a valid email address'),
    password: z.string().min(1, 'Password is required').max(128),
    deviceInfo: z.string().trim().max(160).optional().default('')
  })
};

export const refreshSchema = {
  body: z.object({
    refreshToken: z.string().trim().min(20, 'Valid refreshToken is required'),
    deviceInfo: z.string().trim().max(160).optional().default('')
  })
};

export const logoutSchema = {
  body: z.object({
    refreshToken: z.string().trim().min(20).optional()
  })
};

export const passwordPolicySchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password cannot exceed 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number');

export const changePasswordSchema = {
  body: z
    .object({
      currentPassword: z.string().min(1, 'Current password is required').max(128),
      newPassword: passwordPolicySchema,
      confirmPassword: z.string().min(1, 'Please confirm your new password').max(128),
      deviceInfo: z.string().trim().max(160).optional().default('')
    })
    .refine((data) => data.currentPassword !== data.newPassword, {
      message: 'New password must differ from current password',
      path: ['newPassword']
    })
    .refine((data) => data.confirmPassword === data.newPassword, {
      message: 'New password and confirmation do not match',
      path: ['confirmPassword']
    })
};
