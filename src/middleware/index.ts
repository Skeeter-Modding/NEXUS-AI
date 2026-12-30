/**
 * Middleware Module
 */

export * from './auth.js';
export * from './rateLimiter.js';
export * from './validation.js';
export * from './errorHandler.js';

import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { auditLogService } from '../security/auditLog.js';

/**
 * Request ID middleware - adds unique ID to each request
 */
export function requestId() {
  return (req: Request, res: Response, next: NextFunction) => {
    req.requestId = req.headers['x-request-id'] as string || uuidv4();
    res.set('X-Request-ID', req.requestId);
    next();
  };
}

/**
 * Request logging middleware
 */
export function requestLogger() {
  return (req: Request, res: Response, next: NextFunction) => {
    const startTime = Date.now();

    // Log on response finish
    res.on('finish', () => {
      const duration = Date.now() - startTime;

      // Log API access for authenticated requests
      if (req.user || req.apiKey) {
        auditLogService.logApiAccess(
          req.path,
          req.method,
          req.user?.id,
          req.user?.organizationId || req.apiKey?.organizationId,
          res.statusCode < 400 ? 'success' : 'failure',
          res.statusCode,
          req.ip,
          req.get('user-agent')
        );
      }

      // Console log for development
      if (process.env.NODE_ENV === 'development') {
        console.log(
          `${req.method} ${req.path} ${res.statusCode} ${duration}ms`
        );
      }
    });

    next();
  };
}

/**
 * Response time header middleware
 */
export function responseTime() {
  return (_req: Request, res: Response, next: NextFunction) => {
    const startTime = process.hrtime();
    const originalWriteHead = res.writeHead.bind(res);

    // Headers must be set before they are sent; a 'finish' listener is too
    // late and throws ERR_HTTP_HEADERS_SENT.
    res.writeHead = ((...args: Parameters<Response['writeHead']>) => {
      if (!res.headersSent && !res.hasHeader('X-Response-Time')) {
        const diff = process.hrtime(startTime);
        const time = (diff[0] * 1e3 + diff[1] * 1e-6).toFixed(2);
        res.setHeader('X-Response-Time', `${time}ms`);
      }
      return originalWriteHead(...args);
    }) as Response['writeHead'];

    next();
  };
}

/**
 * Security headers middleware (additional to helmet)
 */
export function securityHeaders() {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('X-XSS-Protection', '1; mode=block');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  };
}

/**
 * CORS preflight handler
 */
export function corsHandler() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}
