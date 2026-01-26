import { Router, Request, Response } from 'express';
import { prisma } from '../database/client.js';
import { aiOrchestrator } from '../services/ai/orchestrator.js';
import { authenticateAny, scopeToOrganization } from '../middleware/auth.js';
import { validate, schemas, sanitizeBody } from '../middleware/validation.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { tierRateLimit } from '../middleware/rateLimiter.js';
import { auditLogService } from '../security/auditLog.js';
import { ApiResponse, ChatMessage } from '../types/index.js';

const router = Router();

// Apply auth and rate limiting to all AI routes
router.use(authenticateAny());
router.use(scopeToOrganization());
router.use(tierRateLimit());

/**
 * POST /ai/chat
 * Create a chat completion
 */
router.post(
  '/chat',
  sanitizeBody(),
  validate(schemas.chatCompletion),
  asyncHandler(async (req: Request, res: Response) => {
    const { messages, model, provider, temperature, maxTokens, stream } = req.body;
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    // Check organization limits
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
    });

    if (!org) {
      throw ApiError.notFound('Organization');
    }

    // Check subscription status
    if (org.subscriptionStatus === 'CANCELLED' || org.subscriptionStatus === 'UNPAID') {
      throw ApiError.forbidden('Subscription is not active');
    }

    // Handle streaming
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      try {
        const streamGenerator = aiOrchestrator.createCompletionStream(
          { messages, model, provider, temperature, maxTokens },
          { enableModeration: true }
        );

        let fullContent = '';

        for await (const chunk of streamGenerator) {
          if (chunk.delta.content) {
            fullContent += chunk.delta.content;
          }
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }

        res.write('data: [DONE]\n\n');
        res.end();

        // Record usage (async, don't block response)
        recordUsage(orgId!, model || 'default', 0, 0).catch(console.error);

      } catch (error) {
        res.write(`data: ${JSON.stringify({ error: (error as Error).message })}\n\n`);
        res.end();
      }

      return;
    }

    // Non-streaming completion
    const startTime = Date.now();

    const response = await aiOrchestrator.createCompletion(
      { messages, model, provider, temperature, maxTokens },
      {
        fallbackProviders: ['anthropic', 'openai'],
        enableModeration: true,
      }
    );

    // Record usage
    await recordUsage(
      orgId!,
      response.model,
      response.usage.promptTokens,
      response.usage.completionTokens
    );

    const apiResponse: ApiResponse = {
      success: true,
      data: {
        id: response.id,
        model: response.model,
        provider: response.provider,
        message: response.message,
        usage: response.usage,
        finishReason: response.finishReason,
        latencyMs: response.latencyMs,
      },
    };

    res.json(apiResponse);
  })
);

/**
 * POST /ai/embeddings
 * Create embeddings
 */
router.post(
  '/embeddings',
  sanitizeBody(),
  asyncHandler(async (req: Request, res: Response) => {
    const { input, model, provider } = req.body;
    const orgId = req.user?.organizationId || req.apiKey?.organizationId;

    if (!input) {
      throw ApiError.badRequest('Input is required');
    }

    const response = await aiOrchestrator.createEmbeddings({
      input,
      model,
      provider,
    });

    // Record usage
    await recordUsage(orgId!, response.model, response.usage.totalTokens, 0);

    const apiResponse: ApiResponse = {
      success: true,
      data: {
        embeddings: response.embeddings,
        model: response.model,
        usage: response.usage,
      },
    };

    res.json(apiResponse);
  })
);

/**
 * GET /ai/models
 * List available AI models
 */
router.get(
  '/models',
  asyncHandler(async (_req: Request, res: Response) => {
    const models = aiOrchestrator.getAllModels();

    const response: ApiResponse = {
      success: true,
      data: {
        models: models.map(m => ({
          id: m.id,
          name: m.name,
          provider: m.provider,
          type: m.type,
          contextWindow: m.contextWindow,
          maxOutputTokens: m.maxOutputTokens,
          capabilities: m.capabilities,
          pricing: m.pricing,
        })),
      },
    };

    res.json(response);
  })
);

/**
 * POST /ai/estimate
 * Estimate tokens and cost for a request
 */
router.post(
  '/estimate',
  sanitizeBody(),
  asyncHandler(async (req: Request, res: Response) => {
    const { messages, model, estimatedOutputTokens = 500 } = req.body;

    if (!messages || !Array.isArray(messages)) {
      throw ApiError.badRequest('Messages array is required');
    }

    const modelId = model || 'gpt-4-turbo-preview';
    const inputTokens = aiOrchestrator.estimateTokens(messages as ChatMessage[]);
    const estimatedCost = aiOrchestrator.estimateCost(
      messages as ChatMessage[],
      modelId,
      estimatedOutputTokens
    );

    const response: ApiResponse = {
      success: true,
      data: {
        model: modelId,
        estimatedInputTokens: inputTokens,
        estimatedOutputTokens,
        estimatedTotalTokens: inputTokens + estimatedOutputTokens,
        estimatedCost: {
          usd: estimatedCost,
          formatted: `$${estimatedCost.toFixed(4)}`,
        },
      },
    };

    res.json(response);
  })
);

/**
 * GET /ai/providers
 * List available providers
 */
router.get(
  '/providers',
  asyncHandler(async (_req: Request, res: Response) => {
    const providers = aiOrchestrator.getAvailableProviders();

    const response: ApiResponse = {
      success: true,
      data: {
        providers: providers.map(p => ({
          id: p,
          name: p.charAt(0).toUpperCase() + p.slice(1),
          available: true,
        })),
      },
    };

    res.json(response);
  })
);

// Helper function to record usage
async function recordUsage(
  organizationId: string,
  model: string,
  promptTokens: number,
  completionTokens: number
): Promise<void> {
  try {
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

    await prisma.usageRecord.create({
      data: {
        organizationId,
        type: 'AI_TOKEN',
        quantity: BigInt(promptTokens + completionTokens),
        unit: 'tokens',
        model,
        provider: model.startsWith('gpt') ? 'openai' : 'anthropic',
        promptTokens,
        completionTokens,
        periodStart,
        periodEnd,
      },
    });
  } catch (error) {
    console.error('Failed to record usage:', error);
  }
}

export default router;
