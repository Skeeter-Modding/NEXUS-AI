import { Router, Request, Response } from 'express';
import { prisma } from '../database/client.js';
import { authenticate, authorize, scopeToOrganization } from '../middleware/auth.js';
import { validate, schemas, sanitizeBody, getSafeOrderBy, ALLOWED_SORT_FIELDS } from '../middleware/validation.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { auditLogService } from '../security/auditLog.js';
import { authService } from '../security/auth.js';
import { ApiResponse } from '../types/index.js';
import { z } from 'zod';

const router = Router();

// Apply auth to all routes
router.use(authenticate());
router.use(scopeToOrganization());

/**
 * GET /organizations/current
 * Get current organization details
 */
router.get(
  '/current',
  asyncHandler(async (req: Request, res: Response) => {
    const organization = await prisma.organization.findUnique({
      where: { id: req.user!.organizationId },
      include: {
        _count: {
          select: {
            users: true,
            projects: true,
            apiKeys: true,
          },
        },
      },
    });

    if (!organization) {
      throw ApiError.notFound('Organization');
    }

    const response: ApiResponse = {
      success: true,
      data: {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        logo: organization.logo,
        domain: organization.domain,
        planTier: organization.planTier,
        subscriptionStatus: organization.subscriptionStatus,
        trialEndsAt: organization.trialEndsAt,
        limits: {
          maxUsers: organization.maxUsers,
          maxApiCalls: organization.maxApiCalls,
          maxStorage: organization.maxStorage.toString(),
        },
        counts: {
          users: organization._count.users,
          projects: organization._count.projects,
          apiKeys: organization._count.apiKeys,
        },
        settings: organization.settings,
        features: organization.features,
        createdAt: organization.createdAt,
      },
    };

    res.json(response);
  })
);

/**
 * PATCH /organizations/current
 * Update current organization
 */
router.patch(
  '/current',
  authorize('OWNER', 'ADMIN'),
  sanitizeBody(),
  validate(schemas.updateOrganization),
  asyncHandler(async (req: Request, res: Response) => {
    const { name, logo, settings } = req.body;

    const organization = await prisma.organization.update({
      where: { id: req.user!.organizationId },
      data: {
        name,
        logo,
        settings: settings ? settings : undefined,
        updatedAt: new Date(),
      },
    });

    await auditLogService.logAdminAction(
      'update_organization',
      req.user!.id,
      organization.id,
      { fields: Object.keys(req.body) }
    );

    const response: ApiResponse = {
      success: true,
      data: {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        logo: organization.logo,
        settings: organization.settings,
        updatedAt: organization.updatedAt,
      },
    };

    res.json(response);
  })
);

/**
 * GET /organizations/current/users
 * List organization users
 */
router.get(
  '/current/users',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.pagination, 'query'),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, sortBy, sortOrder } = req.query as any;

    const where = {
      organizationId: req.user!.organizationId,
      deletedAt: null,
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: getSafeOrderBy(sortBy, sortOrder, ALLOWED_SORT_FIELDS.users, 'createdAt'),
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          avatar: true,
          role: true,
          status: true,
          emailVerified: true,
          twoFactorEnabled: true,
          lastLoginAt: true,
          createdAt: true,
        },
      }),
      prisma.user.count({ where }),
    ]);

    const response: ApiResponse = {
      success: true,
      data: users,
      meta: {
        requestId: req.requestId,
        timestamp: new Date().toISOString(),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
          hasNext: page * limit < total,
          hasPrev: page > 1,
        },
      },
    };

    res.json(response);
  })
);

/**
 * POST /organizations/current/users/invite
 * Invite a user to the organization
 */
router.post(
  '/current/users/invite',
  authorize('OWNER', 'ADMIN'),
  sanitizeBody(),
  asyncHandler(async (req: Request, res: Response) => {
    const { email, role = 'MEMBER', firstName, lastName } = req.body;

    if (!email) {
      throw ApiError.badRequest('Email is required');
    }

    // Check if user already exists in org
    const existingUser = await prisma.user.findFirst({
      where: {
        email: email.toLowerCase(),
        organizationId: req.user!.organizationId,
      },
    });

    if (existingUser) {
      throw ApiError.conflict('User already exists in organization');
    }

    // Check org user limit
    const org = await prisma.organization.findUnique({
      where: { id: req.user!.organizationId },
      include: { _count: { select: { users: true } } },
    });

    if (org && org._count.users >= org.maxUsers) {
      throw ApiError.forbidden('Organization user limit reached');
    }

    // Generate temporary password
    const tempPassword = authService.generateTokens({
      userId: 'temp',
      email,
      organizationId: req.user!.organizationId,
      role,
      permissions: [],
    }).accessToken.slice(-12);

    const passwordHash = await authService.hashPassword(tempPassword);

    // Create user
    const user = await prisma.user.create({
      data: {
        email: email.toLowerCase(),
        passwordHash,
        firstName,
        lastName,
        organizationId: req.user!.organizationId,
        role: role as any,
        status: 'PENDING',
      },
    });

    await auditLogService.logAdminAction(
      'invite_user',
      req.user!.id,
      req.user!.organizationId,
      { invitedUserId: user.id, email, role }
    );

    // In production, send invitation email here
    // await emailService.sendInvitation(email, tempPassword, org.name);

    const response: ApiResponse = {
      success: true,
      data: {
        id: user.id,
        email: user.email,
        role: user.role,
        status: user.status,
        message: 'User invited successfully',
      },
    };

    res.status(201).json(response);
  })
);

/**
 * PATCH /organizations/current/users/:userId
 * Update a user in the organization
 */
router.patch(
  '/current/users/:userId',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  sanitizeBody(),
  asyncHandler(async (req: Request, res: Response) => {
    const { userId } = req.params;
    const { role, status } = req.body;

    // Verify user belongs to org
    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        organizationId: req.user!.organizationId,
      },
    });

    if (!user) {
      throw ApiError.notFound('User');
    }

    // Prevent self-demotion from owner
    if (user.id === req.user!.id && user.role === 'OWNER' && role !== 'OWNER') {
      throw ApiError.forbidden('Cannot demote yourself from owner');
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        role: role || undefined,
        status: status || undefined,
      },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
      },
    });

    await auditLogService.logAdminAction(
      'update_user',
      req.user!.id,
      req.user!.organizationId,
      { targetUserId: userId, changes: { role, status } }
    );

    const response: ApiResponse = {
      success: true,
      data: updatedUser,
    };

    res.json(response);
  })
);

/**
 * DELETE /organizations/current/users/:userId
 * Remove a user from the organization
 */
router.delete(
  '/current/users/:userId',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const { userId } = req.params;

    // Prevent self-deletion
    if (userId === req.user!.id) {
      throw ApiError.forbidden('Cannot remove yourself');
    }

    // Verify user belongs to org
    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        organizationId: req.user!.organizationId,
      },
    });

    if (!user) {
      throw ApiError.notFound('User');
    }

    // Prevent removing owners (they must transfer ownership first)
    if (user.role === 'OWNER') {
      throw ApiError.forbidden('Cannot remove an owner. Transfer ownership first.');
    }

    // Soft delete user
    await prisma.user.update({
      where: { id: userId },
      data: {
        status: 'DELETED',
        deletedAt: new Date(),
      },
    });

    // Delete sessions
    await prisma.session.deleteMany({
      where: { userId },
    });

    await auditLogService.logAdminAction(
      'remove_user',
      req.user!.id,
      req.user!.organizationId,
      { removedUserId: userId, email: user.email }
    );

    const response: ApiResponse = {
      success: true,
      data: { message: 'User removed successfully' },
    };

    res.json(response);
  })
);

/**
 * GET /organizations/current/usage
 * Get organization usage statistics
 */
router.get(
  '/current/usage',
  asyncHandler(async (req: Request, res: Response) => {
    const { period = 'month' } = req.query;

    let periodStart: Date;
    const now = new Date();

    switch (period) {
      case 'day':
        periodStart = new Date(now.setHours(0, 0, 0, 0));
        break;
      case 'week':
        periodStart = new Date(now.setDate(now.getDate() - 7));
        break;
      case 'month':
      default:
        periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    }

    const usage = await prisma.usageRecord.aggregate({
      where: {
        organizationId: req.user!.organizationId,
        createdAt: { gte: periodStart },
      },
      _sum: {
        quantity: true,
        promptTokens: true,
        completionTokens: true,
        costCents: true,
      },
      _count: true,
    });

    const response: ApiResponse = {
      success: true,
      data: {
        period: {
          start: periodStart.toISOString(),
          end: new Date().toISOString(),
        },
        totalApiCalls: usage._count,
        totalTokens: Number(usage._sum.quantity || 0),
        promptTokens: usage._sum.promptTokens || 0,
        completionTokens: usage._sum.completionTokens || 0,
        totalCost: (usage._sum.costCents || 0) / 100,
      },
    };

    res.json(response);
  })
);

export default router;
