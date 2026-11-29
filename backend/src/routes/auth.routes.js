import { Router } from 'express';
import {
  changePasswordController,
  loginController,
  logoutController,
  meController,
  refreshController
} from '../controllers/auth.controller.js';
import { authenticate, authenticateForPasswordChange } from '../middleware/auth.middleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  changePasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema
} from '../validators/auth.validators.js';

/**
 * Creates authentication routes with strict brute-force rate limiting on credential endpoints.
 *
 * @param {ReturnType<import('../middleware/rateLimiter.js').createRateLimiters>} rateLimiters
 */
export function createAuthRoutes(rateLimiters) {
  const router = Router();
  const authGuard = rateLimiters?.authLimiter ? [rateLimiters.authLimiter] : [];

  router.post('/login', ...authGuard, validateRequest(loginSchema), loginController);
  router.post('/refresh', ...authGuard, validateRequest(refreshSchema), refreshController);
  router.post('/logout', authenticate, validateRequest(logoutSchema), logoutController);
  router.get('/me', authenticate, meController);
  const changePasswordChain = [
    authenticateForPasswordChange,
    ...authGuard,
    validateRequest(changePasswordSchema),
    changePasswordController
  ];
  router.put('/change-password', ...changePasswordChain);
  router.post('/change-password', ...changePasswordChain);

  return router;
}
