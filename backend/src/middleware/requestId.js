import crypto from 'node:crypto';

const SAFE_REQUEST_ID_REGEX = /^[a-zA-Z0-9._-]{8,64}$/;

/**
 * Attaches a unique correlation ID to every incoming request and response header
 * (`X-Request-Id`) for end-to-end audit and log tracing.
 */
export function requestIdMiddleware(req, res, next) {
  const incomingId = req.header('x-request-id');
  const requestId = incomingId && SAFE_REQUEST_ID_REGEX.test(incomingId)
    ? incomingId
    : crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
