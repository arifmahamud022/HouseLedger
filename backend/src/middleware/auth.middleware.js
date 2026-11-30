import { Household, Membership, ROLES, USER_STATUSES, User } from '../models/index.js';
import { verifyAccessToken, verifyPasswordChangeToken } from '../services/token.service.js';
import { AppError, AuthenticationError, AuthorizationError } from '../utils/AppError.js';

function isUserActive(user) {
  return Boolean(user && user.isGlobalActive !== false && user.status !== USER_STATUSES.INACTIVE);
}

function extractBearerToken(req) {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    throw new AuthenticationError('Missing or malformed Authorization header');
  }
  const rawToken = header.slice(7).trim();
  if (!rawToken) {
    throw new AuthenticationError('Empty authentication token');
  }
  return rawToken;
}

/**
 * Verifies Bearer JWT access token, validates live user & tokenVersion from MongoDB,
 * rejects deactivated accounts/memberships, blocks users who still have `mustChangePassword = true`,
 * and resolves household membership.
 * Restricted password-change tokens can NEVER pass this middleware.
 */
export function authenticate(req, _res, next) {
  let rawToken;
  try {
    rawToken = extractBearerToken(req);
  } catch (err) {
    return next(err);
  }

  const { jwt: jwtConfig } = req.app.locals.config;

  Promise.resolve()
    .then(async () => {
      const claims = verifyAccessToken(rawToken, jwtConfig);
      const user = await User.findById(claims.sub).lean();

      if (!user) {
        throw new AuthenticationError('Account no longer exists');
      }

      if (!isUserActive(user)) {
        throw new AppError('Account has been deactivated', 403, 'ACCOUNT_DEACTIVATED');
      }

      if ((user.tokenVersion ?? 0) !== (claims.tv ?? 0)) {
        throw new AuthenticationError('Session has been revoked. Please sign in again.');
      }

      if (user.mustChangePassword) {
        throw new AppError(
          'Password change is required before accessing household features.',
          403,
          'PASSWORD_CHANGE_REQUIRED'
        );
      }

      const targetHouseholdId = claims.hid || (user.activeHouseholdId ? String(user.activeHouseholdId) : null);
      let membership = null;
      let household = null;

      if (targetHouseholdId) {
        membership = await Membership.findOne({
          householdId: targetHouseholdId,
          userId: user._id
        }).lean();

        if (membership && membership.isActive === false) {
          throw new AppError(
            'Your household membership has been deactivated.',
            403,
            'ACCOUNT_DEACTIVATED'
          );
        }

        if (membership) {
          household = await Household.findById(targetHouseholdId).lean();
        }
      }

      req.auth = {
        userId: String(user._id),
        user,
        householdId: household ? String(household._id) : null,
        household,
        membershipId: membership ? String(membership._id) : null,
        membership,
        role: membership ? membership.role : null,
        accessTokenJti: claims.jti || null,
        accessTokenExp: claims.exp || null,
        isPasswordChangeOnly: false
      };

      next();
    })
    .catch(next);
}

/**
 * Specialized authentication middleware used EXCLUSIVELY on /api/v1/auth/change-password.
 * Accepts either:
 * 1. A restricted `password_change` token (when `user.mustChangePassword === true`), OR
 * 2. A normal `access` token (when a regular user voluntarily updates their password from Settings).
 */
export function authenticateForPasswordChange(req, _res, next) {
  let rawToken;
  try {
    rawToken = extractBearerToken(req);
  } catch (err) {
    return next(err);
  }

  const { jwt: jwtConfig } = req.app.locals.config;

  Promise.resolve()
    .then(async () => {
      let claims;
      let isPasswordChangeOnly = false;

      try {
        claims = verifyPasswordChangeToken(rawToken, jwtConfig);
        isPasswordChangeOnly = true;
      } catch (restrictedErr) {
        // Fallback to standard access token for voluntary password changes
        try {
          claims = verifyAccessToken(rawToken, jwtConfig);
          isPasswordChangeOnly = false;
        } catch (_accessErr) {
          throw restrictedErr;
        }
      }

      const user = await User.findById(claims.sub).lean();
      if (!user) {
        throw new AuthenticationError('Account no longer exists');
      }
      if (!isUserActive(user)) {
        throw new AppError('Account has been deactivated', 403, 'ACCOUNT_DEACTIVATED');
      }

      if ((user.tokenVersion ?? 0) !== (claims.tv ?? 0)) {
        throw new AuthenticationError('Session has expired or been invalidated. Please sign in again.');
      }

      if (isPasswordChangeOnly && !user.mustChangePassword) {
        throw new AuthenticationError('Restricted password-change token is no longer valid.');
      }
      if (!isPasswordChangeOnly && user.mustChangePassword) {
        throw new AuthenticationError(
          'A restricted password-change session is required. Please sign in again.'
        );
      }

      const targetHouseholdId = claims.hid || (user.activeHouseholdId ? String(user.activeHouseholdId) : null);
      let membership = null;
      if (targetHouseholdId) {
        membership = await Membership.findOne({
          householdId: targetHouseholdId,
          userId: user._id
        }).lean();

        if (membership && membership.isActive === false) {
          throw new AppError(
            'Your household membership has been deactivated.',
            403,
            'ACCOUNT_DEACTIVATED'
          );
        }
      }

      req.auth = {
        userId: String(user._id),
        user,
        householdId: membership ? String(membership.householdId) : null,
        household: null,
        membershipId: membership ? String(membership._id) : null,
        membership,
        role: membership ? membership.role : null,
        accessTokenJti: claims.jti || null,
        accessTokenExp: claims.exp || null,
        isPasswordChangeOnly
      };

      next();
    })
    .catch(next);
}

/**
 * Ensures the authenticated user belongs to an active household context.
 * Also guards against cross-household parameter tampering (`:householdId`).
 */
export function requireHouseholdContext(req, _res, next) {
  if (!req.auth?.householdId || !req.auth?.membership) {
    return next(new AuthorizationError('No active household membership found for your account'));
  }

  if (req.params?.householdId && String(req.params.householdId) !== req.auth.householdId) {
    return next(new AuthorizationError('Cross-household access is strictly prohibited'));
  }

  return next();
}

/**
 * Enforces Admin-only authorization verified strictly from live MongoDB membership.
 */
export function requireAdmin(req, _res, next) {
  if (!req.auth?.membership || req.auth.role !== ROLES.ADMIN) {
    return next(new AuthorizationError('Admin permission is required for this action'));
  }
  return next();
}
