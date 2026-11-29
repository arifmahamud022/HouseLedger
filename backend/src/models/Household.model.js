import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { CURRENCY_DEFAULTS } from './constants.js';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(length = 8) {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

const householdSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Household name is required'],
      trim: true,
      minlength: [2, 'Household name must be at least 2 characters'],
      maxlength: [80, 'Household name cannot exceed 80 characters']
    },
    currencyCode: {
      type: String,
      required: true,
      default: CURRENCY_DEFAULTS.CODE,
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 6
    },
    currencySymbol: {
      type: String,
      required: true,
      default: CURRENCY_DEFAULTS.SYMBOL,
      trim: true,
      minlength: 1,
      maxlength: 4
    },
    inviteCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      default: () => generateInviteCode(8)
    },
    address: {
      type: String,
      trim: true,
      maxlength: 200,
      default: ''
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true,
    versionKey: '__v'
  }
);

householdSchema.index({ createdByUserId: 1 });

export const Household = mongoose.models.Household || mongoose.model('Household', householdSchema);
