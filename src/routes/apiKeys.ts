import { Router, Request, Response } from 'express';
import { prisma } from '../database/client.js';
import { authenticate, authorize, scopeToOrganization } from '../middleware/auth.js';
import { validate, schemas, sanitizeBody, getSafeOrderBy, ALLOWED_SORT_FIELDS } from '../middleware/validation.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { auditLogService } from '../security/auditLog.js';
import { encryptionService } from '../security/encryption.js';
import { ApiResponse } from '../types/index.js';

const router = Router();

// Apply auth to all routes
router.use(authenticate());
router.use(scopeToOrganization());

/**
 * GET /api-keys
 * List API keys for the organization
 */
router.get(
  '/',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.pagination, 'query'),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, sortBy, sortOrder } = req.query as any;

    const where = {
      organizationId: req.user!.organizationId,
    };

    const [apiKeys, total] = await Promise.all([
      prisma.apiKey.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: getSafeOrderBy(sortBy, sortOrder, ALLOWED_SORT_FIELDS.apiKeys, 'createdAt'),
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          permissions: true,
          scopes: true,
          status: true,
          rateLimit: true,
          lastUsedAt: true,
          usageCount: true,
          expiresAt: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      }),
      prisma.apiKey.count({ where }),
    ]);

    const response: ApiResponse = {
      success: true,
      data: apiKeys.map(key => ({
        ...key,
        usageCount: Number(key.usageCount),
      })),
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
 * POST /api-keys
 * Create a new API key
 */
router.post(
  '/',
  authorize('OWNER', 'ADMIN'),
  sanitizeBody(),
  validate(schemas.createApiKey),
  asyncHandler(async (req: Request, res: Response) => {
    const {
      name,
      permissions = [],
      scopes = [],
      expiresInDays,
      allowedIps = [],
    } = req.body;

    // Generate API key
    const apiKey = encryptionService.generateApiKey('nxai');
    const keyHash = encryptionService.hashApiKey(apiKey);
    const keyPrefix = apiKey.substring(0, 12);

    // Calculate expiry
    const expiresAt = expiresInDays
      ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    // Create API key
    const createdKey = await prisma.apiKey.create({
      data: {
        name,
        keyHash,
        keyPrefix,
        organizationId: req.user!.organizationId,
        userId: req.user!.id,
        permissions,
        scopes,
        allowedIps,
        expiresAt,
      },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        permissions: true,
        scopes: true,
        status: true,
        rateLimit: true,
        allowedIps: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    await auditLogService.logDataModification(
      'create',
      req.user!.id,
      'api_key',
      createdKey.id,
      'success',
      { name, permissions }
    );

    const response: ApiResponse = {
      success: true,
      data: {
        ...createdKey,
        // IMPORTANT: This is the only time the full key is returned
        key: apiKey,
        message: 'Store this API key securely. It will not be shown again.',
      },
    };

    res.status(201).json(response);
  })
);

/**
 * GET /api-keys/:id
 * Get API key details
 */
router.get(
  '/:id',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const apiKey = await prisma.apiKey.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        permissions: true,
        scopes: true,
        status: true,
        rateLimit: true,
        rateLimitWindow: true,
        allowedIps: true,
        lastUsedAt: true,
        usageCount: true,
        expiresAt: true,
        createdAt: true,
        revokedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    if (!apiKey) {
      throw ApiError.notFound('API Key');
    }

    const response: ApiResponse = {
      success: true,
      data: {
        ...apiKey,
        usageCount: Number(apiKey.usageCount),
      },
    };

    res.json(response);
  })
);

/**
 * PATCH /api-keys/:id
 * Update API key
 */
router.patch(
  '/:id',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  sanitizeBody(),
  asyncHandler(async (req: Request, res: Response) => {
    const { name, permissions, scopes, rateLimit, allowedIps } = req.body;

    // Verify key belongs to org
    const existingKey = await prisma.apiKey.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
    });

    if (!existingKey) {
      throw ApiError.notFound('API Key');
    }

    const apiKey = await prisma.apiKey.update({
      where: { id: req.params.id },
      data: {
        name: name || undefined,
        permissions: permissions || undefined,
        scopes: scopes || undefined,
        rateLimit: rateLimit || undefined,
        allowedIps: allowedIps || undefined,
      },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        permissions: true,
        scopes: true,
        status: true,
        rateLimit: true,
        allowedIps: true,
      },
    });

    await auditLogService.logDataModification(
      'update',
      req.user!.id,
      'api_key',
      apiKey.id,
      'success',
      { changes: Object.keys(req.body) }
    );

    const response: ApiResponse = {
      success: true,
      data: apiKey,
    };

    res.json(response);
  })
);

/**
 * POST /api-keys/:id/revoke
 * Revoke an API key
 */
router.post(
  '/:id/revoke',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    // Verify key belongs to org
    const existingKey = await prisma.apiKey.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
    });

    if (!existingKey) {
      throw ApiError.notFound('API Key');
    }

    if (existingKey.status === 'REVOKED') {
      throw ApiError.conflict('API key is already revoked');
    }

    await prisma.apiKey.update({
      where: { id: req.params.id },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
      },
    });

    await auditLogService.logDataModification(
      'update',
      req.user!.id,
      'api_key',
      req.params.id,
      'success',
      { action: 'revoke' }
    );

    const response: ApiResponse = {
      success: true,
      data: { message: 'API key revoked successfully' },
    };

    res.json(response);
  })
);

/**
 * DELETE /api-keys/:id
 * Delete an API key
 */
router.delete(
  '/:id',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    // Verify key belongs to org
    const existingKey = await prisma.apiKey.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
    });

    if (!existingKey) {
      throw ApiError.notFound('API Key');
    }

    await prisma.apiKey.delete({
      where: { id: req.params.id },
    });

    await auditLogService.logDataModification(
      'delete',
      req.user!.id,
      'api_key',
      req.params.id,
      'success'
    );

    const response: ApiResponse = {
      success: true,
      data: { message: 'API key deleted successfully' },
    };

    res.json(response);
  })
);

export default router;
