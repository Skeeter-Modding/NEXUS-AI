import Stripe from 'stripe';
import { config } from '../../config/index.js';
import { prisma } from '../../database/client.js';
import { auditLogService } from '../../security/auditLog.js';

// Plan definitions
export const PLANS = {
  free: {
    id: 'free',
    name: 'Free',
    price: 0,
    features: {
      maxUsers: 2,
      maxApiCalls: 1000,
      maxTokensPerMonth: 50000,
      maxProjects: 3,
      models: ['gpt-3.5-turbo'],
      support: 'community',
    },
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    price: 29,
    stripePriceId: process.env.STRIPE_STARTER_PRICE_ID,
    features: {
      maxUsers: 5,
      maxApiCalls: 10000,
      maxTokensPerMonth: 500000,
      maxProjects: 10,
      models: ['gpt-3.5-turbo', 'gpt-4', 'claude-3-haiku'],
      support: 'email',
    },
  },
  professional: {
    id: 'professional',
    name: 'Professional',
    price: 99,
    stripePriceId: process.env.STRIPE_PRO_PRICE_ID,
    features: {
      maxUsers: 20,
      maxApiCalls: 100000,
      maxTokensPerMonth: 5000000,
      maxProjects: 50,
      models: ['gpt-3.5-turbo', 'gpt-4', 'gpt-4-turbo', 'claude-3-sonnet', 'claude-3-haiku'],
      support: 'priority',
      customBranding: true,
      webhooks: true,
    },
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    price: 499,
    stripePriceId: process.env.STRIPE_ENTERPRISE_PRICE_ID,
    features: {
      maxUsers: -1, // Unlimited
      maxApiCalls: -1,
      maxTokensPerMonth: -1,
      maxProjects: -1,
      models: ['*'], // All models
      support: 'dedicated',
      customBranding: true,
      webhooks: true,
      sso: true,
      auditLogs: true,
      customModels: true,
    },
  },
} as const;

export type PlanId = keyof typeof PLANS;

/**
 * Billing service using Stripe
 */
export class BillingService {
  private stripe: Stripe | null = null;

  constructor() {
    if (config.stripe.enabled && config.stripe.secretKey) {
      this.stripe = new Stripe(config.stripe.secretKey, {
        apiVersion: '2023-10-16', // matches pinned stripe@14 types/runtime
        typescript: true,
      });
    }
  }

  /**
   * Check if billing is enabled
   */
  isEnabled(): boolean {
    return this.stripe !== null;
  }

  /**
   * Create a customer in Stripe
   */
  async createCustomer(
    organizationId: string,
    email: string,
    name: string
  ): Promise<string | null> {
    if (!this.stripe) return null;

    const customer = await this.stripe.customers.create({
      email,
      name,
      metadata: {
        organizationId,
      },
    });

    // Update organization with Stripe customer ID
    await prisma.organization.update({
      where: { id: organizationId },
      data: { stripeCustomerId: customer.id },
    });

    return customer.id;
  }

  /**
   * Create a checkout session for subscription
   */
  async createCheckoutSession(
    organizationId: string,
    planId: PlanId,
    successUrl: string,
    cancelUrl: string
  ): Promise<{ url: string } | null> {
    if (!this.stripe) return null;

    const plan = PLANS[planId];
    if (!plan || !('stripePriceId' in plan) || !plan.stripePriceId) {
      throw new Error('Invalid plan');
    }

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      include: { users: { where: { role: 'OWNER' }, take: 1 } },
    });

    if (!org) {
      throw new Error('Organization not found');
    }

    // Get or create Stripe customer
    let customerId = org.stripeCustomerId;
    if (!customerId) {
      customerId = await this.createCustomer(
        organizationId,
        org.users[0]?.email || '',
        org.name
      );
    }

    const session = await this.stripe.checkout.sessions.create({
      customer: customerId!,
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [
        {
          price: plan.stripePriceId,
          quantity: 1,
        },
      ],
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: {
        organizationId,
        planId,
      },
      subscription_data: {
        metadata: {
          organizationId,
          planId,
        },
      },
    });

    return { url: session.url! };
  }

  /**
   * Create a billing portal session
   */
  async createBillingPortalSession(
    organizationId: string,
    returnUrl: string
  ): Promise<{ url: string } | null> {
    if (!this.stripe) return null;

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!org?.stripeCustomerId) {
      throw new Error('No billing account found');
    }

    const session = await this.stripe.billingPortal.sessions.create({
      customer: org.stripeCustomerId,
      return_url: returnUrl,
    });

    return { url: session.url };
  }

  /**
   * Handle Stripe webhook events
   */
  async handleWebhook(
    payload: Buffer,
    signature: string
  ): Promise<{ received: boolean; event?: string }> {
    if (!this.stripe || !config.stripe.webhookSecret) {
      return { received: false };
    }

    let event: Stripe.Event;

    try {
      event = this.stripe.webhooks.constructEvent(
        payload,
        signature,
        config.stripe.webhookSecret
      );
    } catch (err) {
      console.error('Webhook signature verification failed:', err);
      throw new Error('Webhook signature verification failed');
    }

    // Handle different event types
    switch (event.type) {
      case 'checkout.session.completed':
        await this.handleCheckoutComplete(event.data.object as Stripe.Checkout.Session);
        break;

      case 'customer.subscription.updated':
        await this.handleSubscriptionUpdate(event.data.object as Stripe.Subscription);
        break;

      case 'customer.subscription.deleted':
        await this.handleSubscriptionDeleted(event.data.object as Stripe.Subscription);
        break;

      case 'invoice.paid':
        await this.handleInvoicePaid(event.data.object as Stripe.Invoice);
        break;

      case 'invoice.payment_failed':
        await this.handleInvoicePaymentFailed(event.data.object as Stripe.Invoice);
        break;
    }

    return { received: true, event: event.type };
  }

  /**
   * Handle checkout session completion
   */
  private async handleCheckoutComplete(session: Stripe.Checkout.Session): Promise<void> {
    const organizationId = session.metadata?.organizationId;
    const planId = session.metadata?.planId as PlanId;

    if (!organizationId || !planId) return;

    const plan = PLANS[planId];

    await prisma.organization.update({
      where: { id: organizationId },
      data: {
        subscriptionId: session.subscription as string,
        subscriptionStatus: 'ACTIVE',
        planTier: planId.toUpperCase() as any,
        maxUsers: plan.features.maxUsers === -1 ? 9999 : plan.features.maxUsers,
        maxApiCalls: plan.features.maxApiCalls === -1 ? 999999999 : plan.features.maxApiCalls,
      },
    });

    await auditLogService.logBillingEvent(
      'subscription_created',
      '',
      organizationId,
      { planId, subscriptionId: session.subscription }
    );
  }

  /**
   * Handle subscription update
   */
  private async handleSubscriptionUpdate(subscription: Stripe.Subscription): Promise<void> {
    const organizationId = subscription.metadata?.organizationId;
    if (!organizationId) return;

    const status = this.mapSubscriptionStatus(subscription.status);

    await prisma.organization.update({
      where: { id: organizationId },
      data: {
        subscriptionStatus: status,
      },
    });

    await auditLogService.logBillingEvent(
      'subscription_updated',
      '',
      organizationId,
      { status: subscription.status }
    );
  }

  /**
   * Handle subscription deletion
   */
  private async handleSubscriptionDeleted(subscription: Stripe.Subscription): Promise<void> {
    const organizationId = subscription.metadata?.organizationId;
    if (!organizationId) return;

    const freePlan = PLANS.free;

    await prisma.organization.update({
      where: { id: organizationId },
      data: {
        subscriptionId: null,
        subscriptionStatus: 'CANCELLED',
        planTier: 'FREE',
        maxUsers: freePlan.features.maxUsers,
        maxApiCalls: freePlan.features.maxApiCalls,
      },
    });

    await auditLogService.logBillingEvent(
      'subscription_cancelled',
      '',
      organizationId
    );
  }

  /**
   * Handle successful invoice payment
   */
  private async handleInvoicePaid(invoice: Stripe.Invoice): Promise<void> {
    const customerId = invoice.customer as string;

    const org = await prisma.organization.findFirst({
      where: { stripeCustomerId: customerId },
    });

    if (!org) return;

    // Create invoice record
    await prisma.invoice.create({
      data: {
        organizationId: org.id,
        stripeInvoiceId: invoice.id,
        subtotal: invoice.subtotal,
        tax: invoice.tax || 0,
        total: invoice.total,
        amountPaid: invoice.amount_paid,
        amountDue: invoice.amount_due,
        status: 'PAID',
        periodStart: new Date(invoice.period_start * 1000),
        periodEnd: new Date(invoice.period_end * 1000),
        paidAt: new Date(),
        invoicePdf: invoice.invoice_pdf || undefined,
      },
    });

    await auditLogService.logBillingEvent(
      'payment_succeeded',
      '',
      org.id,
      { invoiceId: invoice.id, amount: invoice.total }
    );
  }

  /**
   * Handle failed invoice payment
   */
  private async handleInvoicePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    const customerId = invoice.customer as string;

    const org = await prisma.organization.findFirst({
      where: { stripeCustomerId: customerId },
    });

    if (!org) return;

    await prisma.organization.update({
      where: { id: org.id },
      data: { subscriptionStatus: 'PAST_DUE' },
    });

    await auditLogService.logBillingEvent(
      'payment_failed',
      '',
      org.id,
      { invoiceId: invoice.id, amount: invoice.total }
    );
  }

  /**
   * Map Stripe subscription status to our status
   */
  private mapSubscriptionStatus(
    stripeStatus: Stripe.Subscription.Status
  ): 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'UNPAID' | 'TRIAL' {
    const statusMap: Record<string, 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'UNPAID' | 'TRIAL'> = {
      active: 'ACTIVE',
      past_due: 'PAST_DUE',
      canceled: 'CANCELLED',
      unpaid: 'UNPAID',
      trialing: 'TRIAL',
      incomplete: 'UNPAID',
      incomplete_expired: 'CANCELLED',
      paused: 'CANCELLED',
    };

    return statusMap[stripeStatus] || 'ACTIVE';
  }

  /**
   * Get current usage for an organization
   */
  async getUsage(
    organizationId: string,
    periodStart?: Date,
    periodEnd?: Date
  ): Promise<{
    apiCalls: number;
    tokensUsed: number;
    costCents: number;
  }> {
    const start = periodStart || new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const end = periodEnd || new Date();

    const usage = await prisma.usageRecord.aggregate({
      where: {
        organizationId,
        createdAt: {
          gte: start,
          lte: end,
        },
      },
      _sum: {
        quantity: true,
        costCents: true,
      },
      _count: true,
    });

    return {
      apiCalls: usage._count,
      tokensUsed: Number(usage._sum.quantity || 0),
      costCents: usage._sum.costCents || 0,
    };
  }

  /**
   * Check if organization has exceeded their limits
   */
  async checkLimits(
    organizationId: string
  ): Promise<{
    withinLimits: boolean;
    exceeded: string[];
  }> {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!org) {
      return { withinLimits: false, exceeded: ['organization_not_found'] };
    }

    const usage = await this.getUsage(organizationId);
    const exceeded: string[] = [];

    if (org.maxApiCalls !== -1 && usage.apiCalls >= org.maxApiCalls) {
      exceeded.push('api_calls');
    }

    return {
      withinLimits: exceeded.length === 0,
      exceeded,
    };
  }
}

export const billingService = new BillingService();
