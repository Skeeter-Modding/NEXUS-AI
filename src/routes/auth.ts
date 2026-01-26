import { Router, Request, Response } from 'express';
import { prisma } from '../database/client.js';
import { authService } from '../security/auth.js';
import { auditLogService } from '../security/auditLog.js';
import { validate, schemas, sanitizeBody } from '../middleware/validation.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { strictRateLimit } from '../middleware/rateLimiter.js';
import { authenticate } from '../middleware/auth.js';
import { ApiResponse } from '../types/index.js';
import { nanoid } from 'nanoid';

const router = Router();

/**
 * POST /auth/register
 * Register a new user and organization
 */
router.post(
  '/register',
  strictRateLimit(),
  sanitizeBody(),
  validate(schemas.register),
  asyncHandler(async (req: Request, res: Response) => {
    const { email, password, firstName, lastName, organizationName } = req.body;

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (existingUser) {
      throw ApiError.conflict('An account with this email already exists');
    }

    // Validate password strength
    const passwordValidation = authService.validatePasswordStrength(password);
    if (!passwordValidation.valid) {
      throw ApiError.badRequest('Password does not meet requirements', {
        errors: passwordValidation.errors,
      });
    }

    // Hash password
    const passwordHash = await authService.hashPassword(password);

    // Generate org slug
    const slug = organizationName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') + '-' + nanoid(6);

    // Create organization and user in transaction
    const result = await prisma.$transaction(async (tx) => {
      // Create organization
      const organization = await tx.organization.create({
        data: {
          name: organizationName,
          slug,
          trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 day trial
        },
      });

      // Create user as owner
      const user = await tx.user.create({
        data: {
          email: email.toLowerCase(),
          passwordHash,
          firstName,
          lastName,
          organizationId: organization.id,
          role: 'OWNER',
        },
      });

      return { user, organization };
    });

    // Generate tokens
    const tokens = authService.generateTokens({
      userId: result.user.id,
      email: result.user.email,
      organizationId: result.organization.id,
      role: result.user.role,
      permissions: ['*'], // Owner has all permissions
    });

    // Create session
    await prisma.session.create({
      data: {
        userId: result.user.id,
        refreshToken: tokens.refreshToken,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      },
    });

    // Log registration
    await auditLogService.logAuth('register', result.user.id, 'success');

    const response: ApiResponse = {
      success: true,
      data: {
        user: {
          id: result.user.id,
          email: result.user.email,
          firstName: result.user.firstName,
          lastName: result.user.lastName,
          role: result.user.role,
        },
        organization: {
          id: result.organization.id,
          name: result.organization.name,
          slug: result.organization.slug,
        },
        tokens: {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresIn: tokens.expiresIn,
        },
      },
    };

    res.status(201).json(response);
  })
);

/**
 * POST /auth/login
 * Authenticate user
 */
router.post(
  '/login',
  strictRateLimit(),
  sanitizeBody(),
  validate(schemas.login),
  asyncHandler(async (req: Request, res: Response) => {
    const { email, password } = req.body;

    // Find user
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: { organization: true },
    });

    if (!user || !user.passwordHash) {
      await auditLogService.logAuth('login', undefined, 'failure', { email });
      throw ApiError.unauthorized('Invalid email or password');
    }

    // Check if account is locked
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw ApiError.unauthorized('Account is temporarily locked. Please try again later.');
    }

    // Verify password
    const validPassword = await authService.verifyPassword(password, user.passwordHash);

    if (!validPassword) {
      // Increment failed attempts
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: { increment: 1 },
          // Lock after 5 failed attempts
          lockedUntil: user.failedLoginAttempts >= 4
            ? new Date(Date.now() + 15 * 60 * 1000) // 15 minutes
            : null,
        },
      });

      await auditLogService.logAuth('login', user.id, 'failure', { reason: 'invalid_password' });
      throw ApiError.unauthorized('Invalid email or password');
    }

    // Check user and org status
    if (user.status !== 'ACTIVE') {
      throw ApiError.unauthorized('Account is not active');
    }

    if (user.organization.status !== 'ACTIVE') {
      throw ApiError.forbidden('Organization is suspended');
    }

    // Reset failed attempts and update last login
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: req.ip,
      },
    });

    // Generate tokens
    const tokens = authService.generateTokens({
      userId: user.id,
      email: user.email,
      organizationId: user.organizationId,
      role: user.role,
      permissions: getPermissionsForRole(user.role),
    });

    // Create session
    await prisma.session.create({
      data: {
        userId: user.id,
        refreshToken: tokens.refreshToken,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    await auditLogService.logAuth('login', user.id, 'success');

    const response: ApiResponse = {
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
          organization: {
            id: user.organization.id,
            name: user.organization.name,
            slug: user.organization.slug,
          },
        },
        tokens: {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresIn: tokens.expiresIn,
        },
      },
    };

    res.json(response);
  })
);

/**
 * POST /auth/refresh
 * Refresh access token
 */
router.post(
  '/refresh',
  asyncHandler(async (req: Request, res: Response) => {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      throw ApiError.badRequest('Refresh token is required');
    }

    // Find session
    const session = await prisma.session.findUnique({
      where: { refreshToken },
      include: {
        user: {
          include: { organization: true },
        },
      },
    });

    if (!session) {
      throw ApiError.unauthorized('Invalid refresh token');
    }

    if (session.expiresAt < new Date()) {
      // Delete expired session
      await prisma.session.delete({ where: { id: session.id } });
      throw ApiError.unauthorized('Refresh token expired');
    }

    // Generate new tokens
    const tokens = authService.refreshTokens(refreshToken);

    if (!tokens) {
      throw ApiError.unauthorized('Invalid refresh token');
    }

    // Update session
    await prisma.session.update({
      where: { id: session.id },
      data: {
        refreshToken: tokens.refreshToken,
        lastUsedAt: new Date(),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    await auditLogService.logAuth('token_refresh', session.userId, 'success');

    const response: ApiResponse = {
      success: true,
      data: {
        tokens: {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresIn: tokens.expiresIn,
        },
      },
    };

    res.json(response);
  })
);

/**
 * POST /auth/logout
 * Logout user and invalidate session
 */
router.post(
  '/logout',
  authenticate(),
  asyncHandler(async (req: Request, res: Response) => {
    // Get refresh token from body
    const refreshToken = req.body.refreshToken;

    if (refreshToken) {
      // Delete specific session if token provided
      await prisma.session.deleteMany({
        where: {
          userId: req.user!.id,
          refreshToken,
        },
      });
    } else {
      // No token provided - invalidate ALL sessions for security
      await prisma.session.deleteMany({
        where: {
          userId: req.user!.id,
        },
      });
    }

    await auditLogService.logAuth('logout', req.user!.id, 'success');

    const response: ApiResponse = {
      success: true,
      data: { message: 'Logged out successfully' },
    };

    res.json(response);
  })
);

/**
 * GET /auth/me
 * Get current user
 */
router.get(
  '/me',
  authenticate(),
  asyncHandler(async (req: Request, res: Response) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { organization: true },
    });

    if (!user) {
      throw ApiError.notFound('User');
    }

    const response: ApiResponse = {
      success: true,
      data: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        avatar: user.avatar,
        emailVerified: user.emailVerified,
        twoFactorEnabled: user.twoFactorEnabled,
        organization: {
          id: user.organization.id,
          name: user.organization.name,
          slug: user.organization.slug,
          planTier: user.organization.planTier,
        },
        createdAt: user.createdAt,
      },
    };

    res.json(response);
  })
);

// Helper function to get permissions for a role
function getPermissionsForRole(role: string): string[] {
  const permissions: Record<string, string[]> = {
    OWNER: ['*'],
    ADMIN: [
      'users:read', 'users:write',
      'projects:read', 'projects:write',
      'api_keys:read', 'api_keys:write',
      'webhooks:read', 'webhooks:write',
      'billing:read',
    ],
    MEMBER: [
      'projects:read', 'projects:write',
      'conversations:read', 'conversations:write',
    ],
    VIEWER: [
      'projects:read',
      'conversations:read',
    ],
  };

  return permissions[role] || [];
}

export default router;
