import { Router, Request, Response } from 'express';
import { prisma } from '../database/client.js';
import { authenticateAny, authorize, scopeToOrganization } from '../middleware/auth.js';
import { validate, schemas, sanitizeBody, getSafeOrderBy, ALLOWED_SORT_FIELDS } from '../middleware/validation.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { auditLogService } from '../security/auditLog.js';
import { ApiResponse } from '../types/index.js';

const router = Router();

// Apply auth to all routes
router.use(authenticateAny());
router.use(scopeToOrganization());

/**
 * GET /projects
 * List projects for the organization
 */
router.get(
  '/',
  validate(schemas.pagination, 'query'),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, sortBy, sortOrder } = req.query as any;
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    const where = {
      organizationId: orgId,
      status: { not: 'DELETED' as const },
    };

    const [projects, total] = await Promise.all([
      prisma.project.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: getSafeOrderBy(sortBy, sortOrder, ALLOWED_SORT_FIELDS.projects, 'createdAt'),
        include: {
          createdBy: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
          _count: {
            select: {
              conversations: true,
              documents: true,
            },
          },
        },
      }),
      prisma.project.count({ where }),
    ]);

    const response: ApiResponse = {
      success: true,
      data: projects.map(p => ({
        id: p.id,
        name: p.name,
        description: p.description,
        defaultModel: p.defaultModel,
        defaultProvider: p.defaultProvider,
        status: p.status,
        createdBy: p.createdBy,
        counts: p._count,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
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
 * POST /projects
 * Create a new project
 */
router.post(
  '/',
  sanitizeBody(),
  validate(schemas.createProject),
  asyncHandler(async (req: Request, res: Response) => {
    const { name, description, defaultModel, defaultProvider, systemPrompt } = req.body;
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const userId = req.user?.id;

    if (!userId) {
      throw ApiError.forbidden('API keys cannot create projects');
    }

    const project = await prisma.project.create({
      data: {
        name,
        description,
        organizationId: orgId!,
        createdById: userId,
        defaultModel,
        defaultProvider,
        systemPrompt,
      },
      include: {
        createdBy: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    await auditLogService.logDataModification(
      'create',
      userId,
      'project',
      project.id,
      'success',
      { name }
    );

    const response: ApiResponse = {
      success: true,
      data: {
        id: project.id,
        name: project.name,
        description: project.description,
        defaultModel: project.defaultModel,
        defaultProvider: project.defaultProvider,
        systemPrompt: project.systemPrompt,
        status: project.status,
        createdBy: project.createdBy,
        createdAt: project.createdAt,
      },
    };

    res.status(201).json(response);
  })
);

/**
 * GET /projects/:id
 * Get project details
 */
router.get(
  '/:id',
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    const project = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        organizationId: orgId,
        status: { not: 'DELETED' },
      },
      include: {
        createdBy: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
          },
        },
        _count: {
          select: {
            conversations: true,
            documents: true,
          },
        },
      },
    });

    if (!project) {
      throw ApiError.notFound('Project');
    }

    const response: ApiResponse = {
      success: true,
      data: {
        id: project.id,
        name: project.name,
        description: project.description,
        defaultModel: project.defaultModel,
        defaultProvider: project.defaultProvider,
        systemPrompt: project.systemPrompt,
        settings: project.settings,
        status: project.status,
        createdBy: project.createdBy,
        counts: project._count,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      },
    };

    res.json(response);
  })
);

/**
 * PATCH /projects/:id
 * Update a project
 */
router.patch(
  '/:id',
  validate(schemas.uuid, 'params'),
  sanitizeBody(),
  asyncHandler(async (req: Request, res: Response) => {
    const { name, description, defaultModel, defaultProvider, systemPrompt, settings } = req.body;
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    // Verify project belongs to org
    const existingProject = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        organizationId: orgId,
        status: { not: 'DELETED' },
      },
    });

    if (!existingProject) {
      throw ApiError.notFound('Project');
    }

    const project = await prisma.project.update({
      where: { id: req.params.id },
      data: {
        name: name || undefined,
        description: description !== undefined ? description : undefined,
        defaultModel: defaultModel || undefined,
        defaultProvider: defaultProvider || undefined,
        systemPrompt: systemPrompt !== undefined ? systemPrompt : undefined,
        settings: settings || undefined,
        updatedAt: new Date(),
      },
    });

    if (req.user?.id) {
      await auditLogService.logDataModification(
        'update',
        req.user.id,
        'project',
        project.id,
        'success',
        { changes: Object.keys(req.body) }
      );
    }

    const response: ApiResponse = {
      success: true,
      data: {
        id: project.id,
        name: project.name,
        description: project.description,
        defaultModel: project.defaultModel,
        defaultProvider: project.defaultProvider,
        systemPrompt: project.systemPrompt,
        settings: project.settings,
        status: project.status,
        updatedAt: project.updatedAt,
      },
    };

    res.json(response);
  })
);

/**
 * DELETE /projects/:id
 * Archive a project (soft delete)
 */
router.delete(
  '/:id',
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    // Verify project belongs to org
    const existingProject = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        organizationId: orgId,
        status: { not: 'DELETED' },
      },
    });

    if (!existingProject) {
      throw ApiError.notFound('Project');
    }

    await prisma.project.update({
      where: { id: req.params.id },
      data: {
        status: 'DELETED',
        archivedAt: new Date(),
      },
    });

    if (req.user?.id) {
      await auditLogService.logDataModification(
        'delete',
        req.user.id,
        'project',
        req.params.id,
        'success'
      );
    }

    const response: ApiResponse = {
      success: true,
      data: { message: 'Project archived successfully' },
    };

    res.json(response);
  })
);

/**
 * GET /projects/:id/conversations
 * List conversations for a project
 */
router.get(
  '/:id/conversations',
  validate(schemas.uuid, 'params'),
  validate(schemas.pagination, 'query'),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, sortBy, sortOrder } = req.query as any;
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    // Verify project belongs to org
    const project = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        organizationId: orgId,
        status: { not: 'DELETED' },
      },
    });

    if (!project) {
      throw ApiError.notFound('Project');
    }

    const where = {
      projectId: req.params.id,
      status: { not: 'DELETED' as const },
    };

    const [conversations, total] = await Promise.all([
      prisma.conversation.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: getSafeOrderBy(sortBy, sortOrder, ALLOWED_SORT_FIELDS.conversations, 'updatedAt'),
        include: {
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
          _count: {
            select: { messages: true },
          },
        },
      }),
      prisma.conversation.count({ where }),
    ]);

    const response: ApiResponse = {
      success: true,
      data: conversations.map(c => ({
        id: c.id,
        title: c.title,
        model: c.model,
        provider: c.provider,
        user: c.user,
        messageCount: c._count.messages,
        status: c.status,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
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

export default router;
