import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';

import { config } from './config/index.js';
import routes from './routes/index.js';
import {
  requestId,
  requestLogger,
  responseTime,
  securityHeaders,
} from './middleware/index.js';
import { rateLimit } from './middleware/rateLimiter.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { ApiResponse } from './types/index.js';

/**
 * Create and configure Express application
 */
export function createApp(): Express {
  const app = express();

  // Trust proxy (for proper IP detection behind load balancers)
  app.set('trust proxy', 1);

  // Security middleware
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'],
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(securityHeaders());

  // CORS
  app.use(cors({
    origin: config.security.corsOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Request-ID'],
    exposedHeaders: ['X-Request-ID', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
    credentials: true,
    maxAge: 86400, // 24 hours
  }));

  // Compression
  app.use(compression());

  // Request parsing
  // Special handling for Stripe webhooks - needs raw body for signature verification
  app.use(`/api/${config.app.apiVersion}/billing/webhook`, express.raw({ type: 'application/json' }));
  // JSON parsing for all other routes
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Request tracking
  app.use(requestId());
  app.use(responseTime());
  app.use(requestLogger());

  // No global input sanitization/injection filtering: it rejected ordinary
  // passwords/prompts/markdown and mutated request bodies (including the
  // Stripe raw body). Prisma parameterizes queries; output encoding belongs
  // at render boundaries. Per-route Zod validation still applies.

  // Global rate limiting
  app.use(rateLimit());

  // Health check (before auth)
  app.get('/health', (_req, res) => {
    const response: ApiResponse = {
      success: true,
      data: {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        version: '1.0.0',
        environment: config.app.env,
      },
    };
    res.json(response);
  });

  // Readiness check
  app.get('/ready', async (_req, res) => {
    // In production, check database and redis connectivity
    const response: ApiResponse = {
      success: true,
      data: {
        status: 'ready',
        timestamp: new Date().toISOString(),
      },
    };
    res.json(response);
  });

  // API info
  app.get('/', (_req, res) => {
    const response: ApiResponse = {
      success: true,
      data: {
        name: config.app.name,
        version: '1.0.0',
        documentation: `${config.app.url}/docs`,
        endpoints: {
          auth: '/api/v1/auth',
          ai: '/api/v1/ai',
          organizations: '/api/v1/organizations',
          projects: '/api/v1/projects',
          apiKeys: '/api/v1/api-keys',
          webhooks: '/api/v1/webhooks',
        },
      },
    };
    res.json(response);
  });

  // API routes
  app.use(`/api/${config.app.apiVersion}`, routes);

  // 404 handler
  app.use(notFoundHandler());

  // Error handler (must be last)
  app.use(errorHandler());

  return app;
}
