import {
  listHouseholdNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead
} from '../services/notification.service.js';
import { asyncHandler, sendSuccess } from '../utils/apiResponse.js';

export const listNotificationsController = asyncHandler(async (req, res) => {
  const result = await listHouseholdNotifications(req.auth, req.query);
  return sendSuccess(
    res,
    {
      items: result.items,
      unreadCount: result.unreadCount
    },
    'Notifications retrieved',
    {
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / result.limit))
      }
    }
  );
});

export const markNotificationReadController = asyncHandler(async (req, res) => {
  const updated = await markNotificationAsRead(req.auth, req.params.notificationId);
  return sendSuccess(res, updated, 'Notification marked as read');
});

export const markAllNotificationsReadController = asyncHandler(async (req, res) => {
  const result = await markAllNotificationsAsRead(req.auth);
  return sendSuccess(res, result, 'All notifications marked as read');
});
