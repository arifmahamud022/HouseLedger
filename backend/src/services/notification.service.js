import { Notification } from '../models/index.js';
import { NotFoundError } from '../utils/AppError.js';

export async function listHouseholdNotifications(authContext, { page = 1, limit = 30 }) {
  const filter = { householdId: authContext.householdId };
  const skip = (page - 1) * limit;

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({
      householdId: authContext.householdId,
      readByUserIds: { $ne: authContext.userId }
    })
  ]);

  const enriched = items.map((n) => ({
    ...n,
    isRead: (n.readByUserIds || []).some((uid) => String(uid) === authContext.userId)
  }));

  return { items: enriched, page, limit, total, unreadCount };
}

export async function markNotificationAsRead(authContext, notificationId) {
  const updated = await Notification.findOneAndUpdate(
    { _id: notificationId, householdId: authContext.householdId },
    { $addToSet: { readByUserIds: authContext.userId } },
    { new: true }
  ).lean();

  if (!updated) {
    throw new NotFoundError('Notification not found');
  }

  return {
    ...updated,
    isRead: true
  };
}

export async function markAllNotificationsAsRead(authContext) {
  const result = await Notification.updateMany(
    {
      householdId: authContext.householdId,
      readByUserIds: { $ne: authContext.userId }
    },
    { $addToSet: { readByUserIds: authContext.userId } }
  );

  return { modifiedCount: result.modifiedCount };
}
