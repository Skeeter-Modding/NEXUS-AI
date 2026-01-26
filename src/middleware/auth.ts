import { Request, Response, NextFunction } from 'express';
import { authService, TokenPayload } from '../security/auth.js';
import { auditLogService } from '../security/auditLog.js';
import { prisma } from '../database/client.js';
import { encryptionService } from '../security/encryption.js';
import { ApiResponse, AuthenticatedUser, ErrorCode } from '../types/index.js';

// Extend Express Request
declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      apiKey?: {
        id: string;
        organizationId: string;
        permissions: string[];
      };
      requestId: string;
    }
  }
}

/**
 * JWT Authentication middleware
 */
export function authenticate() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Check for Bearer token
      const authHeader = req.headers.authorization;
      const token = authService.extractBearerToken(authHeader);

      if (!token) {
        return sendUnauthorized(res, 'No authentication token provided');
      }

      // Verify token
      const payload = authService.verifyAccessToken(token);

      if (!payload) {
        await auditLogService.logSecurityEvent(
          'invalid_token',
          req.ip || 'unknown',
          undefined,
          { path: req.path }
        );
        return sendUnauthorized(res, 'Invalid or expired token');
      }

      // Get user from database
      const user = await prisma.user.findUnique({
        where: { id: payload.userId },
        include: { organization: true },
      });

      if (!user || user.status !== 'ACTIVE') {
        return sendUnauthorized(res, 'User not found or inactive');
      }

      // Check organization status
      if (user.organization.status !== 'ACTIVE') {
        return sendForbidden(res, 'Organization is suspended');
      }

      // Set authenticated user on request
      req.user = {
        id: user.id,
        email: user.email,
        firstName: user.firstName || undefined,
        lastName: user.lastName || undefined,
        role: user.role,
        organizationId: user.organizationId,
        permissions: payload.permissions,
      };

      next();
    } catch (error) {
      console.error('Authentication error:', error);
      return sendUnauthorized(res, 'Authentication failed');
    }
  };
}

/**
 * API Key Authentication middleware
 */
export function authenticateApiKey() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Check for API key in header
      const apiKey = req.headers['x-api-key'] as string;

      if (!apiKey) {
        return sendUnauthorized(res, 'No API key provided');
      }

      // Hash the key to find it
      const keyHash = encryptionService.hashApiKey(apiKey);

      // Find API key
      const apiKeyRecord = await prisma.apiKey.findUnique({
        where: { keyHash },
        include: { organization: true },
      });

      if (!apiKeyRecord) {
        await auditLogService.logSecurityEvent(
          'invalid_token',
          req.ip || 'unknown',
          undefined,
          { keyPrefix: apiKey.substring(0, 8) }
        );
        return sendUnauthorized(res, 'Invalid API key');
      }

      // Check API key status
      if (apiKeyRecord.status !== 'ACTIVE') {
        return sendUnauthorized(res, 'API key is revoked or expired');
      }

      // Check expiry
      if (apiKeyRecord.expiresAt && apiKeyRecord.expiresAt < new Date()) {
        return sendUnauthorized(res, 'API key has expired');
      }

      // Check IP restrictions
      if (apiKeyRecord.allowedIps.length > 0) {
        const clientIp = req.ip || '';
        if (!apiKeyRecord.allowedIps.includes(clientIp)) {
          await auditLogService.logSecurityEvent(
            'blocked_request',
            clientIp,
            undefined,
            { reason: 'IP not in allowlist', keyId: apiKeyRecord.id }
          );
          return sendForbidden(res, 'IP address not allowed');
        }
      }

      // Check organization status
      if (apiKeyRecord.organization.status !== 'ACTIVE') {
        return sendForbidden(res, 'Organization is suspended');
      }

      // Update last used
      await prisma.apiKey.update({
        where: { id: apiKeyRecord.id },
        data: {
          lastUsedAt: new Date(),
          usageCount: { increment: 1 },
        },
      });

      // Set API key info on request
      req.apiKey = {
        id: apiKeyRecord.id,
        organizationId: apiKeyRecord.organizationId,
        permissions: apiKeyRecord.permissions,
      };

      next();
    } catch (error) {
      console.error('API key authentication error:', error);
      return sendUnauthorized(res, 'Authentication failed');
    }
  };
}

/**
 * Combined auth - accepts either JWT or API key
 */
export function authenticateAny() {
  return async (req: Request, res: Response, next: NextFunction) => {
    const hasJwt = !!req.headers.authorization;
    const hasApiKey = !!req.headers['x-api-key'];

    if (hasJwt) {
      return authenticate()(req, res, next);
    }

    if (hasApiKey) {
      return authenticateApiKey()(req, res, next);
    }

    return sendUnauthorized(res, 'No authentication credentials provided');
  };
}

/**
 * Role-based authorization middleware
 */
export function authorize(...allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return sendUnauthorized(res, 'Not authenticated');
    }

    if (!allowedRoles.includes(req.user.role)) {
      auditLogService.logAuthorization(
        req.method.toLowerCase(),
        req.user.id,
        'route',
        req.path,
        false
      );
      return sendForbidden(res, 'Insufficient permissions');
    }

    next();
  };
}

/**
 * Permission-based authorization middleware
 */
export function requirePermission(...permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const userPermissions = req.user?.permissions || req.apiKey?.permissions || [];

    const hasPermission = permissions.every(p => userPermissions.includes(p));

    if (!hasPermission) {
      return sendForbidden(res, 'Missing required permissions');
    }

    next();
  };
}

/**
 * Organization scope middleware - ensures user can only access their org's resources
 */
export function scopeToOrganization() {
  return (req: Request, res: Response, next: NextFunction) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    if (!orgId) {
      return sendUnauthorized(res, 'Organization context required');
    }

    // Add org filter to request for use in handlers
    req.query.organizationId = orgId;

    next();
  };
}

// Helper functions
function sendUnauthorized(res: Response, message: string): void {
  const response: ApiResponse = {
    success: false,
    error: {
      code: ErrorCode.UNAUTHORIZED,
      message,
    },
  };
  res.status(401).json(response);
}

function sendForbidden(res: Response, message: string): void {
  const response: ApiResponse = {
    success: false,
    error: {
      code: ErrorCode.FORBIDDEN,
      message,
    },
  };
  res.status(403).json(response);
}
