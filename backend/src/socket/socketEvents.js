import crypto from 'node:crypto';
import { z } from 'zod';

/**
 * Canonical Phase 13.9 Socket.IO real-time event catalog.
 * REST APIs remain the single source of truth; these events notify authorized
 * household members strictly AFTER successful database commits.
 */
export const SOCKET_EVENTS = Object.freeze({
  EXPENSE_CREATED: 'expense:created',
  EXPENSE_UPDATED: 'expense:updated',
  EXPENSE_CORRECTED: 'expense:corrected',
  DEPOSIT_CREATED: 'deposit:created',
  TRANSACTION_UPDATED: 'transaction:updated',
  APPROVAL_CREATED: 'approval:created',
  APPROVAL_APPROVED: 'approval:approved',
  APPROVAL_REJECTED: 'approval:rejected',
  MEMBER_UPDATED: 'member:updated',
  COMBINED_GROUP_CREATED: 'combined_group:created',
  COMBINED_GROUP_UNCOMBINED: 'combined_group:uncombined',
  NOTIFICATION_CREATED: 'notification:created',
  DASHBOARD_REFRESH: 'dashboard:refresh',
  HOUSEHOLD_UPDATED: 'household:updated',
  SESSION_SYNC: 'session:sync',
  SESSION_REVOKED: 'session:revoked',

  // Backward-compatible aliases pointing to canonical event names
  REQUEST_CREATED: 'approval:created',
  REQUEST_APPROVED: 'approval:approved',
  REQUEST_REJECTED: 'approval:rejected',
  NOTIFICATION_NEW: 'notification:created'
});

export const ALLOWED_SOCKET_EVENT_NAMES = new Set(Object.values(SOCKET_EVENTS));

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'temporaryPassword',
  'initialPassword',
  'confirmPassword',
  'refreshToken',
  'refreshTokens',
  'accessToken',
  'tokenVersion',
  'inviteCode',
  'jwtSecret'
]);

/**
 * Recursively clones and strips sensitive credentials or restricted household secrets
 * before any real-time Socket.IO payload is emitted.
 */
export function sanitizeSocketData(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;

  // Handle BSON ObjectIds or objects with custom toHexString()
  if (typeof value.toHexString === 'function') {
    return value.toHexString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeSocketData(item, depth + 1));
  }

  const plain = typeof value.toObject === 'function' ? value.toObject() : value;
  const cleaned = {};
  for (const [key, val] of Object.entries(plain)) {
    if (SENSITIVE_KEYS.has(key)) continue;
    cleaned[key] = sanitizeSocketData(val, depth + 1);
  }
  return cleaned;
}

export const socketEnvelopeSchema = z.object({
  eventId: z.string().trim().min(1).max(160),
  type: z.string().refine((val) => ALLOWED_SOCKET_EVENT_NAMES.has(val), {
    message: 'Unsupported Socket.IO event name'
  }),
  householdId: z.string().trim().min(1).max(64),
  actorUserId: z.string().trim().min(1).max(64).nullable(),
  emittedAt: z.string().datetime(),
  data: z.record(z.string(), z.unknown())
});

export const clientHouseholdJoinSchema = z.union([
  z.string().trim().min(1).max(64),
  z.object({
    householdId: z.string().trim().min(1).max(64)
  })
]);

export const clientResyncSchema = z
  .object({
    lastSeenAt: z.string().datetime().optional()
  })
  .optional()
  .default({});

/**
 * Builds, sanitizes, and validates a standardized, deduplicatable real-time event envelope
 * emitted strictly AFTER a MongoDB commit succeeds.
 */
export function buildSocketPayload({
  householdId,
  type,
  data = {},
  actorUserId = null,
  eventId = crypto.randomUUID()
}) {
  const sanitizedData = sanitizeSocketData(
    data && typeof data === 'object' && !Array.isArray(data) ? data : { value: data }
  );

  const envelope = {
    eventId: String(eventId),
    type: String(type),
    householdId: String(householdId),
    actorUserId: actorUserId ? String(actorUserId) : null,
    emittedAt: new Date().toISOString(),
    data: sanitizedData
  };

  return socketEnvelopeSchema.parse(envelope);
}
