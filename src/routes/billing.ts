import { Router, Request, Response } from 'express';
import { prisma } from '../database/client.js';
import { authenticate, authorize, scopeToOrganization } from '../middleware/auth.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { billingService, PLANS, PlanId } from '../services/billing/stripe.js';
import { ApiResponse } from '../types/index.js';

const router = Router();

/**
 * GET /billing/plans
 * Get available subscription plans (public)
 */
router.get(
  '/plans',
  asyncHandler(async (_req: Request, res: Response) => {
    const plans = Object.values(PLANS).map(plan => ({
      id: plan.id,
      name: plan.name,
      price: plan.price,
      features: plan.features,
    }));

    const response: ApiResponse = {
      success: true,
      data: { plans },
    };

    res.json(response);
  })
);

/**
 * POST /billing/webhook
 * Handle Stripe webhooks (unprotected; authenticated by Stripe signature
 * over the raw body, so this must stay before authenticate())
 */
router.post(
  '/webhook',
  asyncHandler(async (req: Request, res: Response) => {
    const signature = req.headers['stripe-signature'] as string;

    if (!signature) {
      throw ApiError.badRequest('Missing stripe-signature header');
    }

    const result = await billingService.handleWebhook(
      req.body,
      signature
    );

    const response: ApiResponse = {
      success: true,
      data: result,
    };

    res.json(response);
  })
);

// Protected routes
router.use(authenticate());
router.use(scopeToOrganization());

/**
 * GET /billing/subscription
 * Get current subscription status
 */
router.get(
  '/subscription',
  asyncHandler(async (req: Request, res: Response) => {
    const org = await prisma.organization.findUnique({
      where: { id: req.user!.organizationId },
    });

    if (!org) {
      throw ApiError.notFound('Organization');
    }

    const usage = await billingService.getUsage(org.id);
    const plan = PLANS[org.planTier.toLowerCase() as PlanId] || PLANS.free;

    const response: ApiResponse = {
      success: true,
      data: {
        plan: {
          id: plan.id,
          name: plan.name,
          price: plan.price,
        },
        status: org.subscriptionStatus,
        trialEndsAt: org.trialEndsAt,
        limits: {
          maxUsers: org.maxUsers,
          maxApiCalls: org.maxApiCalls,
          maxStorage: org.maxStorage.toString(),
        },
        usage: {
          apiCalls: usage.apiCalls,
          tokensUsed: usage.tokensUsed,
          costCents: usage.costCents,
        },
      },
    };

    res.json(response);
  })
);

/**
 * POST /billing/checkout
 * Create a checkout session for upgrading
 */
router.post(
  '/checkout',
  authorize('OWNER', 'ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    const { planId } = req.body;

    if (!planId || !PLANS[planId as PlanId]) {
      throw ApiError.badRequest('Invalid plan ID');
    }

    if (planId === 'free') {
      throw ApiError.badRequest('Cannot checkout for free plan');
    }

    if (!billingService.isEnabled()) {
      throw ApiError.badRequest('Billing is not enabled');
    }

    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const result = await billingService.createCheckoutSession(
      req.user!.organizationId,
      planId as PlanId,
      `${baseUrl}/settings/billing?success=true`,
      `${baseUrl}/settings/billing?canceled=true`
    );

    if (!result) {
      throw ApiError.internal('Failed to create checkout session');
    }

    const response: ApiResponse = {
      success: true,
      data: { checkoutUrl: result.url },
    };

    res.json(response);
  })
);

/**
 * POST /billing/portal
 * Create a billing portal session
 */
router.post(
  '/portal',
  authorize('OWNER', 'ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!billingService.isEnabled()) {
      throw ApiError.badRequest('Billing is not enabled');
    }

    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const result = await billingService.createBillingPortalSession(
      req.user!.organizationId,
      `${baseUrl}/settings/billing`
    );

    if (!result) {
      throw ApiError.internal('Failed to create billing portal session');
    }

    const response: ApiResponse = {
      success: true,
      data: { portalUrl: result.url },
    };

    res.json(response);
  })
);

/**
 * GET /billing/invoices
 * Get invoice history
 */
router.get(
  '/invoices',
  asyncHandler(async (req: Request, res: Response) => {
    const invoices = await prisma.invoice.findMany({
      where: { organizationId: req.user!.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        stripeInvoiceId: true,
        subtotal: true,
        tax: true,
        total: true,
        status: true,
        periodStart: true,
        periodEnd: true,
        paidAt: true,
        invoicePdf: true,
        createdAt: true,
      },
    });

    const response: ApiResponse = {
      success: true,
      data: {
        invoices: invoices.map(inv => ({
          ...inv,
          subtotal: inv.subtotal / 100,
          tax: inv.tax / 100,
          total: inv.total / 100,
        })),
      },
    };

    res.json(response);
  })
);

/**
 * GET /billing/usage
 * Get detailed usage breakdown
 */
router.get(
  '/usage',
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

    // Get usage by day
    const usageRecords = await prisma.usageRecord.findMany({
      where: {
        organizationId: req.user!.organizationId,
        createdAt: { gte: periodStart },
      },
      orderBy: { createdAt: 'asc' },
    });

    // Aggregate by day
    const byDay = new Map<string, { calls: number; tokens: number; cost: number }>();

    for (const record of usageRecords) {
      const day = record.createdAt.toISOString().split('T')[0];
      const existing = byDay.get(day) || { calls: 0, tokens: 0, cost: 0 };

      existing.calls += 1;
      existing.tokens += Number(record.quantity);
      existing.cost += record.costCents;

      byDay.set(day, existing);
    }

    // Aggregate by model
    const byModel = new Map<string, { calls: number; tokens: number; cost: number }>();

    for (const record of usageRecords) {
      const model = record.model || 'unknown';
      const existing = byModel.get(model) || { calls: 0, tokens: 0, cost: 0 };

      existing.calls += 1;
      existing.tokens += Number(record.quantity);
      existing.cost += record.costCents;

      byModel.set(model, existing);
    }

    const response: ApiResponse = {
      success: true,
      data: {
        period: {
          start: periodStart.toISOString(),
          end: new Date().toISOString(),
        },
        summary: {
          totalCalls: usageRecords.length,
          totalTokens: usageRecords.reduce((sum, r) => sum + Number(r.quantity), 0),
          totalCost: usageRecords.reduce((sum, r) => sum + r.costCents, 0) / 100,
        },
        byDay: Array.from(byDay.entries()).map(([date, data]) => ({
          date,
          ...data,
          cost: data.cost / 100,
        })),
        byModel: Array.from(byModel.entries()).map(([model, data]) => ({
          model,
          ...data,
          cost: data.cost / 100,
        })),
      },
    };

    res.json(response);
  })
);

export default router;
