import mongoose from 'mongoose';
import { AUDIT_ACTIONS } from './constants.js';

const auditLogSchema = new mongoose.Schema(
  {
    householdId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: true,
      immutable: true
    },
    action: {
      type: String,
      enum: Object.values(AUDIT_ACTIONS),
      required: true,
      immutable: true
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true
    },
    actorMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null,
      immutable: true
    },
    actorName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      immutable: true
    },
    targetType: {
      type: String,
      enum: ['HOUSEHOLD', 'MEMBER', 'USER', 'TRANSACTION', 'APPROVAL_REQUEST', 'LEDGER', 'COMBINED_GROUP'],
      required: true,
      immutable: true
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
      immutable: true
    },
    beforeState: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      immutable: true
    },
    afterState: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      immutable: true
    },
    requestId: {
      type: String,
      trim: true,
      maxlength: 64,
      default: '',
      immutable: true
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false
  }
);

function rejectAuditMutation() {
  throw new Error('AuditLog records are append-only and cannot be modified or deleted');
}

for (const hook of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  auditLogSchema.pre(hook, rejectAuditMutation);
}

auditLogSchema.index({ householdId: 1, createdAt: -1 });
auditLogSchema.index({ householdId: 1, action: 1, createdAt: -1 });
auditLogSchema.index({ householdId: 1, targetId: 1, createdAt: -1 });

export const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
