import mongoose from 'mongoose';
import {
  ISO_DATE_REGEX,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  YEAR_MONTH_REGEX
} from './constants.js';

const expenseShareSnapshotSchema = new mongoose.Schema(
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
    memberName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    sharePaisa: {
      type: Number,
      required: true,
      min: [1, 'Individual expense share must be positive'],
      validate: {
        validator: Number.isSafeInteger,
        message: 'sharePaisa must be a safe integer in paisa'
      }
    }
  },
  { _id: false }
);

const transactionSchema = new mongoose.Schema(
  {
    householdId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: true,
      immutable: true
    },
    type: {
      type: String,
      enum: Object.values(TRANSACTION_TYPES),
      required: true,
      immutable: true
    },
    status: {
      type: String,
      enum: Object.values(TRANSACTION_STATUSES),
      required: true,
      default: TRANSACTION_STATUSES.ACTIVE
    },
    // Free-text title only (no predefined categories per PRD)
    title: {
      type: String,
      required: [true, 'Transaction title is required'],
      trim: true,
      minlength: [1, 'Title cannot be empty'],
      maxlength: [120, 'Title cannot exceed 120 characters']
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
      default: ''
    },
    // Integer minor units (paisa): 1 BDT = 100 paisa
    amountPaisa: {
      type: Number,
      required: [true, 'amountPaisa is required'],
      min: [1, 'amountPaisa must be greater than 0'],
      max: [100_000_000_000, 'amountPaisa exceeds maximum safe bound'],
      validate: {
        validator: Number.isSafeInteger,
        message: 'amountPaisa must be an integer value in paisa'
      }
    },
    effectiveDate: {
      type: String,
      required: [true, 'effectiveDate is required (YYYY-MM-DD)'],
      match: [ISO_DATE_REGEX, 'effectiveDate must be formatted as YYYY-MM-DD']
    },
    yearMonth: {
      type: String,
      required: true,
      match: [YEAR_MONTH_REGEX, 'yearMonth must be formatted as YYYY-MM']
    },
    // DEPOSIT target member
    targetMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    targetMemberName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    // EXPENSE Paid By — receives full expense-linked payer credit (distinct from Admin Deposit)
    paidByMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    paidByName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    // Expense-linked payer credit in integer paisa (always equals amountPaisa for EXPENSE, 0 otherwise)
    payerCreditPaisa: {
      type: Number,
      default: 0,
      min: [0, 'payerCreditPaisa cannot be negative'],
      validate: {
        validator: Number.isSafeInteger,
        message: 'payerCreditPaisa must be an integer value in paisa'
      }
    },
    // Active Combined Group of the selected Paid By member at expense creation/edit time (if any)
    payerCombinedGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CombinedGroup',
      default: null
    },
    // Created By (authenticated creator — stored separately from Paid By)
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true
    },
    createdByMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      required: true,
      immutable: true
    },
    createdByName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    // BALANCE_TRANSFER (system-generated zero-sum uncombine settlement only)
    fromMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    fromMemberName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    toMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    toMemberName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    combinedGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CombinedGroup',
      default: null
    },
    // Immutable equal-split snapshot preserved at expense date
    eligibleMemberIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'Membership',
      default: []
    },
    shares: {
      type: [expenseShareSnapshotSchema],
      default: []
    },
    // Duplicate submission protection
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: undefined
    },
    // Revision & reversal audit metadata (no silent hard deletion)
    revisionCount: {
      type: Number,
      default: 0,
      min: 0
    },
    lastApprovalRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ApprovalRequest',
      default: null
    },
    reversedAt: {
      type: Date,
      default: null
    },
    reversedByRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ApprovalRequest',
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: '__v'
  }
);

transactionSchema.pre('validate', function deriveYearMonthAndCheckInvariant() {
  if (this.effectiveDate && ISO_DATE_REGEX.test(this.effectiveDate)) {
    this.yearMonth = this.effectiveDate.slice(0, 7);
  }

  if (this.type === TRANSACTION_TYPES.DEPOSIT) {
    if (this.payerCreditPaisa && this.payerCreditPaisa !== 0) {
      this.invalidate('payerCreditPaisa', 'DEPOSIT transactions must not have payerCreditPaisa');
    }
    this.payerCombinedGroupId = null;
    if (!this.targetMemberId) {
      this.invalidate('targetMemberId', 'targetMemberId is required for DEPOSIT transactions');
    }
    if (this.shares && this.shares.length > 0) {
      this.invalidate('shares', 'DEPOSIT transactions cannot include expense split shares');
    }
  } else if (this.type === TRANSACTION_TYPES.EXPENSE) {
    if (!this.paidByMemberId) {
      this.invalidate('paidByMemberId', 'paidByMemberId is required for EXPENSE transactions');
    }
    if (this.payerCreditPaisa === undefined || this.payerCreditPaisa === null || this.payerCreditPaisa === 0) {
      this.payerCreditPaisa = this.amountPaisa;
    } else if (this.payerCreditPaisa !== this.amountPaisa) {
      this.invalidate(
        'payerCreditPaisa',
        `Expense payerCreditPaisa (${this.payerCreditPaisa}) must equal transaction amountPaisa (${this.amountPaisa})`
      );
    }
    if (!this.shares || this.shares.length === 0) {
      this.invalidate('shares', 'EXPENSE transactions must include at least one equal-share snapshot');
    } else {
      const seenMemberIds = new Set();
      let shareSum = 0;
      for (const item of this.shares) {
        const key = String(item.memberId);
        if (seenMemberIds.has(key)) {
          this.invalidate('shares', 'Duplicate memberId detected inside expense shares snapshot');
          break;
        }
        seenMemberIds.add(key);
        shareSum += item.sharePaisa;
      }
      if (shareSum !== this.amountPaisa) {
        this.invalidate(
          'shares',
          `Sum of expense shares (${shareSum}) must equal transaction amountPaisa (${this.amountPaisa})`
        );
      }
    }
  } else if (this.type === TRANSACTION_TYPES.BALANCE_TRANSFER) {
    if (this.payerCreditPaisa && this.payerCreditPaisa !== 0) {
      this.invalidate('payerCreditPaisa', 'BALANCE_TRANSFER transactions must not have payerCreditPaisa');
    }
    this.payerCombinedGroupId = null;
    if (!this.fromMemberId || !this.toMemberId) {
      this.invalidate('fromMemberId', 'fromMemberId and toMemberId are required for BALANCE_TRANSFER transactions');
    } else if (String(this.fromMemberId) === String(this.toMemberId)) {
      this.invalidate('toMemberId', 'fromMemberId and toMemberId must be distinct members');
    }
    if (!this.combinedGroupId) {
      this.invalidate('combinedGroupId', 'combinedGroupId is required for BALANCE_TRANSFER transactions');
    }
    if (this.shares && this.shares.length > 0) {
      this.invalidate('shares', 'BALANCE_TRANSFER transactions cannot include expense split shares');
    }
  }
});

transactionSchema.index({ householdId: 1, effectiveDate: -1, createdAt: -1 });
transactionSchema.index({ householdId: 1, yearMonth: 1, status: 1 });
transactionSchema.index({ householdId: 1, type: 1, status: 1 });
transactionSchema.index({ householdId: 1, targetMemberId: 1, status: 1 });
transactionSchema.index({ householdId: 1, fromMemberId: 1, status: 1 });
transactionSchema.index({ householdId: 1, toMemberId: 1, status: 1 });
transactionSchema.index({ householdId: 1, combinedGroupId: 1, effectiveDate: -1 });
transactionSchema.index({ householdId: 1, 'shares.memberId': 1, status: 1 });
transactionSchema.index(
  { householdId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export const Transaction = mongoose.models.Transaction || mongoose.model('Transaction', transactionSchema);
