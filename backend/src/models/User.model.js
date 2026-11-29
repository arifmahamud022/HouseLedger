import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { BCRYPT_HASH_REGEX, ROLES, USER_STATUSES } from './constants.js';

const refreshTokenSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    deviceInfo: { type: String, trim: true, maxlength: 160, default: '' },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

function sanitizeUserDoc(_doc, ret) {
  delete ret.passwordHash;
  delete ret.refreshTokens;
  return ret;
}

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      alias: 'name',
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
      maxlength: [80, 'Full name cannot exceed 80 characters']
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [120, 'Email cannot exceed 120 characters'],
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address']
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false,
      validate: {
        validator(val) {
          return typeof val === 'string' && BCRYPT_HASH_REGEX.test(val);
        },
        message: 'passwordHash must be a valid bcrypt hash (plain-text passwords are prohibited)'
      }
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      default: ROLES.MEMBER,
      required: true
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 30,
      default: ''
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
    activeHouseholdId: {
      type: mongoose.Schema.Types.ObjectId,
      alias: 'householdId',
      ref: 'Household',
      default: null
    },
    tokenVersion: {
      type: Number,
      default: 0,
      min: 0
    },
    refreshTokens: {
      type: [refreshTokenSchema],
      default: [],
      select: false
    },
    status: {
      type: String,
      enum: Object.values(USER_STATUSES),
      default: USER_STATUSES.ACTIVE,
      required: true
    },
    isGlobalActive: {
      type: Boolean,
      default: true
    },
    mustChangePassword: {
      type: Boolean,
      default: true,
      required: true
    },
    lastLoginAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    versionKey: '__v',
    toJSON: {
      transform: sanitizeUserDoc
    },
    toObject: {
      transform: sanitizeUserDoc
    }
  }
);

userSchema.pre('validate', function syncAccountStatus() {
  if (this.isModified('status') && !this.isModified('isGlobalActive')) {
    this.isGlobalActive = this.status === USER_STATUSES.ACTIVE;
  } else if (this.isModified('isGlobalActive') && !this.isModified('status')) {
    this.status = this.isGlobalActive ? USER_STATUSES.ACTIVE : USER_STATUSES.INACTIVE;
  } else if (this.status === USER_STATUSES.INACTIVE || this.isGlobalActive === false) {
    this.status = USER_STATUSES.INACTIVE;
    this.isGlobalActive = false;
  }
});

userSchema.methods.comparePassword = async function comparePassword(plainPassword) {
  if (typeof plainPassword !== 'string' || !this.passwordHash) {
    return false;
  }
  return bcrypt.compare(plainPassword, this.passwordHash);
};

userSchema.statics.hashPassword = async function hashPassword(plainPassword, saltRounds = 12) {
  if (typeof plainPassword !== 'string' || plainPassword.length < 8) {
    throw new Error('Password must be at least 8 characters long');
  }
  return bcrypt.hash(plainPassword, saltRounds);
};

userSchema.index({ activeHouseholdId: 1, status: 1 });
userSchema.index({ role: 1, status: 1 });

export const User = mongoose.models.User || mongoose.model('User', userSchema);
