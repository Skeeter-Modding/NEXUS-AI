import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticateAny, authorize, scopeToOrganization } from '../middleware/auth.js';
import { validate, schemas, sanitizeBody, getSafeOrderBy } from '../middleware/validation.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { wikiService } from '../services/wiki/wikiService.js';
import { ApiResponse } from '../types/index.js';

const router = Router();

// Apply auth to all routes
router.use(authenticateAny());
router.use(scopeToOrganization());

// ============================================
// VALIDATION SCHEMAS
// ============================================

const createPageSchema = z.object({
  title: z.string().min(1).max(255),
  content: z.string().min(1).max(500000),
  slug: z.string().max(100).optional(),
  excerpt: z.string().max(500).optional(),
  parentId: z.string().cuid().optional(),
  categoryId: z.string().cuid().optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
  icon: z.string().max(50).optional(),
  coverImage: z.string().url().max(2000).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  visibility: z.enum(['PUBLIC', 'INTERNAL', 'PRIVATE']).optional()
});

const updatePageSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  content: z.string().min(1).max(500000).optional(),
  slug: z.string().max(100).optional(),
  excerpt: z.string().max(500).optional(),
  parentId: z.string().cuid().nullable().optional(),
  categoryId: z.string().cuid().nullable().optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
  icon: z.string().max(50).nullable().optional(),
  coverImage: z.string().url().max(2000).nullable().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  visibility: z.enum(['PUBLIC', 'INTERNAL', 'PRIVATE']).optional(),
  changeNote: z.string().max(500).optional()
});

const createCategorySchema = z.object({
  name: z.string().min(1).max(100),
  slug: z.string().max(100).optional(),
  description: z.string().max(500).optional(),
  icon: z.string().max(50).optional(),
  color: z.string().max(20).optional()
});

const updateCategorySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  slug: z.string().max(100).optional(),
  description: z.string().max(500).optional(),
  icon: z.string().max(50).optional(),
  color: z.string().max(20).optional(),
  sortOrder: z.number().int().optional()
});

const pageFiltersSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  visibility: z.enum(['PUBLIC', 'INTERNAL', 'PRIVATE']).optional(),
  categoryId: z.string().cuid().optional(),
  tags: z.string().optional(), // comma-separated
  search: z.string().max(100).optional(),
  parentId: z.string().optional() // 'null' for root pages
});

// ============================================
// PAGE ROUTES
// ============================================

/**
 * GET /wiki/pages
 * List wiki pages
 */
router.get(
  '/pages',
  validate(pageFiltersSchema, 'query'),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, status, visibility, categoryId, tags, search, parentId } = req.query as any;
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    const filters = {
      status,
      visibility,
      categoryId,
      tags: tags ? tags.split(',').map((t: string) => t.trim()) : undefined,
      search,
      parentId: parentId === 'null' ? null : parentId
    };

    const result = await wikiService.listPages(orgId!, filters, page, limit);

    const response: ApiResponse = {
      success: true,
      data: result.pages.map(p => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        excerpt: p.excerpt,
        icon: p.icon,
        tags: p.tags,
        status: p.status,
        visibility: p.visibility,
        viewCount: p.viewCount,
        author: p.author,
        category: p.category,
        childrenCount: p._count.children,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt
      })),
      meta: {
        requestId: req.requestId,
        timestamp: new Date().toISOString(),
        pagination: {
          page,
          limit,
          total: result.total,
          totalPages: Math.ceil(result.total / limit),
          hasNext: page * limit < result.total,
          hasPrev: page > 1
        }
      }
    };

    res.json(response);
  })
);

/**
 * GET /wiki/pages/tree
 * Get page tree structure
 */
router.get(
  '/pages/tree',
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const status = req.query.status as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED' | undefined;

    const tree = await wikiService.getPageTree(orgId!, status);

    const response: ApiResponse = {
      success: true,
      data: tree
    };

    res.json(response);
  })
);

/**
 * GET /wiki/pages/search
 * Search pages
 */
router.get(
  '/pages/search',
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const query = req.query.q as string;
    const limit = Math.min(parseInt(req.query.limit as string) || 20, 50);

    if (!query || query.length < 2) {
      throw ApiError.badRequest('Search query must be at least 2 characters');
    }

    const results = await wikiService.searchPages(orgId!, query, limit);

    const response: ApiResponse = {
      success: true,
      data: results
    };

    res.json(response);
  })
);

/**
 * GET /wiki/pages/by-slug/:slug
 * Get page by slug
 */
router.get(
  '/pages/by-slug/:slug',
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const { slug } = req.params;

    const page = await wikiService.getPageBySlug(orgId!, slug, true);

    if (!page) {
      throw ApiError.notFound('Page');
    }

    const response: ApiResponse = {
      success: true,
      data: {
        id: page.id,
        title: page.title,
        slug: page.slug,
        content: page.content,
        excerpt: page.excerpt,
        icon: page.icon,
        coverImage: page.coverImage,
        tags: page.tags,
        tableOfContents: page.tableOfContents,
        status: page.status,
        visibility: page.visibility,
        viewCount: page.viewCount,
        author: page.author,
        lastEditedBy: page.lastEditedBy,
        category: page.category,
        parent: page.parent,
        children: page.children,
        publishedAt: page.publishedAt,
        createdAt: page.createdAt,
        updatedAt: page.updatedAt
      }
    };

    res.json(response);
  })
);

/**
 * GET /wiki/pages/:id
 * Get page by ID
 */
router.get(
  '/pages/:id',
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const { id } = req.params;

    const page = await wikiService.getPageById(id);

    if (!page || page.organizationId !== orgId) {
      throw ApiError.notFound('Page');
    }

    const response: ApiResponse = {
      success: true,
      data: {
        id: page.id,
        title: page.title,
        slug: page.slug,
        content: page.content,
        excerpt: page.excerpt,
        icon: page.icon,
        coverImage: page.coverImage,
        tags: page.tags,
        tableOfContents: page.tableOfContents,
        status: page.status,
        visibility: page.visibility,
        viewCount: page.viewCount,
        author: page.author,
        lastEditedBy: page.lastEditedBy,
        category: page.category,
        parent: page.parent,
        children: page.children,
        publishedAt: page.publishedAt,
        createdAt: page.createdAt,
        updatedAt: page.updatedAt
      }
    };

    res.json(response);
  })
);

/**
 * POST /wiki/pages
 * Create a new page
 */
router.post(
  '/pages',
  sanitizeBody(),
  validate(createPageSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const userId = req.user?.id;

    if (!userId) {
      throw ApiError.forbidden('API keys cannot create wiki pages');
    }

    const page = await wikiService.createPage(orgId!, userId, req.body);

    const response: ApiResponse = {
      success: true,
      data: {
        id: page.id,
        title: page.title,
        slug: page.slug,
        status: page.status,
        visibility: page.visibility,
        createdAt: page.createdAt
      }
    };

    res.status(201).json(response);
  })
);

/**
 * PATCH /wiki/pages/:id
 * Update a page
 */
router.patch(
  '/pages/:id',
  validate(schemas.uuid, 'params'),
  sanitizeBody(),
  validate(updatePageSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw ApiError.forbidden('API keys cannot edit wiki pages');
    }

    // Verify page belongs to org
    const existingPage = await wikiService.getPageById(id);
    if (!existingPage || existingPage.organizationId !== orgId) {
      throw ApiError.notFound('Page');
    }

    const page = await wikiService.updatePage(id, userId, req.body);

    const response: ApiResponse = {
      success: true,
      data: {
        id: page.id,
        title: page.title,
        slug: page.slug,
        status: page.status,
        visibility: page.visibility,
        updatedAt: page.updatedAt
      }
    };

    res.json(response);
  })
);

/**
 * DELETE /wiki/pages/:id
 * Delete a page
 */
router.delete(
  '/pages/:id',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const { id } = req.params;

    // Verify page belongs to org
    const existingPage = await wikiService.getPageById(id);
    if (!existingPage || existingPage.organizationId !== orgId) {
      throw ApiError.notFound('Page');
    }

    await wikiService.deletePage(id);

    const response: ApiResponse = {
      success: true,
      data: { message: 'Page deleted successfully' }
    };

    res.json(response);
  })
);

/**
 * GET /wiki/pages/:id/revisions
 * Get page revisions
 */
router.get(
  '/pages/:id/revisions',
  validate(schemas.uuid, 'params'),
  validate(schemas.pagination, 'query'),
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const { id } = req.params;
    const { page, limit } = req.query as any;

    // Verify page belongs to org
    const existingPage = await wikiService.getPageById(id);
    if (!existingPage || existingPage.organizationId !== orgId) {
      throw ApiError.notFound('Page');
    }

    const result = await wikiService.getRevisions(id, page, limit);

    const response: ApiResponse = {
      success: true,
      data: result.revisions.map(r => ({
        id: r.id,
        version: r.version,
        title: r.title,
        changeNote: r.changeNote,
        author: r.author,
        createdAt: r.createdAt
      })),
      meta: {
        requestId: req.requestId,
        timestamp: new Date().toISOString(),
        pagination: {
          page,
          limit,
          total: result.total,
          totalPages: Math.ceil(result.total / limit),
          hasNext: page * limit < result.total,
          hasPrev: page > 1
        }
      }
    };

    res.json(response);
  })
);

/**
 * POST /wiki/pages/:id/revisions/:revisionId/restore
 * Restore a revision
 */
router.post(
  '/pages/:id/revisions/:revisionId/restore',
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;
    const userId = req.user?.id;
    const { id, revisionId } = req.params;

    if (!userId) {
      throw ApiError.forbidden('API keys cannot restore revisions');
    }

    // Verify page belongs to org
    const existingPage = await wikiService.getPageById(id);
    if (!existingPage || existingPage.organizationId !== orgId) {
      throw ApiError.notFound('Page');
    }

    const page = await wikiService.restoreRevision(id, revisionId, userId);

    const response: ApiResponse = {
      success: true,
      data: {
        id: page.id,
        title: page.title,
        slug: page.slug,
        updatedAt: page.updatedAt
      }
    };

    res.json(response);
  })
);

// ============================================
// CATEGORY ROUTES
// ============================================

/**
 * GET /wiki/categories
 * List categories
 */
router.get(
  '/categories',
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    const categories = await wikiService.listCategories(orgId!);

    const response: ApiResponse = {
      success: true,
      data: categories.map(c => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        icon: c.icon,
        color: c.color,
        sortOrder: c.sortOrder,
        pageCount: c._count.pages,
        createdAt: c.createdAt
      }))
    };

    res.json(response);
  })
);

/**
 * POST /wiki/categories
 * Create a category
 */
router.post(
  '/categories',
  authorize('OWNER', 'ADMIN'),
  sanitizeBody(),
  validate(createCategorySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const orgId = req.user?.organizationId;

    const category = await wikiService.createCategory(orgId!, req.body);

    const response: ApiResponse = {
      success: true,
      data: {
        id: category.id,
        name: category.name,
        slug: category.slug,
        createdAt: category.createdAt
      }
    };

    res.status(201).json(response);
  })
);

/**
 * PATCH /wiki/categories/:id
 * Update a category
 */
router.patch(
  '/categories/:id',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  sanitizeBody(),
  validate(updateCategorySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const category = await wikiService.updateCategory(id, req.body);

    const response: ApiResponse = {
      success: true,
      data: {
        id: category.id,
        name: category.name,
        slug: category.slug,
        updatedAt: category.updatedAt
      }
    };

    res.json(response);
  })
);

/**
 * DELETE /wiki/categories/:id
 * Delete a category
 */
router.delete(
  '/categories/:id',
  authorize('OWNER', 'ADMIN'),
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    await wikiService.deleteCategory(id);

    const response: ApiResponse = {
      success: true,
      data: { message: 'Category deleted successfully' }
    };

    res.json(response);
  })
);

export default router;
