/**
 * Sends a standardized 200 OK JSON envelope.
 */
export function sendSuccess(res, data = null, message = 'Success', meta = undefined, statusCode = 200) {
  const payload = {
    success: true,
    message,
    data
  };
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

/**
 * Sends a standardized 201 Created JSON envelope.
 */
export function sendCreated(res, data = null, message = 'Resource created successfully') {
  return sendSuccess(res, data, message, undefined, 201);
}

/**
 * Sends a standardized paginated response envelope.
 */
export function sendPaginated(res, items, { page, limit, total }, message = 'Success') {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return sendSuccess(res, items, message, {
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1
    }
  });
}

/**
 * Wraps async Express route handlers so rejected promises forward cleanly to errorHandler.
 *
 * @param {(req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => Promise<unknown>} fn
 */
export function asyncHandler(fn) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
