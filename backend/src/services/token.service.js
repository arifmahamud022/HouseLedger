import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AuthenticationError } from '../utils/AppError.js';

/**
 * Computes an irreversible SHA-256 digest of a refresh token for database storage.
 */
export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

const MAX_REVOKED_ACCESS_TOKENS = 10_000;
const DEFAULT_ACCESS_REVOKE_TTL_MS = 30 * 60 * 1000;
const revokedAccessTokens = new Map();

function pruneRevokedAccessTokens(now = Date.now()) {
  for (const [jti, expiresAtMs] of revokedAccessTokens.entries()) {
    if (expiresAtMs <= now) {
      revokedAccessTokens.delete(jti);
    }
  }
}

/**
 * Immediately revokes an access token by its unique `jti` until its natural expiry.
 * Enforces immediate session termination on single-device logout on persistent Render nodes.
 *
 * @param {string|null|undefined} jti
 * @param {number|null|undefined} expSeconds - JWT `exp` claim in UNIX seconds
 */
export function revokeAccessTokenJti(jti, expSeconds = null) {
  if (!jti || typeof jti !== 'string') return;
  const now = Date.now();
  const expiresAtMs =
    typeof expSeconds === 'number' && Number.isFinite(expSeconds)
      ? Math.max(expSeconds * 1000, now + 5_000)
      : now + DEFAULT_ACCESS_REVOKE_TTL_MS;

  if (revokedAccessTokens.size >= MAX_REVOKED_ACCESS_TOKENS) {
    pruneRevokedAccessTokens(now);
    if (revokedAccessTokens.size >= MAX_REVOKED_ACCESS_TOKENS) {
      const oldestKey = revokedAccessTokens.keys().next().value;
      if (oldestKey !== undefined) revokedAccessTokens.delete(oldestKey);
    }
  }

  revokedAccessTokens.set(jti, expiresAtMs);
}

/**
 * Returns true if the given access token `jti` has been explicitly revoked and has not yet expired.
 */
export function isAccessTokenRevoked(jti) {
  if (!jti || typeof jti !== 'string') return false;
  const expiresAtMs = revokedAccessTokens.get(jti);
  if (expiresAtMs === undefined) return false;
  if (expiresAtMs <= Date.now()) {
    revokedAccessTokens.delete(jti);
    return false;
  }
  return true;
}

export function clearRevokedAccessTokens() {
  revokedAccessTokens.clear();
}

/**
 * Signs a short-lived JWT access token carrying user ID, active household, role, tokenVersion, and unique jti.
 */
export function signAccessToken(payload, jwtConfig) {
  const jti = crypto.randomUUID();
  return jwt.sign(
    {
      sub: String(payload.userId),
      hid: payload.householdId ? String(payload.householdId) : null,
      mid: payload.membershipId ? String(payload.membershipId) : null,
      role: payload.role || null,
      tv: payload.tokenVersion ?? 0,
      jti,
      typ: 'access'
    },
    jwtConfig.accessSecret,
    {
      expiresIn: jwtConfig.accessExpiresIn,
      issuer: 'houseledger-api',
      audience: 'houseledger-client'
    }
  );
}

/**
 * Signs a longer-lived JWT refresh token with a unique jti for rotation & replay detection.
 */
export function signRefreshToken(payload, jwtConfig) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    {
      sub: String(payload.userId),
      tv: payload.tokenVersion ?? 0,
      jti,
      typ: 'refresh'
    },
    jwtConfig.refreshSecret,
    {
      expiresIn: jwtConfig.refreshExpiresIn,
      issuer: 'houseledger-api',
      audience: 'houseledger-client'
    }
  );
  const decoded = jwt.decode(token);
  const expiresAt = decoded?.exp ? new Date(decoded.exp * 1000) : new Date(Date.now() + 30 * 86400 * 1000);
  return { token, tokenHash: hashToken(token), expiresAt, jti };
}

/**
 * Verifies an access token strictly against secret, issuer, audience, type, and active revocation denylist.
 */
export function verifyAccessToken(token, jwtConfig) {
  try {
    const decoded = jwt.verify(token, jwtConfig.accessSecret, {
      issuer: 'houseledger-api',
      audience: 'houseledger-client'
    });
    if (decoded.typ !== 'access' || !decoded.sub) {
      throw new AuthenticationError('Invalid access token type');
    }
    if (decoded.jti && isAccessTokenRevoked(decoded.jti)) {
      throw new AuthenticationError('Session has been revoked. Please sign in again.');
    }
    return decoded;
  } catch (err) {
    if (err instanceof AuthenticationError) throw err;
    if (err?.name === 'TokenExpiredError') {
      throw new AuthenticationError('Access token has expired');
    }
    throw new AuthenticationError('Invalid authentication token');
  }
}

/**
 * Verifies a refresh token strictly against secret, issuer, audience, and type.
 */
export function verifyRefreshToken(token, jwtConfig) {
  try {
    const decoded = jwt.verify(token, jwtConfig.refreshSecret, {
      issuer: 'houseledger-api',
      audience: 'houseledger-client'
    });
    if (decoded.typ !== 'refresh' || !decoded.sub) {
      throw new AuthenticationError('Invalid refresh token type');
    }
    return decoded;
  } catch (err) {
    if (err instanceof AuthenticationError) throw err;
    if (err?.name === 'TokenExpiredError') {
      throw new AuthenticationError('Refresh token has expired. Please sign in again.');
    }
    throw new AuthenticationError('Invalid refresh token');
  }
}

/**
 * Signs a short-lived, strictly scoped JWT that ONLY permits completing a mandatory password change.
 * Uses a distinct `typ`, `scope`, and `audience` so it can NEVER pass normal `verifyAccessToken`.
 */
export function signPasswordChangeToken(payload, jwtConfig) {
  const secret = jwtConfig.restrictedSecret || jwtConfig.accessSecret;
  return jwt.sign(
    {
      sub: String(payload.userId),
      tv: payload.tokenVersion ?? 0,
      typ: 'password_change',
      scope: 'PASSWORD_CHANGE_ONLY'
    },
    secret,
    {
      expiresIn: jwtConfig.passwordChangeExpiresIn || '15m',
      issuer: 'houseledger-api',
      audience: 'houseledger-password-change'
    }
  );
}

/**
 * Verifies a restricted first-login / post-reset password change token.
 */
export function verifyPasswordChangeToken(token, jwtConfig) {
  const secret = jwtConfig.restrictedSecret || jwtConfig.accessSecret;
  try {
    const decoded = jwt.verify(token, secret, {
      issuer: 'houseledger-api',
      audience: 'houseledger-password-change'
    });
    if (
      decoded.typ !== 'password_change' ||
      decoded.scope !== 'PASSWORD_CHANGE_ONLY' ||
      !decoded.sub
    ) {
      throw new AuthenticationError('Invalid password change token');
    }
    return decoded;
  } catch (err) {
    if (err instanceof AuthenticationError) throw err;
    if (err?.name === 'TokenExpiredError') {
      throw new AuthenticationError(
        'Password change session has expired. Please sign in again.'
      );
    }
    throw new AuthenticationError('Invalid or expired password change token');
  }
}
