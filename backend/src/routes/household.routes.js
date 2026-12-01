import { Router } from 'express';
import {
  createMemberController,
  deactivateMemberController,
  getDatabaseStatusController,
  getHouseholdSettingsController,
  getMemberController,
  getProfileController,
  listAuditLogsController,
  listMembersController,
  reactivateMemberController,
  regenerateInviteCodeController,
  resetMemberPasswordController,
  toggleMemberStatusController,
  updateHouseholdSettingsController,
  updateMemberController,
  updateProfileController
} from '../controllers/household.controller.js';
import {
  authenticate,
  requireAdmin,
  requireHouseholdContext
} from '../middleware/auth.middleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  createMemberSchema,
  listAuditLogsSchema,
  memberIdParamSchema,
  memberStatusActionSchema,
  resetMemberPasswordSchema,
  toggleMemberStatusSchema,
  updateHouseholdSettingsSchema,
  updateMemberSchema,
  updateProfileSchema
} from '../validators/household.validators.js';

export function createMemberRoutes(rateLimiters) {
  const router = Router();
  const mutateGuard = rateLimiters?.mutationLimiter ? [rateLimiters.mutationLimiter] : [];

  router.use(authenticate, requireHouseholdContext);

  router.get('/', listMembersController);
  router.get('/:memberId', validateRequest(memberIdParamSchema), getMemberController);
  router.post('/', requireAdmin, ...mutateGuard, validateRequest(createMemberSchema), createMemberController);
  router.patch('/:memberId', requireAdmin, ...mutateGuard, validateRequest(updateMemberSchema), updateMemberController);
  router.patch(
    '/:memberId/status',
    requireAdmin,
    ...mutateGuard,
    validateRequest(toggleMemberStatusSchema),
    toggleMemberStatusController
  );
  router.post(
    '/:memberId/deactivate',
    requireAdmin,
    ...mutateGuard,
    validateRequest(memberStatusActionSchema),
    deactivateMemberController
  );
  router.post(
    '/:memberId/reactivate',
    requireAdmin,
    ...mutateGuard,
    validateRequest(memberStatusActionSchema),
    reactivateMemberController
  );
  router.post(
    '/:memberId/reset-password',
    requireAdmin,
    ...mutateGuard,
    validateRequest(resetMemberPasswordSchema),
    resetMemberPasswordController
  );

  return router;
}

export function createHouseholdRoutes(rateLimiters) {
  const router = Router();
  const mutateGuard = rateLimiters?.mutationLimiter ? [rateLimiters.mutationLimiter] : [];

  router.use(authenticate, requireHouseholdContext);

  router.get('/settings', getHouseholdSettingsController);
  router.get('/database-status', requireAdmin, getDatabaseStatusController);
  router.patch(
    '/settings',
    requireAdmin,
    ...mutateGuard,
    validateRequest(updateHouseholdSettingsSchema),
    updateHouseholdSettingsController
  );
  router.post('/invite-code/regenerate', requireAdmin, ...mutateGuard, regenerateInviteCodeController);
  router.get('/audit-logs', validateRequest(listAuditLogsSchema), listAuditLogsController);

  return router;
}

export function createProfileRoutes(rateLimiters) {
  const router = Router();
  const mutateGuard = rateLimiters?.mutationLimiter ? [rateLimiters.mutationLimiter] : [];

  router.use(authenticate);
  router.get('/', getProfileController);
  router.patch('/', ...mutateGuard, validateRequest(updateProfileSchema), updateProfileController);

  return router;
}
