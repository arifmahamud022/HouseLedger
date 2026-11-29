/**
 * Structured HTTP request/response lifecycle logger.
 * Logs method, path, status code, duration, and correlation ID without ever
 * logging Authorization headers, cookies, or request bodies containing secrets.
 *
 * @param {import('pino').Logger} log
 */
export function createRequestLogger(log) {
  return function requestLogger(req, res, next) {
    const startNs = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const meta = {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
        ip: req.ip
      };

      if (res.statusCode >= 500) {
        log.error(meta, 'HTTP request failed');
      } else if (res.statusCode >= 400) {
        log.warn(meta, 'HTTP request client error');
      } else {
        log.info(meta, 'HTTP request completed');
      }
    });

    next();
  };
}
