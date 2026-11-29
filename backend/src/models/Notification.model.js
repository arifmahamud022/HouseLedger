import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { NOTIFICATION_TYPES } from './constants.js';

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

notificationSchema.index({ householdId: 1, createdAt: -1 });
notificationSchema.index({ householdId: 1, readByUserIds: 1 });

export const Notification =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
