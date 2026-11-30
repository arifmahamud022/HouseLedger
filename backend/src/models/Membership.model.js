import mongoose from 'mongoose';
import { ISO_DATE_REGEX, ROLES } from './constants.js';

const activeIntervalSchema = new mongoose.Schema(
  {
    startDate: {
      type: String,
      required: true,
      match: [ISO_DATE_REGEX, 'interval startDate must be formatted as YYYY-MM-DD']
    },
    endDate: {
      type: String,
      default: '',
      validate: {
        validator(val) {
          return val === '' || ISO_DATE_REGEX.test(val);
        },
        message: 'interval endDate must be empty or formatted as YYYY-MM-DD'
      }
    }
  },
  { _id: false }
);

const membershipSchema = new mongoose.Schema(
  {
    householdId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: true,
      immutable: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true
    },
    displayName: {
      type: String,
      required: [true, 'Member display name is required'],
      trim: true,
      minlength: [2, 'Display name must be at least 2 characters'],
      maxlength: [80, 'Display name cannot exceed 80 characters']
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      required: true,
      default: ROLES.MEMBER
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true
    },
    joiningDate: {
      type: String,
      required: [true, 'Joining date is required (YYYY-MM-DD)'],
      match: [ISO_DATE_REGEX, 'joiningDate must be formatted as YYYY-MM-DD']
    },
    deactivatedDate: {
      type: String,
      default: '',
      validate: {
        validator(val) {
          return val === '' || ISO_DATE_REGEX.test(val);
        },
        message: 'deactivatedDate must be empty or formatted as YYYY-MM-DD'
      }
    },
    // Chronological active membership intervals preserving historical inactive gaps across reactivations.
    // An interval [startDate, endDate) means eligible when startDate <= date && (!endDate || date < endDate).
    activeIntervals: {
      type: [activeIntervalSchema],
      default: []
    },
    avatarColorIndex: {
      type: Number,
      min: 0,
      max: 15,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: 'avatarColorIndex must be an integer'
      }
    },
    // Materialized integer-paisa ledger caches (always derived/reconciled from Transaction ledger)
    // Negative balances are explicitly allowed and NEVER restrict any feature.
    totalDepositsPaisa: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'totalDepositsPaisa cannot be negative'],
      validate: { validator: Number.isSafeInteger, message: 'totalDepositsPaisa must be a safe integer' }
    },
    // Linked credit from active EXPENSE transactions where this member was selected as Paid By
    // Strictly distinct from Admin Deposits (totalDepositsPaisa).
    totalExpensePayerCreditPaisa: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'totalExpensePayerCreditPaisa cannot be negative'],
      validate: {
        validator: Number.isSafeInteger,
        message: 'totalExpensePayerCreditPaisa must be a safe integer'
      }
    },
    totalExpenseSharePaisa: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'totalExpenseSharePaisa cannot be negative'],
      validate: { validator: Number.isSafeInteger, message: 'totalExpenseSharePaisa must be a safe integer' }
    },
    netSettlementTransferPaisa: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'netSettlementTransferPaisa must be a safe integer'
      }
    },
    currentBalancePaisa: {
      type: Number,
      required: true,
      default: 0,
      validate: { validator: Number.isSafeInteger, message: 'currentBalancePaisa must be a safe integer' }
    },
    activeCombinedGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CombinedGroup',
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: '__v'
  }
);

membershipSchema.index({ householdId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ householdId: 1, isActive: 1, joiningDate: 1 });
membershipSchema.index({ userId: 1, isActive: 1 });

export const Membership = mongoose.models.Membership || mongoose.model('Membership', membershipSchema);
