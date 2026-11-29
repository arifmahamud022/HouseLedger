import pino from 'pino';

/**
 * Creates a structured application logger with strict PII / credential redaction.
 *
 * @param {string} [level='info']
 */
export function createLogger(level = process.env.LOG_LEVEL || 'info') {
  return pino({
    level: process.env.NODE_ENV === 'test' ? 'silent' : level,
    base: { service: 'houseledger-api' },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.currentPassword',
        '*.newPassword',
        '*.confirmPassword',
        '*.temporaryPassword',
        '*.initialPassword',
        '*.passwordHash',
        '*.passwordChangeToken',
        '*.refreshToken',
        '*.refreshTokens',
        '*.accessToken',
        '*.token',
        'req.body.password',
        'req.body.currentPassword',
        'req.body.newPassword',
        'req.body.confirmPassword',
        'req.body.temporaryPassword',
        'req.body.initialPassword',
        'req.body.refreshToken',
        '*.*.password',
        '*.*.currentPassword',
        '*.*.newPassword',
        '*.*.confirmPassword',
        '*.*.temporaryPassword',
        '*.*.initialPassword',
        '*.*.passwordHash',
        '*.*.passwordChangeToken',
        '*.*.refreshToken',
        '*.*.accessToken'
      ],
      censor: '[REDACTED]'
    },
    timestamp: pino.stdTimeFunctions.isoTime
  });
}

export const logger = createLogger();
