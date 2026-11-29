import { ValidationError } from '../utils/AppError.js';

/**
 * Validates request `body`, `query`, and/or `params` against Zod schemas.
 * Replaces validated segments with parsed output so stripped/unknown fields
 * cannot cause mass-assignment vulnerabilities.
 *
 * @param {{ body?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny }} schemas
 */
export function validateRequest(schemas) {
  return (req, _res, next) => {
    const errors = [];

    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;

      const parsed = schema.safeParse(req[part]);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const fieldPath = issue.path.length > 0 ? `${part}.${issue.path.join('.')}` : part;
          errors.push({
            field: fieldPath,
            message: issue.message
          });
        }
      } else {
        req[part] = parsed.data;
      }
    }

    if (errors.length > 0) {
      return next(new ValidationError('Request validation failed', errors));
    }

    return next();
  };
}
