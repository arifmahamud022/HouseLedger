import mongoose from 'mongoose';
import {
  ISO_DATE_REGEX,
  REQUEST_STATUSES,
  REQUEST_TYPES,
  TRANSACTION_TYPES
} from './constants.js';

const transactionSnapshotSchema = new mongoose.Schema(
  {
    type: { type: String, enum: Object.values(TRANSACTION_TYPES), required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    amountPaisa: {
      type: Number,
      required: true,
      min: 1,
      validate: { validator: Number.isSafeInteger, message: 'amountPaisa must be a safe integer' }
    },
    effectiveDate: { type: String, required: true, match: ISO_DATE_REGEX },
    paidByMemberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Membership', default: null },
    paidByName: { type: String, trim: true, maxlength: 80, default: '' },
    payerCreditPaisa: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'payerCreditPaisa must be a safe integer'
      }
    },
    payerCombinedGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CombinedGroup',
      default: null
    },
    targetMemberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Membership', default: null },
    targetMemberName: { type: String, trim: true, maxlength: 80, default: '' }
  },
  { _id: false }
);

const proposedChangesSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, minlength: 1, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500 },
    amountPaisa: {
      type: Number,
      min: 1,
      validate: { validator: Number.isSafeInteger, message: 'proposed amountPaisa must be a safe integer' }
    },
    effectiveDate: { type: String, match: ISO_DATE_REGEX },
    paidByMemberId: { type: mongoose.Schema.Types.ObjectId, ref: 'Membership', default: null },
    paidByName: { type: String, trim: true, maxlength: 80, default: '' }
  },
  { _id: false }
);

const approvalRequestSchema = new mongoose.Schema(
  {
    householdId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: true,
      immutable: true
    },
    transactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
      required: true,
      immutable: true
    },
    requestType: {
      type: String,
      enum: Object.values(REQUEST_TYPES),
      required: true,
      immutable: true
    },
    status: {
      type: String,
      enum: Object.values(REQUEST_STATUSES),
      required: true,
      default: REQUEST_STATUSES.PENDING
    },
    reason: {
      type: String,
      required: [true, 'A reason is required for every edit or delete request'],
      trim: true,
      minlength: [3, 'Reason must be at least 3 characters'],
      maxlength: [300, 'Reason cannot exceed 300 characters']
    },
    requesterUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true
    },
    requesterMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      required: true,
      immutable: true
    },
    requesterName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    originalCreatorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true
    },
    originalCreatorName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    originalSnapshot: {
      type: transactionSnapshotSchema,
      required: true
    },
    proposedChanges: {
      type: proposedChangesSchema,
      default: null
    },
    reviewerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reviewerMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    reviewerName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    decisionNote: {
      type: String,
      trim: true,
      maxlength: 300,
      default: ''
    },
    decidedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: '__v'
  }
);

approvalRequestSchema.pre('validate', function validateRequestGovernance() {
  if (this.requestType === REQUEST_TYPES.EDIT && !this.proposedChanges) {
    this.invalidate('proposedChanges', 'proposedChanges are required for EDIT requests');
  }
  if (this.reviewerUserId) {
    const reviewerIdStr = String(this.reviewerUserId);
    if (reviewerIdStr === String(this.requesterUserId)) {
      this.invalidate('reviewerUserId', 'Requester cannot approve or reject their own request');
    }
    if (reviewerIdStr === String(this.originalCreatorUserId)) {
      this.invalidate('reviewerUserId', 'Original transaction creator cannot approve or reject changes to their own transaction');
    }
  }
});

approvalRequestSchema.index({ householdId: 1, status: 1, createdAt: -1 });
approvalRequestSchema.index({ householdId: 1, transactionId: 1, status: 1 });
// Prevent multiple concurrent PENDING requests for the same transaction
approvalRequestSchema.index(
  { householdId: 1, transactionId: 1 },
  { unique: true, partialFilterExpression: { status: REQUEST_STATUSES.PENDING } }
);

export const ApprovalRequest =
  mongoose.models.ApprovalRequest || mongoose.model('ApprovalRequest', approvalRequestSchema);
