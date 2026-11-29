import { Router } from 'express';
import { getDatabaseStatus } from '../config/database.js';
import { sendSuccess } from '../utils/apiResponse.js';

const router = Router();

/**
 * GET /health & GET /api/v1/health
 * Liveness probe: returns process uptime and MongoDB connection status without exposing secrets.
 */
router.get('/', (_req, res) => {
  const dbStatus = getDatabaseStatus();
  return sendSuccess(
    res,
    {
      status: 'ok',
      service: 'houseledger-api',
      environment: process.env.NODE_ENV || 'development',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: dbStatus
    },
    'Service healthy'
  );
});

/**
 * GET /health/ready & GET /api/v1/health/ready
 * Readiness probe for load balancers / container orchestrators: returns 200 only when MongoDB is connected.
 */
router.get('/ready', (_req, res) => {
  const dbStatus = getDatabaseStatus();
  if (!dbStatus.isConnected) {
    return res.status(503).json({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is not ready'
      },
      data: {
        status: 'degraded',
        service: 'houseledger-api',
        timestamp: new Date().toISOString(),
        database: dbStatus
      }
    });
  }
  return sendSuccess(
    res,
    {
      status: 'ready',
      service: 'houseledger-api',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: dbStatus
    },
    'Service ready'
  );
});

export default router;
