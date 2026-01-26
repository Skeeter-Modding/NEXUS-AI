import { Request, Response, NextFunction } from 'express';
import { z, ZodSchema, ZodError } from 'zod';
import { sanitizationService } from '../security/sanitization.js';
import { ApiResponse, ErrorCode } from '../types/index.js';

/**
 * Request validation middleware using Zod schemas
 */
export function validate<T extends ZodSchema>(schema: T, source: 'body' | 'query' | 'params' = 'body') {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = req[source];

      // Parse and validate
      const validated = await schema.parseAsync(data);

      // Replace with validated (and potentially transformed) data
      req[source] = validated;

      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const response: ApiResponse = {
          success: false,
          error: {
            code: ErrorCode.VALIDATION_ERROR,
            message: 'Validation failed',
            details: {
              errors: error.errors.map(e => ({
                field: e.path.join('.'),
                message: e.message,
                code: e.code,
              })),
            },
          },
        };

        return res.status(400).json(response);
      }

      next(error);
    }
  };
}

/**
 * Sanitize request body middleware
 */
export function sanitizeBody() {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizationService.sanitizeJSON(req.body);
    }
    next();
  };
}

/**
 * Sanitize query parameters middleware
 */
export function sanitizeQuery() {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.query && typeof req.query === 'object') {
      const sanitized: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(req.query)) {
        if (typeof value === 'string') {
          sanitized[key] = sanitizationService.sanitizeString(value);
        } else {
          sanitized[key] = value;
        }
      }
      req.query = sanitized as typeof req.query;
    }
    next();
  };
}

/**
 * Injection detection middleware
 */
export function detectInjection() {
  return (req: Request, res: Response, next: NextFunction) => {
    const checkValues = (obj: unknown, path: string = ''): string[] => {
      const threats: string[] = [];

      if (typeof obj === 'string') {
        const result = sanitizationService.detectInjection(obj);
        if (!result.safe) {
          threats.push(`${path}: ${result.threats.join(', ')}`);
        }
      } else if (obj && typeof obj === 'object') {
        for (const [key, value] of Object.entries(obj)) {
          threats.push(...checkValues(value, path ? `${path}.${key}` : key));
        }
      }

      return threats;
    };

    const bodyThreats = checkValues(req.body, 'body');
    const queryThreats = checkValues(req.query, 'query');
    const paramThreats = checkValues(req.params, 'params');

    const allThreats = [...bodyThreats, ...queryThreats, ...paramThreats];

    if (allThreats.length > 0) {
      console.warn('Potential injection detected:', {
        ip: req.ip,
        path: req.path,
        threats: allThreats,
      });

      const response: ApiResponse = {
        success: false,
        error: {
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Request contains potentially malicious content',
        },
      };

      return res.status(400).json(response);
    }

    next();
  };
}

// ============================================
// Safe OrderBy Helper
// ============================================

/**
 * Creates a safe orderBy object for Prisma queries
 * Only allows specified fields to prevent SQL injection
 */
export function getSafeOrderBy<T extends string>(
  sortBy: string | undefined,
  sortOrder: 'asc' | 'desc' = 'desc',
  allowedFields: readonly T[],
  defaultField: T
): Record<string, 'asc' | 'desc'> {
  if (sortBy && allowedFields.includes(sortBy as T)) {
    return { [sortBy]: sortOrder };
  }
  return { [defaultField]: sortOrder };
}

// Allowed sort fields per entity
export const ALLOWED_SORT_FIELDS = {
  projects: ['createdAt', 'updatedAt', 'name'] as const,
  conversations: ['createdAt', 'updatedAt', 'title'] as const,
  apiKeys: ['createdAt', 'name', 'lastUsedAt'] as const,
  webhooks: ['createdAt', 'name'] as const,
  users: ['createdAt', 'email', 'firstName', 'lastName'] as const,
};

// ============================================
// Common Validation Schemas
// ============================================

export const schemas = {
  // Pagination
  pagination: z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    sortBy: z.string().max(50).optional(),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }),

  // UUID parameter
  uuid: z.object({
    id: z.string().uuid(),
  }),

  // Login
  login: z.object({
    email: z.string().email().max(255),
    password: z.string().min(1).max(128),
    rememberMe: z.boolean().optional(),
  }),

  // Register
  register: z.object({
    email: z.string().email().max(255),
    password: z.string().min(8).max(128),
    firstName: z.string().max(100).optional(),
    lastName: z.string().max(100).optional(),
    organizationName: z.string().min(2).max(255),
  }),

  // Chat completion
  chatCompletion: z.object({
    messages: z.array(z.object({
      role: z.enum(['system', 'user', 'assistant', 'function', 'tool']),
      content: z.string().max(100000),
      name: z.string().max(100).optional(),
    })).min(1).max(100),
    model: z.string().max(100).optional(),
    provider: z.enum(['openai', 'anthropic', 'cohere', 'huggingface', 'custom']).optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().positive().max(100000).optional(),
    stream: z.boolean().optional(),
  }),

  // Create project
  createProject: z.object({
    name: z.string().min(1).max(255),
    description: z.string().max(2000).optional(),
    defaultModel: z.string().max(100).optional(),
    defaultProvider: z.enum(['openai', 'anthropic', 'cohere', 'huggingface', 'custom']).optional(),
    systemPrompt: z.string().max(10000).optional(),
  }),

  // Create API key
  createApiKey: z.object({
    name: z.string().min(1).max(100),
    permissions: z.array(z.string()).optional(),
    scopes: z.array(z.string()).optional(),
    expiresInDays: z.number().int().positive().max(365).optional(),
    allowedIps: z.array(z.string().ip()).optional(),
  }),

  // Webhook
  createWebhook: z.object({
    name: z.string().min(1).max(100),
    url: z.string().url().max(2000),
    events: z.array(z.string()).min(1),
  }),

  // Update organization
  updateOrganization: z.object({
    name: z.string().min(1).max(255).optional(),
    logo: z.string().url().max(2000).optional(),
    settings: z.record(z.unknown()).optional(),
  }),
};
