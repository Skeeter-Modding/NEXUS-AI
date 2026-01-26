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
router.use(authorize('OWNER', 'ADMIN'));

/**
 * GET /webhooks
 * List webhooks for the organization
 */
router.get(
  '/',
  validate(schemas.pagination, 'query'),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, sortBy, sortOrder } = req.query as any;

    const where = {
      organizationId: req.user!.organizationId,
    };

    const [webhooks, total] = await Promise.all([
      prisma.webhook.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: getSafeOrderBy(sortBy, sortOrder, ALLOWED_SORT_FIELDS.webhooks, 'createdAt'),
        select: {
          id: true,
          name: true,
          url: true,
          events: true,
          status: true,
          successCount: true,
          failureCount: true,
          lastDeliveryAt: true,
          lastDeliveryStatus: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.webhook.count({ where }),
    ]);

    const response: ApiResponse = {
      success: true,
      data: webhooks,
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
 * POST /webhooks
 * Create a new webhook
 */
router.post(
  '/',
  sanitizeBody(),
  validate(schemas.createWebhook),
  asyncHandler(async (req: Request, res: Response) => {
    const { name, url, events } = req.body;

    // Generate webhook secret
    const secret = encryptionService.generateToken(32);

    const webhook = await prisma.webhook.create({
      data: {
        name,
        url,
        events,
        secret,
        organizationId: req.user!.organizationId,
      },
      select: {
        id: true,
        name: true,
        url: true,
        events: true,
        status: true,
        createdAt: true,
      },
    });

    await auditLogService.logDataModification(
      'create',
      req.user!.id,
      'webhook',
      webhook.id,
      'success',
      { name, events }
    );

    const response: ApiResponse = {
      success: true,
      data: {
        ...webhook,
        // Return secret on creation only
        secret,
        message: 'Store the webhook secret securely. It will not be shown again.',
      },
    };

    res.status(201).json(response);
  })
);

/**
 * GET /webhooks/:id
 * Get webhook details
 */
router.get(
  '/:id',
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const webhook = await prisma.webhook.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
      select: {
        id: true,
        name: true,
        url: true,
        events: true,
        status: true,
        successCount: true,
        failureCount: true,
        lastDeliveryAt: true,
        lastDeliveryStatus: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!webhook) {
      throw ApiError.notFound('Webhook');
    }

    const response: ApiResponse = {
      success: true,
      data: webhook,
    };

    res.json(response);
  })
);

/**
 * PATCH /webhooks/:id
 * Update a webhook
 */
router.patch(
  '/:id',
  validate(schemas.uuid, 'params'),
  sanitizeBody(),
  asyncHandler(async (req: Request, res: Response) => {
    const { name, url, events, status } = req.body;

    // Verify webhook belongs to org
    const existingWebhook = await prisma.webhook.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
    });

    if (!existingWebhook) {
      throw ApiError.notFound('Webhook');
    }

    const webhook = await prisma.webhook.update({
      where: { id: req.params.id },
      data: {
        name: name || undefined,
        url: url || undefined,
        events: events || undefined,
        status: status || undefined,
        updatedAt: new Date(),
      },
      select: {
        id: true,
        name: true,
        url: true,
        events: true,
        status: true,
      },
    });

    await auditLogService.logDataModification(
      'update',
      req.user!.id,
      'webhook',
      webhook.id,
      'success',
      { changes: Object.keys(req.body) }
    );

    const response: ApiResponse = {
      success: true,
      data: webhook,
    };

    res.json(response);
  })
);

/**
 * POST /webhooks/:id/rotate-secret
 * Rotate webhook secret
 */
router.post(
  '/:id/rotate-secret',
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    // Verify webhook belongs to org
    const existingWebhook = await prisma.webhook.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
    });

    if (!existingWebhook) {
      throw ApiError.notFound('Webhook');
    }

    // Generate new secret
    const newSecret = encryptionService.generateToken(32);

    await prisma.webhook.update({
      where: { id: req.params.id },
      data: { secret: newSecret },
    });

    await auditLogService.logDataModification(
      'update',
      req.user!.id,
      'webhook',
      req.params.id,
      'success',
      { action: 'rotate_secret' }
    );

    const response: ApiResponse = {
      success: true,
      data: {
        secret: newSecret,
        message: 'Webhook secret rotated. Store the new secret securely.',
      },
    };

    res.json(response);
  })
);

/**
 * POST /webhooks/:id/test
 * Send a test webhook delivery
 */
router.post(
  '/:id/test',
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    const webhook = await prisma.webhook.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
    });

    if (!webhook) {
      throw ApiError.notFound('Webhook');
    }

    // Send test webhook
    const testPayload = {
      id: `test_${Date.now()}`,
      event: 'test.webhook',
      timestamp: new Date().toISOString(),
      data: {
        message: 'This is a test webhook delivery',
        webhookId: webhook.id,
      },
      organizationId: req.user!.organizationId,
    };

    // In production, this would use a queue
    const result = await sendWebhook(webhook.url, webhook.secret, testPayload);

    const response: ApiResponse = {
      success: true,
      data: {
        delivered: result.success,
        statusCode: result.statusCode,
        responseTime: result.responseTimeMs,
        error: result.error,
      },
    };

    res.json(response);
  })
);

/**
 * GET /webhooks/:id/deliveries
 * Get webhook delivery history
 */
router.get(
  '/:id/deliveries',
  validate(schemas.uuid, 'params'),
  validate(schemas.pagination, 'query'),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = req.query as any;

    // Verify webhook belongs to org
    const webhook = await prisma.webhook.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
    });

    if (!webhook) {
      throw ApiError.notFound('Webhook');
    }

    const where = { webhookId: req.params.id };

    const [deliveries, total] = await Promise.all([
      prisma.webhookDelivery.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          event: true,
          statusCode: true,
          status: true,
          attempts: true,
          responseTimeMs: true,
          error: true,
          createdAt: true,
        },
      }),
      prisma.webhookDelivery.count({ where }),
    ]);

    const response: ApiResponse = {
      success: true,
      data: deliveries,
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
 * DELETE /webhooks/:id
 * Delete a webhook
 */
router.delete(
  '/:id',
  validate(schemas.uuid, 'params'),
  asyncHandler(async (req: Request, res: Response) => {
    // Verify webhook belongs to org
    const existingWebhook = await prisma.webhook.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId,
      },
    });

    if (!existingWebhook) {
      throw ApiError.notFound('Webhook');
    }

    await prisma.webhook.delete({
      where: { id: req.params.id },
    });

    await auditLogService.logDataModification(
      'delete',
      req.user!.id,
      'webhook',
      req.params.id,
      'success'
    );

    const response: ApiResponse = {
      success: true,
      data: { message: 'Webhook deleted successfully' },
    };

    res.json(response);
  })
);

// Helper function to send webhook
async function sendWebhook(
  url: string,
  secret: string,
  payload: Record<string, unknown>
): Promise<{
  success: boolean;
  statusCode?: number;
  responseTimeMs: number;
  error?: string;
}> {
  const startTime = Date.now();

  try {
    const body = JSON.stringify(payload);
    const crypto = await import('crypto');
    const signature = crypto
      .createHmac('sha256', secret)
      .update(body)
      .digest('hex');

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': `sha256=${signature}`,
        'X-Webhook-Timestamp': Date.now().toString(),
      },
      body,
      signal: AbortSignal.timeout(30000),
    });

    return {
      success: response.ok,
      statusCode: response.status,
      responseTimeMs: Date.now() - startTime,
    };
  } catch (error) {
    return {
      success: false,
      responseTimeMs: Date.now() - startTime,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export default router;
