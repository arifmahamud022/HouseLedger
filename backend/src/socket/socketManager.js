import { Server } from 'socket.io';
import { Membership, USER_STATUSES, User } from '../models/index.js';
import { isAccessTokenRevoked, verifyAccessToken } from '../services/token.service.js';
import {
  SOCKET_EVENTS,
  buildSocketPayload,
  clientHouseholdJoinSchema,
  clientResyncSchema
} from './socketEvents.js';

let ioInstance = null;

const DEDUP_TTL_MS = 60_000;
const MAX_DEDUP_ENTRIES = 5_000;
const recentEventCache = new Map();

export function getHouseholdRoom(householdId) {
  return `household:${String(householdId)}`;
}

export function getMemberRoom(memberId) {
  return `member:${String(memberId)}`;
}

export function getUserRoom(userId) {
  return `user:${String(userId)}`;
}

export function clearSocketEventDeduplicationCache() {
  recentEventCache.clear();
}

function isDuplicateAndRemember(dedupKey) {
  const now = Date.now();
  const existingExpiry = recentEventCache.get(dedupKey);
  if (existingExpiry && existingExpiry > now) {
    return true;
  }

  if (recentEventCache.size >= MAX_DEDUP_ENTRIES) {
    for (const [key, expiry] of recentEventCache.entries()) {
      if (expiry <= now) recentEventCache.delete(key);
    }
    if (recentEventCache.size >= MAX_DEDUP_ENTRIES) {
      const oldestKey = recentEventCache.keys().next().value;
      if (oldestKey !== undefined) recentEventCache.delete(oldestKey);
    }
  }

  recentEventCache.set(dedupKey, now + DEDUP_TTL_MS);
  return false;
}

/**
 * Revalidates live User status, password-change requirement, tokenVersion, and active Membership
 * against MongoDB. Used during handshake AND reconnect/resync checks.
 */
async function validateLiveSocketIdentity(userId, householdId, tokenVersion, accessTokenJti = null) {
  if (accessTokenJti && isAccessTokenRevoked(accessTokenJti)) {
    return { ok: false, code: 'SESSION_INVALID' };
  }

  const user = await User.findById(userId).lean();
  if (
    !user ||
    user.isGlobalActive === false ||
    user.status === USER_STATUSES.INACTIVE ||
    (user.tokenVersion ?? 0) !== (tokenVersion ?? 0)
  ) {
    return { ok: false, code: 'SESSION_INVALID' };
  }

  if (user.mustChangePassword) {
    return { ok: false, code: 'PASSWORD_CHANGE_REQUIRED' };
  }

  const resolvedHouseholdId = householdId || (user.activeHouseholdId ? String(user.activeHouseholdId) : null);
  if (!resolvedHouseholdId) {
    return { ok: false, code: 'HOUSEHOLD_MEMBERSHIP_REQUIRED' };
  }

  const membership = await Membership.findOne({
    householdId: resolvedHouseholdId,
    userId: user._id
  }).lean();

  if (!membership || membership.isActive === false) {
    return { ok: false, code: 'HOUSEHOLD_ACCESS_DENIED' };
  }

  return {
    ok: true,
    userId: String(user._id),
    householdId: String(resolvedHouseholdId),
    membershipId: String(membership._id),
    role: membership.role,
    tokenVersion: user.tokenVersion ?? 0
  };
}

/**
 * Builds a strict Socket.IO CORS origin validator matching Express API policy:
 * - Requests without an `Origin` header (native Flutter mobile / non-browser clients) are allowed.
 * - Browser requests with an `Origin` header must match an explicit entry in `config.corsOrigins`.
 * - In production, an empty `corsOrigins` list NEVER falls back to permissive reflection (`origin: true`);
 *   it rejects all browser cross-origin requests while continuing to allow native mobile clients.
 * - In non-production (`development`/`test`), an empty allowlist permits local tooling origins.
 *
 * @param {ReturnType<import('../config/env.js').loadEnvConfig>} config
 */
export function createSocketCorsOriginValidator(config) {
  const allowedOrigins = Array.isArray(config?.corsOrigins) ? config.corsOrigins : [];
  const isProduction = Boolean(config?.isProduction);

  return function validateSocketCorsOrigin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    if (!isProduction && allowedOrigins.length === 0) {
      return callback(null, true);
    }
    return callback(new Error(`Origin not allowed by Socket.IO CORS policy: ${origin}`), false);
  };
}

/**
 * Initializes the JWT-authenticated Socket.IO server with strict household & member room isolation.
 * Rooms are derived EXCLUSIVELY from server-verified JWT + live MongoDB membership records;
 * client-supplied household room IDs are NEVER trusted.
 *
 * @param {import('node:http').Server} httpServer
 * @param {ReturnType<import('../config/env.js').loadEnvConfig>} config
 * @param {import('pino').Logger} log
 */
export function initSocketServer(httpServer, config, log) {
  const io = new Server(httpServer, {
    cors: {
      origin: createSocketCorsOriginValidator(config),
      credentials: true,
      methods: ['GET', 'POST']
    },
    pingInterval: 25000,
    pingTimeout: 20000
  });

  // 1. Authenticate every socket handshake via JWT + live MongoDB status & Membership check
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const bearerToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : null;
      const token = socket.handshake.auth?.token || bearerToken;

      if (!token) {
        return next(new Error('AUTHENTICATION_REQUIRED'));
      }

      const claims = verifyAccessToken(token, config.jwt);
      const verified = await validateLiveSocketIdentity(
        claims.sub,
        claims.hid,
        claims.tv ?? 0,
        claims.jti || null
      );
      if (!verified.ok) {
        return next(new Error(verified.code));
      }

      socket.data.userId = verified.userId;
      socket.data.householdId = verified.householdId;
      socket.data.membershipId = verified.membershipId;
      socket.data.role = verified.role;
      socket.data.tokenVersion = verified.tokenVersion;
      socket.data.accessTokenJti = claims.jti || null;
      socket.data.connectedAt = new Date().toISOString();
      socket.data.reconnected = Boolean(socket.handshake.auth?.lastSeenAt || socket.handshake.auth?.reconnected);
      return next();
    } catch (err) {
      log?.warn({ err: err.message }, 'Socket.IO handshake rejected');
      return next(new Error('AUTHENTICATION_FAILED'));
    }
  });

  // 2. Connection, secure room binding, reconnection resync, and disconnection lifecycle
  io.on('connection', (socket) => {
    const { userId, householdId, membershipId, reconnected } = socket.data;
    const householdRoom = getHouseholdRoom(householdId);
    const memberRoom = getMemberRoom(membershipId);
    const userRoom = getUserRoom(userId);

    socket.join(householdRoom);
    socket.join(memberRoom);
    socket.join(userRoom);

    log?.info(
      { socketId: socket.id, userId, householdId, membershipId, reconnected },
      'Socket connected and joined verified rooms'
    );

    // Notify client with authoritative server-bound rooms and prompt REST API refresh on connect/reconnect
    const syncPayload = buildSocketPayload({
      householdId,
      type: SOCKET_EVENTS.SESSION_SYNC,
      actorUserId: userId,
      data: {
        householdId,
        memberId: membershipId,
        userId,
        serverTime: new Date().toISOString(),
        refreshRequired: true,
        reason: reconnected ? 'RECONNECTED' : 'CONNECTED'
      }
    });
    socket.emit(SOCKET_EVENTS.SESSION_SYNC, syncPayload);

    // Guarded room verification: NEVER trust client-supplied household IDs or allow switching to unauthorized rooms
    socket.on('household:join', async (rawPayload, ack) => {
      const parsed = clientHouseholdJoinSchema.safeParse(rawPayload);
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'INVALID_PAYLOAD' });
        }
        return;
      }

      const requestedHouseholdId =
        typeof parsed.data === 'string' ? parsed.data : parsed.data.householdId;

      if (String(requestedHouseholdId) !== String(socket.data.householdId)) {
        log?.warn(
          {
            socketId: socket.id,
            userId: socket.data.userId,
            verifiedHouseholdId: socket.data.householdId,
            requestedHouseholdId
          },
          'Blocked unauthorized cross-household room join attempt'
        );
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'CROSS_HOUSEHOLD_ACCESS_DENIED' });
        }
        return;
      }

      const verified = await validateLiveSocketIdentity(
        socket.data.userId,
        socket.data.householdId,
        socket.data.tokenVersion,
        socket.data.accessTokenJti
      );
      if (!verified.ok) {
        socket.emit(
          SOCKET_EVENTS.SESSION_REVOKED,
          buildSocketPayload({
            householdId: socket.data.householdId,
            type: SOCKET_EVENTS.SESSION_REVOKED,
            actorUserId: socket.data.userId,
            data: { reason: verified.code }
          })
        );
        if (typeof ack === 'function') {
          ack({ ok: false, error: verified.code });
        }
        socket.disconnect(true);
        return;
      }

      if (typeof ack === 'function') {
        ack({
          ok: true,
          householdId: socket.data.householdId,
          memberId: socket.data.membershipId,
          refreshRequired: true
        });
      }
    });

    // Reconnection / resume handler: revalidates live user + membership status and signals REST refresh
    socket.on('session:resync', async (rawPayload, ack) => {
      const parsed = clientResyncSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'INVALID_PAYLOAD' });
        }
        return;
      }

      try {
        const verified = await validateLiveSocketIdentity(
          socket.data.userId,
          socket.data.householdId,
          socket.data.tokenVersion,
          socket.data.accessTokenJti
        );

        if (!verified.ok) {
          socket.emit(
            SOCKET_EVENTS.SESSION_REVOKED,
            buildSocketPayload({
              householdId: socket.data.householdId,
              type: SOCKET_EVENTS.SESSION_REVOKED,
              actorUserId: socket.data.userId,
              data: { reason: verified.code }
            })
          );
          if (typeof ack === 'function') {
            ack({ ok: false, error: verified.code });
          }
          socket.disconnect(true);
          return;
        }

        if (typeof ack === 'function') {
          ack({
            ok: true,
            householdId: verified.householdId,
            memberId: verified.membershipId,
            serverTime: new Date().toISOString(),
            refreshRequired: true
          });
        }
      } catch (_err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'RESYNC_FAILED' });
        }
      }
    });

    socket.on('disconnect', (reason) => {
      log?.debug({ socketId: socket.id, userId, householdId, reason }, 'Socket disconnected');
    });

    socket.on('error', (err) => {
      log?.warn({ socketId: socket.id, userId, err: err?.message }, 'Socket error');
    });
  });

  ioInstance = io;
  return io;
}

export function setSocketInstance(io) {
  ioInstance = io;
}

export function getSocketInstance() {
  return ioInstance;
}

function emitValidatedRoomEvent(room, householdId, eventName, data, { actorUserId = null, eventId } = {}) {
  if (!ioInstance) return null;

  const payload = buildSocketPayload({
    householdId,
    type: eventName,
    data,
    actorUserId,
    eventId
  });

  const dedupKey = `${room}:${eventName}:${payload.eventId}`;
  if (isDuplicateAndRemember(dedupKey)) {
    return { ...payload, deduplicated: true };
  }

  ioInstance.to(room).emit(eventName, payload);
  return payload;
}

/**
 * Emits a post-commit, validated, deduplicated real-time event to every connected member
 * in the authorized household room.
 */
export function emitHouseholdEvent(householdId, eventName, data, options = {}) {
  return emitValidatedRoomEvent(getHouseholdRoom(householdId), householdId, eventName, data, options);
}

/**
 * Emits a post-commit, validated, deduplicated real-time event to a specific member room.
 */
export function emitMemberEvent(memberId, householdId, eventName, data, options = {}) {
  return emitValidatedRoomEvent(getMemberRoom(memberId), householdId, eventName, data, options);
}

/**
 * Emits a post-commit, validated, deduplicated real-time event to a specific authenticated user room.
 */
export function emitUserEvent(userId, householdId, eventName, data, options = {}) {
  return emitValidatedRoomEvent(getUserRoom(userId), householdId, eventName, data, options);
}

/**
 * Immediately evicts live sockets belonging to a deactivated, logged-out, or password-reset user
 * so they stop receiving household broadcasts the instant their access is revoked.
 */
export async function disconnectUserSockets(
  userId,
  householdId,
  reason = 'SESSION_REVOKED',
  { onlyJti = null } = {}
) {
  if (!ioInstance) return 0;
  const userRoom = getUserRoom(userId);
  const sockets = await ioInstance.in(userRoom).fetchSockets();
  let disconnectedCount = 0;
  for (const sock of sockets) {
    if (onlyJti && sock.data?.accessTokenJti !== onlyJti) {
      continue;
    }
    const targetHouseholdId = householdId || sock.data?.householdId || null;
    if (targetHouseholdId) {
      sock.emit(
        SOCKET_EVENTS.SESSION_REVOKED,
        buildSocketPayload({
          householdId: targetHouseholdId,
          type: SOCKET_EVENTS.SESSION_REVOKED,
          actorUserId: userId,
          data: { reason }
        })
      );
    }
    sock.disconnect(true);
    disconnectedCount += 1;
  }
  return disconnectedCount;
}

/**
 * Returns the number of currently connected authorized sockets in a household room.
 */
export async function getConnectedHouseholdClientsCount(householdId) {
  if (!ioInstance) return 0;
  const sockets = await ioInstance.in(getHouseholdRoom(householdId)).fetchSockets();
  return sockets.length;
}
