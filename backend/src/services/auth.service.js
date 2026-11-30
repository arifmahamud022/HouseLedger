import bcrypt from 'bcryptjs';
import {
  AUDIT_ACTIONS,
  AuditLog,
  Household,
  Membership,
  USER_STATUSES,
  User
} from '../models/index.js';
import {
  hashToken,
  revokeAccessTokenJti,
  signAccessToken,
  signPasswordChangeToken,
  signRefreshToken,
  verifyRefreshToken
} from './token.service.js';
import { AppError, AuthenticationError, ValidationError } from '../utils/AppError.js';

const MAX_ACTIVE_REFRESH_TOKENS = 10;
// Pre-computed bcrypt hash used when email does not exist to prevent timing-based account enumeration
const DUMMY_BCRYPT_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8M8M5F8kB7V6n9sX3J7u5p7yT9Y1Wq';

function isUserAccountActive(user) {
  return Boolean(user && user.isGlobalActive !== false && user.status !== USER_STATUSES.INACTIVE);
}

async function resolveActiveContext(user) {
  let membership = null;
  if (user.activeHouseholdId) {
    membership = await Membership.findOne({
      householdId: user.activeHouseholdId,
      userId: user._id
    }).lean();
  }
  if (!membership) {
    membership = await Membership.findOne({ userId: user._id }).sort({ createdAt: 1 }).lean();
  }
  const household = membership ? await Household.findById(membership.householdId).lean() : null;
  return { membership, household };
}

function buildUserResponse(user, membership, household) {
  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    phone: user.phone || '',
    avatarColorIndex: user.avatarColorIndex ?? 0,
    mustChangePassword: Boolean(user.mustChangePassword),
    activeHouseholdId: household ? String(household._id) : null,
    household: household
      ? {
          id: String(household._id),
          name: household.name,
          currencyCode: household.currencyCode,
          currencySymbol: household.currencySymbol,
          inviteCode: membership?.role === 'ADMIN' ? household.inviteCode : undefined
        }
      : null,
    membership: membership
      ? {
          id: String(membership._id),
          role: membership.role,
          isActive: membership.isActive,
          joiningDate: membership.joiningDate,
          deactivatedDate: membership.deactivatedDate || '',
          currentBalancePaisa: membership.currentBalancePaisa,
          totalDepositsPaisa: membership.totalDepositsPaisa,
          totalExpensePayerCreditPaisa: membership.totalExpensePayerCreditPaisa ?? 0,
          totalExpenseSharePaisa: membership.totalExpenseSharePaisa,
          netSettlementTransferPaisa: membership.netSettlementTransferPaisa ?? 0,
          activeCombinedGroupId: membership.activeCombinedGroupId
            ? String(membership.activeCombinedGroupId)
            : null
        }
      : null
  };
}

/**
 * Authenticates a user with email & bcrypt-verified password.
 * Checks account & household membership status, rejecting deactivated accounts.
 * If `user.mustChangePassword` is true, issues ONLY a restricted password-change token
 * without exposing household data or granting normal session access.
 */
export async function loginUser({ email, password, deviceInfo = '' }, config) {
  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash +refreshTokens');
  if (!user) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    throw new AuthenticationError('Invalid email or password');
  }

  const passwordValid = await bcrypt.compare(password, user.passwordHash);
  if (!passwordValid) {
    throw new AuthenticationError('Invalid email or password');
  }

  if (!isUserAccountActive(user)) {
    throw new AppError(
      'Your account has been deactivated. Please contact your household admin.',
      403,
      'ACCOUNT_DEACTIVATED'
    );
  }

  const { membership, household } = await resolveActiveContext(user);
  if (membership && membership.isActive === false) {
    throw new AppError(
      'Your household membership has been deactivated. Please contact your household admin.',
      403,
      'ACCOUNT_DEACTIVATED'
    );
  }

  // Mandatory first-login / post-reset gate: strictly restricted token, zero household data leaked
  if (user.mustChangePassword) {
    const passwordChangeToken = signPasswordChangeToken(
      { userId: user._id, tokenVersion: user.tokenVersion },
      config.jwt
    );

    return {
      mustChangePassword: true,
      passwordChangeToken,
      accessToken: null,
      refreshToken: null,
      user: {
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        mustChangePassword: true
      }
    };
  }

  if (household && (!user.activeHouseholdId || String(user.activeHouseholdId) !== String(household._id))) {
    user.activeHouseholdId = household._id;
  }

  const accessToken = signAccessToken(
    {
      userId: user._id,
      householdId: household?._id || null,
      membershipId: membership?._id || null,
      role: membership?.role || null,
      tokenVersion: user.tokenVersion
    },
    config.jwt
  );

  const refresh = signRefreshToken(
    { userId: user._id, tokenVersion: user.tokenVersion },
    config.jwt
  );

  const now = new Date();
  const pruned = (user.refreshTokens || [])
    .filter((entry) => entry.expiresAt > now)
    .slice(-(MAX_ACTIVE_REFRESH_TOKENS - 1));

  pruned.push({
    tokenHash: refresh.tokenHash,
    expiresAt: refresh.expiresAt,
    deviceInfo
  });

  user.refreshTokens = pruned;
  user.lastLoginAt = now;
  await user.save();

  return {
    mustChangePassword: false,
    passwordChangeToken: null,
    accessToken,
    refreshToken: refresh.token,
    user: buildUserResponse(user, membership, household)
  };
}

/**
 * Rotates a valid refresh token. Reused/revoked refresh tokens trigger immediate revocation.
 * Also blocks refresh if the user is deactivated or flagged for a mandatory password change.
 */
export async function refreshUserSession({ refreshToken, deviceInfo = '' }, config) {
  const claims = verifyRefreshToken(refreshToken, config.jwt);
  const user = await User.findById(claims.sub).select('+refreshTokens');
  if (!isUserAccountActive(user)) {
    throw new AppError('Account is inactive or unavailable', 403, 'ACCOUNT_DEACTIVATED');
  }

  if (user.mustChangePassword) {
    throw new AppError(
      'Password change is required before refreshing session.',
      403,
      'PASSWORD_CHANGE_REQUIRED'
    );
  }

  if ((user.tokenVersion ?? 0) !== (claims.tv ?? 0)) {
    throw new AuthenticationError('Session revoked. Please sign in again.');
  }

  const incomingHash = hashToken(refreshToken);
  const now = new Date();
  const existingIdx = (user.refreshTokens || []).findIndex(
    (entry) => entry.tokenHash === incomingHash && entry.expiresAt > now
  );

  if (existingIdx === -1) {
    // Replay detection: invalidate all refresh tokens for this user
    user.refreshTokens = [];
    user.tokenVersion += 1;
    await user.save();
    throw new AuthenticationError('Refresh token reuse or revocation detected. Please sign in again.');
  }

  const { membership, household } = await resolveActiveContext(user);
  if (membership && membership.isActive === false) {
    throw new AppError(
      'Your household membership has been deactivated. Please contact your household admin.',
      403,
      'ACCOUNT_DEACTIVATED'
    );
  }
  const accessToken = signAccessToken(
    {
      userId: user._id,
      householdId: household?._id || null,
      membershipId: membership?._id || null,
      role: membership?.role || null,
      tokenVersion: user.tokenVersion
    },
    config.jwt
  );

  const rotatedRefresh = signRefreshToken(
    { userId: user._id, tokenVersion: user.tokenVersion },
    config.jwt
  );

  const updatedTokens = (user.refreshTokens || [])
    .filter((entry, idx) => idx !== existingIdx && entry.expiresAt > now)
    .slice(-(MAX_ACTIVE_REFRESH_TOKENS - 1));

  updatedTokens.push({
    tokenHash: rotatedRefresh.tokenHash,
    expiresAt: rotatedRefresh.expiresAt,
    deviceInfo
  });

  user.refreshTokens = updatedTokens;
  await user.save();

  return {
    mustChangePassword: false,
    accessToken,
    refreshToken: rotatedRefresh.token,
    user: buildUserResponse(user, membership, household)
  };
}

/**
 * Logs out the current session by immediately revoking the caller's access token jti,
 * removing the provided refresh token (or revoking all sessions if omitted or no refresh tokens remain).
 */
export async function logoutUser({ userId, refreshToken, accessTokenJti = null, accessTokenExp = null }) {
  if (accessTokenJti) {
    revokeAccessTokenJti(accessTokenJti, accessTokenExp);
  }

  const user = await User.findById(userId).select('+refreshTokens');
  if (!user) return { revokedAllSessions: !refreshToken };

  let revokedAllSessions = false;
  if (refreshToken) {
    const incomingHash = hashToken(refreshToken);
    const now = new Date();
    user.refreshTokens = (user.refreshTokens || []).filter(
      (entry) => entry.tokenHash !== incomingHash && entry.expiresAt > now
    );
    if (user.refreshTokens.length === 0) {
      user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      revokedAllSessions = true;
    }
  } else {
    user.refreshTokens = [];
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    revokedAllSessions = true;
  }
  await user.save();
  return { revokedAllSessions };
}

/**
 * Verifies current password, rejects identical new passwords, updates bcrypt hash,
 * clears `mustChangePassword = false`, increments tokenVersion (invalidating any restricted
 * first-login token and prior sessions), records an immutable audit event, and issues a full session.
 */
export async function changeUserPassword(
  { userId, householdId, membershipId, currentPassword, newPassword, deviceInfo = '', requestId = '' },
  config
) {
  const user = await User.findById(userId).select('+passwordHash +refreshTokens');
  if (!user) {
    throw new AuthenticationError('User not found');
  }
  if (!isUserAccountActive(user)) {
    throw new AppError('Account has been deactivated', 403, 'ACCOUNT_DEACTIVATED');
  }

  const matchesCurrent = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!matchesCurrent) {
    throw new ValidationError('Current password is incorrect', [
      { field: 'body.currentPassword', message: 'Current password is incorrect' }
    ]);
  }

  const sameAsExisting = await bcrypt.compare(newPassword, user.passwordHash);
  if (sameAsExisting) {
    throw new ValidationError('New password must differ from current password', [
      { field: 'body.newPassword', message: 'New password must differ from current password' }
    ]);
  }

  const wasMandatoryChange = Boolean(user.mustChangePassword);
  const { membership, household } = await resolveActiveContext(user);
  if (membership && membership.isActive === false) {
    throw new AppError(
      'Your household membership has been deactivated. Please contact your household admin.',
      403,
      'ACCOUNT_DEACTIVATED'
    );
  }
  if (household && (!user.activeHouseholdId || String(user.activeHouseholdId) !== String(household._id))) {
    user.activeHouseholdId = household._id;
  }

  user.passwordHash = await bcrypt.hash(newPassword, config.bcryptSaltRounds);
  user.mustChangePassword = false;
  user.tokenVersion += 1;
  user.lastLoginAt = new Date();

  const accessToken = signAccessToken(
    {
      userId: user._id,
      householdId: household?._id || null,
      membershipId: membership?._id || null,
      role: membership?.role || null,
      tokenVersion: user.tokenVersion
    },
    config.jwt
  );
  const freshRefresh = signRefreshToken(
    { userId: user._id, tokenVersion: user.tokenVersion },
    config.jwt
  );
  user.refreshTokens = [
    {
      tokenHash: freshRefresh.tokenHash,
      expiresAt: freshRefresh.expiresAt,
      deviceInfo: deviceInfo || (wasMandatoryChange ? 'first-login-password-change' : 'password-change-session')
    }
  ];
  await user.save();

  const resolvedHouseholdId = householdId || (household ? String(household._id) : null);
  const resolvedMembershipId = membershipId || (membership ? String(membership._id) : null);

  if (resolvedHouseholdId) {
    await AuditLog.create({
      householdId: resolvedHouseholdId,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      actorUserId: user._id,
      actorMemberId: resolvedMembershipId,
      actorName: user.fullName,
      targetType: 'USER',
      targetId: user._id,
      summary: wasMandatoryChange
        ? `${user.fullName} completed mandatory first-login password change`
        : `${user.fullName} changed account password`,
      requestId
    });
  }

  return {
    mustChangePassword: false,
    accessToken,
    refreshToken: freshRefresh.token,
    user: buildUserResponse(user, membership, household)
  };
}

/**
 * Returns the authenticated user's profile, active household, and all household memberships.
 */
export async function getAuthenticatedProfile(authContext) {
  const memberships = await Membership.find({ userId: authContext.userId })
    .populate('householdId', 'name currencyCode currencySymbol')
    .lean();

  return {
    ...buildUserResponse(authContext.user, authContext.membership, authContext.household),
    households: memberships
      .filter((m) => m.householdId)
      .map((m) => ({
        householdId: String(m.householdId._id),
        name: m.householdId.name,
        currencyCode: m.householdId.currencyCode,
        currencySymbol: m.householdId.currencySymbol,
        membershipId: String(m._id),
        role: m.role,
        isActive: m.isActive
      }))
  };
}
