import { Request, Response, NextFunction } from 'express';
import { config } from '../config/index.js';
import { ApiResponse, ErrorCode } from '../types/index.js';
import { Prisma } from '@prisma/client';

/**
 * Custom API Error class
 */
export class ApiError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message: string, details?: Record<string, unknown>): ApiError {
    return new ApiError(400, ErrorCode.INVALID_INPUT, message, details);
  }

  static unauthorized(message: string = 'Unauthorized'): ApiError {
    return new ApiError(401, ErrorCode.UNAUTHORIZED, message);
  }

  static forbidden(message: string = 'Forbidden'): ApiError {
    return new ApiError(403, ErrorCode.FORBIDDEN, message);
  }

  static notFound(resource: string = 'Resource'): ApiError {
    return new ApiError(404, ErrorCode.NOT_FOUND, `${resource} not found`);
  }

  static conflict(message: string): ApiError {
    return new ApiError(409, ErrorCode.CONFLICT, message);
  }

  static tooManyRequests(retryAfter?: number): ApiError {
    return new ApiError(429, ErrorCode.RATE_LIMITED, 'Too many requests', { retryAfter });
  }

  static internal(message: string = 'Internal server error'): ApiError {
    return new ApiError(500, ErrorCode.INTERNAL_ERROR, message);
  }

  static aiError(message: string, details?: Record<string, unknown>): ApiError {
    return new ApiError(502, ErrorCode.AI_ERROR, message, details);
  }
}

/**
 * Global error handler middleware
 */
export function errorHandler() {
  return (err: Error, req: Request, res: Response, _next: NextFunction) => {
    console.error('Error:', {
      name: err.name,
      message: err.message,
      path: req.path,
      method: req.method,
      stack: config.app.isDevelopment ? err.stack : undefined,
    });

    // Handle known error types
    if (err instanceof ApiError) {
      return sendError(res, err.statusCode, err.code, err.message, err.details);
    }

    // Prisma errors
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      return handlePrismaError(err, res);
    }

    if (err instanceof Prisma.PrismaClientValidationError) {
      return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid data provided');
    }

    // JSON parse errors
    if (err instanceof SyntaxError && 'body' in err) {
      return sendError(res, 400, ErrorCode.INVALID_INPUT, 'Invalid JSON in request body');
    }

    // JWT errors
    if (err.name === 'JsonWebTokenError') {
      return sendError(res, 401, ErrorCode.TOKEN_INVALID, 'Invalid token');
    }

    if (err.name === 'TokenExpiredError') {
      return sendError(res, 401, ErrorCode.TOKEN_EXPIRED, 'Token expired');
    }

    // AI provider errors
    if (err.message.includes('rate_limit') || err.message.includes('429')) {
      return sendError(res, 429, ErrorCode.AI_RATE_LIMITED, 'AI provider rate limited');
    }

    if (err.message.includes('context_length') || err.message.includes('token')) {
      return sendError(res, 400, ErrorCode.AI_ERROR, 'Request exceeds model context length');
    }

    // Default internal error
    const message = config.app.isDevelopment ? err.message : 'An unexpected error occurred';
    return sendError(res, 500, ErrorCode.INTERNAL_ERROR, message);
  };
}

/**
 * Handle Prisma-specific errors
 */
function handlePrismaError(error: Prisma.PrismaClientKnownRequestError, res: Response): void {
  switch (error.code) {
    case 'P2002':
      // Unique constraint violation
      const fields = (error.meta?.target as string[]) || ['field'];
      sendError(
        res,
        409,
        ErrorCode.ALREADY_EXISTS,
        `A record with this ${fields.join(', ')} already exists`
      );
      break;

    case 'P2003':
      // Foreign key constraint violation
      sendError(res, 400, ErrorCode.INVALID_INPUT, 'Related record not found');
      break;

    case 'P2025':
      // Record not found
      sendError(res, 404, ErrorCode.NOT_FOUND, 'Record not found');
      break;

    default:
      sendError(res, 500, ErrorCode.DATABASE_ERROR, 'Database operation failed');
  }
}

/**
 * Send error response
 */
function sendError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: Record<string, unknown>
): void {
  const response: ApiResponse = {
    success: false,
    error: {
      code,
      message,
      details,
    },
  };

  res.status(statusCode).json(response);
}

/**
 * Not found handler - catch all for undefined routes
 */
export function notFoundHandler() {
  return (req: Request, res: Response) => {
    const response: ApiResponse = {
      success: false,
      error: {
        code: ErrorCode.NOT_FOUND,
        message: `Route ${req.method} ${req.path} not found`,
      },
    };

    res.status(404).json(response);
  };
}

/**
 * Async handler wrapper - catches async errors
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
