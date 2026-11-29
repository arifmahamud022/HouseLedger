import { Router } from 'express';
import {
  createCombinedGroupController,
  getCombinedGroupController,
  getUncombinePreviewController,
  listCombinedGroupsController,
  uncombineCombinedGroupController
} from '../controllers/combinedGroup.controller.js';
import {
  authenticate,
  requireAdmin,
  requireHouseholdContext
} from '../middleware/auth.middleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  combinedGroupIdParamSchema,
  createCombinedGroupSchema,
  listCombinedGroupsSchema
} from '../validators/combinedGroup.validators.js';

export function createCombinedGroupRoutes(rateLimiters) {
  const router = Router();
  const mutateGuard = rateLimiters?.mutationLimiter ? [rateLimiters.mutationLimiter] : [];

  router.use(authenticate, requireHouseholdContext);

  router.get('/', validateRequest(listCombinedGroupsSchema), listCombinedGroupsController);
  router.get('/:groupId', validateRequest(combinedGroupIdParamSchema), getCombinedGroupController);
  router.post(
    '/',
    requireAdmin,
    ...mutateGuard,
    validateRequest(createCombinedGroupSchema),
    createCombinedGroupController
  );
  router.get(
    '/:groupId/uncombine-preview',
    requireAdmin,
    validateRequest(combinedGroupIdParamSchema),
    getUncombinePreviewController
  );
  router.post(
    '/:groupId/uncombine',
    requireAdmin,
    ...mutateGuard,
    validateRequest(combinedGroupIdParamSchema),
    uncombineCombinedGroupController
  );

  return router;
}
