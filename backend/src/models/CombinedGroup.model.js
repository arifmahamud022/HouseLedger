import mongoose from 'mongoose';
import { COMBINED_GROUP_STATUSES, ISO_DATE_REGEX } from './constants.js';

const groupMemberSnapshotSchema = new mongoose.Schema(
  {
    memberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      required: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    }
  },
  { _id: false }
);

const memberBalanceEntrySchema = new mongoose.Schema(
  {
    memberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      required: true
    },
    displayName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    balancePaisa: {
      type: Number,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'balancePaisa must be a safe integer in paisa'
      }
    }
  },
  { _id: false }
);

const uncombineSettlementSchema = new mongoose.Schema(
  {
    combinedBalancePaisa: {
      type: Number,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'combinedBalancePaisa must be a safe integer in paisa'
      }
    },
    beforeBalances: {
      type: [memberBalanceEntrySchema],
      required: true
    },
    afterBalances: {
      type: [memberBalanceEntrySchema],
      required: true
    },
    transferAmountPaisa: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'transferAmountPaisa must be a non-negative safe integer in paisa'
      }
    },
    fromMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    toMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    settlementTransactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null
    }
  },
  { _id: false }
);

const combinedGroupSchema = new mongoose.Schema(
  {
    householdId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: true,
      immutable: true
    },
    name: {
      type: String,
      required: [true, 'Combined group name is required'],
      trim: true,
      minlength: [2, 'Combined group name must be at least 2 characters'],
      maxlength: [120, 'Combined group name cannot exceed 120 characters']
    },
    status: {
      type: String,
      enum: Object.values(COMBINED_GROUP_STATUSES),
      required: true,
      default: COMBINED_GROUP_STATUSES.ACTIVE
    },
    // Exactly two distinct active Membership IDs sorted ascending by string value
    memberIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'Membership',
      required: true,
      immutable: true
    },
    membersSnapshot: {
      type: [groupMemberSnapshotSchema],
      required: true
    },
    combinedAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true
    },
    combinedDate: {
      type: String,
      required: true,
      match: [ISO_DATE_REGEX, 'combinedDate must be formatted as YYYY-MM-DD'],
      immutable: true
    },
    combinedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true
    },
    combinedByName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      immutable: true
    },
    uncombinedAt: {
      type: Date,
      default: null
    },
    uncombinedDate: {
      type: String,
      default: '',
      validate: {
        validator(val) {
          return val === '' || ISO_DATE_REGEX.test(val);
        },
        message: 'uncombinedDate must be empty or formatted as YYYY-MM-DD'
      }
    },
    uncombinedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    uncombinedByName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    uncombineSettlement: {
      type: uncombineSettlementSchema,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: '__v'
  }
);

combinedGroupSchema.pre('validate', function enforceExactTwoDistinctMembers() {
  if (!Array.isArray(this.memberIds) || this.memberIds.length !== 2) {
    this.invalidate('memberIds', 'A Combined Group must contain exactly two members');
    return;
  }

  const idA = String(this.memberIds[0]);
  const idB = String(this.memberIds[1]);
  if (idA === idB) {
    this.invalidate('memberIds', 'Cannot combine a member with themselves');
    return;
  }

  // Canonical ascending order so pair lookups and deterministic remainder allocation are consistent
  if (idA.localeCompare(idB) > 0) {
    this.memberIds = [this.memberIds[1], this.memberIds[0]];
  }
});

combinedGroupSchema.index({ householdId: 1, status: 1, createdAt: -1 });
// Multikey partial unique index guarantees no member belongs to two ACTIVE combined groups simultaneously
combinedGroupSchema.index(
  { householdId: 1, memberIds: 1 },
  {
    unique: true,
    partialFilterExpression: { status: COMBINED_GROUP_STATUSES.ACTIVE }
  }
);

export const CombinedGroup =
  mongoose.models.CombinedGroup || mongoose.model('CombinedGroup', combinedGroupSchema);
