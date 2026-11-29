import { connectDatabase, disconnectDatabase, runInTransaction } from '../config/database.js';
import { loadEnvConfig } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  AUDIT_ACTIONS,
  AuditLog,
  Household,
  Membership,
  ROLES,
  USER_STATUSES,
  User
} from '../models/index.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Idempotent, one-time initial Admin + Household bootstrapper.
 *
 * Security invariants:
 * - Credentials are supplied strictly via environment variables (never hardcoded).
 * - Password is stored exclusively as a bcrypt hash via User.hashPassword().
 * - Runs at most once: prevents duplicate Admin creation on server restarts even if
 *   environment variables are edited later.
 * - Initial Admin defaults to `mustChangePassword = false` unless `forcePasswordRotation`
 *   is deliberately enabled.
 * - Never exposes passwords, hashes, or raw credentials in logs or return values.
 */
export async function bootstrapInitialAdmin({
  householdName,
  adminName,
  adminEmail,
  adminPassword,
  saltRounds = 12,
  forcePasswordRotation = false,
  log = logger,
  runTx = runInTransaction
}) {
  const cleanHouseholdName = typeof householdName === 'string' ? householdName.trim() : '';
  const cleanAdminName = typeof adminName === 'string' ? adminName.trim() : '';
  const normalizedEmail = typeof adminEmail === 'string' ? adminEmail.trim().toLowerCase() : '';

  if (!cleanHouseholdName || !cleanAdminName || !normalizedEmail || !adminPassword) {
    throw new Error(
      'Missing bootstrap env vars: INITIAL_HOUSEHOLD_NAME, INITIAL_ADMIN_NAME, INITIAL_ADMIN_EMAIL, INITIAL_ADMIN_PASSWORD'
    );
  }
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw new Error('INITIAL_ADMIN_EMAIL must be a valid email address');
  }
  if (typeof adminPassword !== 'string' || adminPassword.length < 8) {
    throw new Error('INITIAL_ADMIN_PASSWORD must be at least 8 characters long');
  }

  // 1. Prevent duplicate Admin creation on server restarts (system-wide one-time guard)
  const existingAdminMembership = await Membership.findOne({ role: ROLES.ADMIN })
    .select('_id householdId userId')
    .lean();
  if (existingAdminMembership) {
    log.info(
      { householdId: String(existingAdminMembership.householdId) },
      'Initial Admin already exists; skipping one-time bootstrap'
    );
    return {
      created: false,
      reason: 'ADMIN_ALREADY_EXISTS',
      userId: existingAdminMembership.userId,
      householdId: existingAdminMembership.householdId,
      membershipId: existingAdminMembership._id
    };
  }

  // 2. Prevent duplicate user creation if the configured email already exists
  const existingUser = await User.findOne({ email: normalizedEmail })
    .select('_id activeHouseholdId')
    .lean();
  if (existingUser) {
    log.info('Configured initial Admin account already exists; skipping bootstrap');
    return {
      created: false,
      reason: 'USER_ALREADY_EXISTS',
      userId: existingUser._id,
      householdId: existingUser.activeHouseholdId || null
    };
  }

  const passwordHash = await User.hashPassword(adminPassword, saltRounds);
  const todayIso = new Date().toISOString().slice(0, 10);

  try {
    return await runTx(async (session) => {
      const [user] = await User.create(
        [
          {
            fullName: cleanAdminName,
            email: normalizedEmail,
            passwordHash,
            role: ROLES.ADMIN,
            status: USER_STATUSES.ACTIVE,
            isGlobalActive: true,
            avatarColorIndex: 0,
            mustChangePassword: Boolean(forcePasswordRotation)
          }
        ],
        { session }
      );

      const [household] = await Household.create(
        [
          {
            name: cleanHouseholdName,
            createdByUserId: user._id
          }
        ],
        { session }
      );

      const [membership] = await Membership.create(
        [
          {
            householdId: household._id,
            userId: user._id,
            displayName: user.fullName,
            role: ROLES.ADMIN,
            isActive: true,
            joiningDate: todayIso,
            avatarColorIndex: 0
          }
        ],
        { session }
      );

      user.activeHouseholdId = household._id;
      await user.save({ session });

      await AuditLog.create(
        [
          {
            householdId: household._id,
            action: AUDIT_ACTIONS.HOUSEHOLD_CREATED,
            actorUserId: user._id,
            actorMemberId: membership._id,
            actorName: user.fullName,
            targetType: 'HOUSEHOLD',
            targetId: household._id,
            summary: `Initial household "${household.name}" bootstrapped with Admin ${user.fullName}`
          }
        ],
        { session }
      );

      log.info(
        { householdId: String(household._id), mustChangePassword: Boolean(forcePasswordRotation) },
        'Initial Admin and Household bootstrapped successfully'
      );

      return {
        created: true,
        userId: user._id,
        householdId: household._id,
        membershipId: membership._id,
        mustChangePassword: Boolean(forcePasswordRotation)
      };
    });
  } catch (err) {
    // Handle concurrent multi-instance startup duplicate key race cleanly
    if (err?.code === 11000) {
      log.info('Concurrent initial Admin bootstrap detected; skipping duplicate creation');
      return {
        created: false,
        reason: 'CONCURRENT_BOOTSTRAP_SKIPPED'
      };
    }
    throw err;
  }
}

/**
 * Server-startup helper: runs one-time initial Admin bootstrap when INITIAL_ADMIN_* env vars
 * are present. No-ops safely when env vars are unset or an Admin already exists.
 */
export async function bootstrapInitialAdminFromEnv(config, log = logger, env = process.env) {
  const adminName = env.INITIAL_ADMIN_NAME || env.BOOTSTRAP_ADMIN_NAME || '';
  const adminEmail = env.INITIAL_ADMIN_EMAIL || env.BOOTSTRAP_ADMIN_EMAIL || '';
  const adminPassword = env.INITIAL_ADMIN_PASSWORD || env.BOOTSTRAP_ADMIN_PASSWORD || '';
  const householdName =
    env.INITIAL_HOUSEHOLD_NAME || env.BOOTSTRAP_HOUSEHOLD_NAME || 'Primary Household';
  const forcePasswordRotation = env.INITIAL_ADMIN_MUST_CHANGE_PASSWORD === 'true';

  const anyConfigured = Boolean(adminName.trim() || adminEmail.trim() || adminPassword);
  if (!anyConfigured) {
    return { created: false, reason: 'NOT_CONFIGURED' };
  }

  return bootstrapInitialAdmin({
    householdName,
    adminName,
    adminEmail,
    adminPassword,
    saltRounds: config?.bcryptSaltRounds ?? 12,
    forcePasswordRotation,
    log
  });
}

// Execute when invoked directly via CLI: `node src/scripts/bootstrapAdmin.js`
if (process.argv[1] && process.argv[1].endsWith('bootstrapAdmin.js')) {
  const config = loadEnvConfig();
  connectDatabase(config.mongodbUri)
    .then(() =>
      bootstrapInitialAdmin({
        householdName: process.env.INITIAL_HOUSEHOLD_NAME || process.env.BOOTSTRAP_HOUSEHOLD_NAME,
        adminName: process.env.INITIAL_ADMIN_NAME || process.env.BOOTSTRAP_ADMIN_NAME,
        adminEmail: process.env.INITIAL_ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL,
        adminPassword: process.env.INITIAL_ADMIN_PASSWORD || process.env.BOOTSTRAP_ADMIN_PASSWORD,
        saltRounds: config.bcryptSaltRounds,
        forcePasswordRotation: process.env.INITIAL_ADMIN_MUST_CHANGE_PASSWORD === 'true'
      })
    )
    .then((result) => {
      logger.info(
        {
          created: result.created,
          reason: result.reason,
          householdId: result.householdId ? String(result.householdId) : null
        },
        'Bootstrap admin script finished'
      );
      return disconnectDatabase();
    })
    .catch(async (err) => {
      logger.error({ err: err.message }, 'Bootstrap admin failed');
      await disconnectDatabase();
      process.exit(1);
    });
}
