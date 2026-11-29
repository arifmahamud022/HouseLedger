import { Router } from 'express';
import { createApprovalRoutes } from './approval.routes.js';
import { createAuthRoutes } from './auth.routes.js';
import { createCombinedGroupRoutes } from './combinedGroup.routes.js';
import healthRoutes from './health.routes.js';
import {
  createHouseholdRoutes,
  createMemberRoutes,
  createProfileRoutes
} from './household.routes.js';
import { createNotificationRoutes } from './notification.routes.js';
import {
  createDashboardRoutes,
  createTransactionRoutes
} from './transaction.routes.js';

/**
 * Mounts all versioned API v1 feature routers cleanly with tiered rate limiters.
 */
export function createApiV1Router(rateLimiters) {
  const router = Router();

  router.use('/health', healthRoutes);
  router.use('/auth', createAuthRoutes(rateLimiters));
  router.use('/profile', createProfileRoutes(rateLimiters));
  router.use('/household', createHouseholdRoutes(rateLimiters));
  router.use('/members', createMemberRoutes(rateLimiters));
  router.use('/combined-groups', createCombinedGroupRoutes(rateLimiters));
  router.use('/transactions', createTransactionRoutes(rateLimiters));
  router.use('/dashboards', createDashboardRoutes());
  router.use('/approvals', createApprovalRoutes(rateLimiters));
  router.use('/notifications', createNotificationRoutes());

  return router;
}
