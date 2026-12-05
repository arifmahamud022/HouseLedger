import mongoose from 'mongoose';
import { Notification } from '../models/index.js';
import { sanitizeReadByUserIds, toValidObjectId } from '../models/Notification.model.js';
import { NotFoundError, ValidationError } from '../utils/AppError.js';

export { sanitizeReadByUserIds, toValidObjectId as normalizeObjectId };

function isNonArrayUpdateError(err) {
  const message = String(err?.message || '');
  return (
    err?.code === 2 ||
    message.includes('Cannot apply $addToSet to non-array') ||
    message.includes('is not an array')
  );
}

/**
 * Safely determines whether a notification has been read by the given user,
 * tolerating missing, null, non-array, or malformed legacy readByUserIds values.
 */
export function isNotificationReadByUser(notification, userId) {
  const userObjectId = toValidObjectId(userId);
  if (!userObjectId || !notification) {
    return false;
  }
  const targetHex = userObjectId.toHexString();
  const normalizedIds = sanitizeReadByUserIds(notification.readByUserIds);
  return normalizedIds.some((id) => id.toHexString() === targetHex);
}

/**
 * Builds a Mongoose filter for unread household notifications that remains safe
 * when `mongoose.set('sanitizeFilter', true)` is enabled globally.
 */
export function buildUnreadNotificationFilter(householdId, userId) {
  const householdObjectId = toValidObjectId(householdId);
  if (!householdObjectId) {
    throw new ValidationError('Invalid household identifier for notifications');
  }

  const userObjectId = toValidObjectId(userId);
  if (!userObjectId) {
    throw new ValidationError('Invalid user identifier for notifications');
  }

  return {
    householdId: householdObjectId,
    readByUserIds: mongoose.trusted({ $ne: userObjectId })
  };
}

/**
 * Counts unread notifications for a user in a household using normalized ObjectIds
 * and a trusted `$ne` filter compatible with Mongoose `sanitizeFilter: true`.
 */
export async function countUnreadNotifications(householdId, userId) {
  const filter = buildUnreadNotificationFilter(householdId, userId);
  const count = await Notification.countDocuments(filter);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

/**
 * Fault-isolated unread notification counter for dashboard loading.
 * Never allows a transient or malformed notification query error to block
 * the main financial dashboard from loading.
 */
export async function safeCountUnreadNotifications(householdId, userId, log = console) {
  try {
    return await countUnreadNotifications(householdId, userId);
  } catch (err) {
    log?.warn?.(
      '[NotificationService] Failed to count unread notifications; defaulting to 0:',
      err?.name || 'Error',
      err?.message || ''
    );
    return 0;
  }
}

function formatNotificationForUser(notification, userObjectId, forceRead = false) {
  const normalizedReadBy = sanitizeReadByUserIds(notification.readByUserIds);
  const targetHex = userObjectId ? userObjectId.toHexString() : '';
  const isRead =
    forceRead || (Boolean(targetHex) && normalizedReadBy.some((id) => id.toHexString() === targetHex));

  return {
    ...notification,
    readByUserIds: normalizedReadBy.map((id) => id.toHexString()),
    isRead
  };
}

export async function listHouseholdNotifications(authContext, { page = 1, limit = 30 }) {
  const householdObjectId = toValidObjectId(authContext?.householdId);
  const userObjectId = toValidObjectId(authContext?.userId);
  if (!householdObjectId || !userObjectId) {
    throw new ValidationError('Invalid household or user identifier for notifications');
  }

  const filter = { householdId: householdObjectId };
  const skip = (page - 1) * limit;

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    safeCountUnreadNotifications(householdObjectId, userObjectId)
  ]);

  const enriched = items.map((n) => formatNotificationForUser(n, userObjectId));

  return { items: enriched, page, limit, total, unreadCount };
}

export async function markNotificationAsRead(authContext, notificationId) {
  const notificationObjectId = toValidObjectId(notificationId);
  const householdObjectId = toValidObjectId(authContext?.householdId);
  const userObjectId = toValidObjectId(authContext?.userId);

  if (!notificationObjectId || !householdObjectId || !userObjectId) {
    throw new ValidationError('Invalid notification or user identifier');
  }

  const filter = { _id: notificationObjectId, householdId: householdObjectId };
  let updated;

  try {
    updated = await Notification.findOneAndUpdate(
      filter,
      { $addToSet: { readByUserIds: userObjectId } },
      { new: true }
    ).lean();
  } catch (err) {
    if (!isNonArrayUpdateError(err)) {
      throw err;
    }
    // Safely repair a legacy notification document whose readByUserIds field is null/non-array
    const existing = await Notification.findOne(filter).lean();
    if (!existing) {
      throw new NotFoundError('Notification not found');
    }
    const repairedReadBy = sanitizeReadByUserIds([
      ...(Array.isArray(existing.readByUserIds) ? existing.readByUserIds : [existing.readByUserIds]),
      userObjectId
    ]);
    updated = await Notification.findOneAndUpdate(
      filter,
      { $set: { readByUserIds: repairedReadBy } },
      { new: true }
    ).lean();
  }

  if (!updated) {
    throw new NotFoundError('Notification not found');
  }

  return formatNotificationForUser(updated, userObjectId, true);
}

export async function markAllNotificationsAsRead(authContext) {
  const filter = buildUnreadNotificationFilter(authContext?.householdId, authContext?.userId);
  const userObjectId = toValidObjectId(authContext?.userId);

  try {
    const result = await Notification.updateMany(filter, {
      $addToSet: { readByUserIds: userObjectId }
    });
    return { modifiedCount: result?.modifiedCount ?? 0 };
  } catch (err) {
    if (!isNonArrayUpdateError(err)) {
      throw err;
    }
    // Safely repair legacy documents with non-array readByUserIds in this household and retry
    const householdObjectId = toValidObjectId(authContext?.householdId);
    const docs = await Notification.find({ householdId: householdObjectId }).lean();
    let repairedCount = 0;

    for (const doc of docs) {
      if (!Array.isArray(doc.readByUserIds)) {
        const repairedReadBy = sanitizeReadByUserIds([doc.readByUserIds, userObjectId]);
        await Notification.findOneAndUpdate(
          { _id: doc._id, householdId: householdObjectId },
          { $set: { readByUserIds: repairedReadBy } },
          { new: true }
        );
        repairedCount += 1;
      }
    }

    const retryResult = await Notification.updateMany(filter, {
      $addToSet: { readByUserIds: userObjectId }
    });
    return { modifiedCount: (retryResult?.modifiedCount ?? 0) + repairedCount };
  }
}
