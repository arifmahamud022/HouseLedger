import { Router } from 'express';
import { z } from 'zod';
import {
  listNotificationsController,
  markAllNotificationsReadController,
  markNotificationReadController
} from '../controllers/notification.controller.js';
import { authenticate, requireHouseholdContext } from '../middleware/auth.middleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { objectIdSchema, paginationQuerySchema } from '../validators/common.validators.js';

const notificationIdSchema = {
  params: z.object({ notificationId: objectIdSchema })
};

export function createNotificationRoutes() {
  const router = Router();
  router.use(authenticate, requireHouseholdContext);

  router.get('/', validateRequest({ query: paginationQuerySchema }), listNotificationsController);
  router.patch('/read-all', markAllNotificationsReadController);
  router.patch('/:notificationId/read', validateRequest(notificationIdSchema), markNotificationReadController);

  return router;
}
