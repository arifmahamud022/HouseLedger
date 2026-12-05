import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { NOTIFICATION_TYPES } from './constants.js';

const OBJECT_ID_HEX_REGEX = /^[a-fA-F0-9]{24}$/;

/**
 * Normalizes a value to a valid Mongoose ObjectId or returns null if invalid.
 */
export function toValidObjectId(value) {
  if (value instanceof mongoose.Types.ObjectId) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (OBJECT_ID_HEX_REGEX.test(trimmed) && mongoose.Types.ObjectId.isValid(trimmed)) {
      return new mongoose.Types.ObjectId(trimmed);
    }
    return null;
  }
  if (value && typeof value === 'object' && value._id !== undefined && value._id !== value) {
    return toValidObjectId(value._id);
  }
  return null;
}

/**
 * Sanitizes readByUserIds into a deduplicated array of valid Mongoose ObjectIds,
 * safely discarding null, empty, or malformed legacy entries.
 */
export function sanitizeReadByUserIds(rawValues) {
  const list = Array.isArray(rawValues)
    ? rawValues
    : rawValues === null || rawValues === undefined
      ? []
      : [rawValues];

  const seen = new Set();
  const normalized = [];

  for (const item of list) {
    const objectId = toValidObjectId(item);
    if (!objectId) continue;
    const hex = objectId.toHexString();
    if (seen.has(hex)) continue;
    seen.add(hex);
    normalized.push(objectId);
  }

  return normalized;
}

const notificationSchema = new mongoose.Schema(
  {
    householdId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: true,
      immutable: true
    },
    eventId: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomUUID()
    },
    type: {
      type: String,
      enum: Object.values(NOTIFICATION_TYPES),
      required: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    actorName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    referenceType: {
      type: String,
      enum: ['TRANSACTION', 'APPROVAL_REQUEST', 'MEMBER', 'HOUSEHOLD', 'COMBINED_GROUP'],
      required: true
    },
    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true
    },
    readByUserIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'User',
      default: []
    }
  },
  {
    timestamps: true,
    versionKey: '__v'
  }
);

notificationSchema.pre('validate', function sanitizeNotificationReadByUserIds() {
  this.readByUserIds = sanitizeReadByUserIds(this.readByUserIds);
});

notificationSchema.index({ householdId: 1, createdAt: -1 });
notificationSchema.index({ householdId: 1, readByUserIds: 1 });

export const Notification =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
