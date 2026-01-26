import { config } from '../config/index.js';
import { contentModerationService } from './contentModeration.js';

export interface AuditEvent {
  id: string;
  timestamp: Date;
  action: string;
  category: AuditCategory;
  userId?: string;
  organizationId?: string;
  resourceType?: string;
  resourceId?: string;
  ipAddress?: string;
  userAgent?: string;
  status: 'success' | 'failure' | 'warning';
  details?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export type AuditCategory =
  | 'authentication'
  | 'authorization'
  | 'data_access'
  | 'data_modification'
  | 'admin_action'
  | 'api_access'
  | 'security_event'
  | 'billing'
  | 'system';

export interface AuditLogQuery {
  startDate?: Date;
  endDate?: Date;
  userId?: string;
  organizationId?: string;
  action?: string;
  category?: AuditCategory;
  status?: 'success' | 'failure' | 'warning';
  limit?: number;
  offset?: number;
}

/**
 * Audit logging service for security and compliance
 */
export class AuditLogService {
  private readonly enabled: boolean;
  private readonly logBuffer: AuditEvent[] = [];
  private readonly maxBufferSize = 100;
  private flushTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.enabled = config.features.enableAuditLog;

    // Start flush timer
    if (this.enabled) {
      this.startFlushTimer();
    }
  }

  /**
   * Log an audit event
   */
  async log(event: Omit<AuditEvent, 'id' | 'timestamp'>): Promise<void> {
    if (!this.enabled) return;

    const auditEvent: AuditEvent = {
      ...event,
      id: this.generateId(),
      timestamp: new Date(),
      details: event.details ? this.sanitizeDetails(event.details) : undefined,
    };

    this.logBuffer.push(auditEvent);

    // Flush if buffer is full
    if (this.logBuffer.length >= this.maxBufferSize) {
      await this.flush();
    }
  }

  /**
   * Log authentication event
   */
  async logAuth(
    action: 'login' | 'logout' | 'register' | 'password_reset' | 'token_refresh' | '2fa_enable' | '2fa_verify',
    userId: string | undefined,
    status: 'success' | 'failure',
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      action: `auth.${action}`,
      category: 'authentication',
      userId,
      status,
      details,
    });
  }

  /**
   * Log authorization event
   */
  async logAuthorization(
    action: string,
    userId: string,
    resourceType: string,
    resourceId: string,
    granted: boolean,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      action: `authz.${action}`,
      category: 'authorization',
      userId,
      resourceType,
      resourceId,
      status: granted ? 'success' : 'failure',
      details,
    });
  }

  /**
   * Log data access event
   */
  async logDataAccess(
    action: 'read' | 'list' | 'export' | 'search',
    userId: string,
    resourceType: string,
    resourceId?: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      action: `data.${action}`,
      category: 'data_access',
      userId,
      resourceType,
      resourceId,
      status: 'success',
      details,
    });
  }

  /**
   * Log data modification event
   */
  async logDataModification(
    action: 'create' | 'update' | 'delete' | 'restore',
    userId: string,
    resourceType: string,
    resourceId: string,
    status: 'success' | 'failure',
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      action: `data.${action}`,
      category: 'data_modification',
      userId,
      resourceType,
      resourceId,
      status,
      details,
    });
  }

  /**
   * Log admin action
   */
  async logAdminAction(
    action: string,
    userId: string,
    organizationId: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      action: `admin.${action}`,
      category: 'admin_action',
      userId,
      organizationId,
      status: 'success',
      details,
    });
  }

  /**
   * Log API access event
   */
  async logApiAccess(
    endpoint: string,
    method: string,
    userId: string | undefined,
    organizationId: string | undefined,
    status: 'success' | 'failure',
    responseCode: number,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> {
    await this.log({
      action: `api.${method.toLowerCase()}`,
      category: 'api_access',
      userId,
      organizationId,
      ipAddress,
      userAgent,
      status,
      details: {
        endpoint,
        method,
        responseCode,
      },
    });
  }

  /**
   * Log security event
   */
  async logSecurityEvent(
    event: 'rate_limit_exceeded' | 'invalid_token' | 'suspicious_activity' | 'blocked_request' | 'brute_force_detected',
    ipAddress: string,
    userId?: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      action: `security.${event}`,
      category: 'security_event',
      userId,
      ipAddress,
      status: 'warning',
      details,
    });
  }

  /**
   * Log billing event
   */
  async logBillingEvent(
    action: 'subscription_created' | 'subscription_updated' | 'subscription_cancelled' | 'payment_succeeded' | 'payment_failed' | 'invoice_created',
    userId: string,
    organizationId: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      action: `billing.${action}`,
      category: 'billing',
      userId,
      organizationId,
      status: action.includes('failed') ? 'failure' : 'success',
      details,
    });
  }

  /**
   * Query audit logs (to be implemented with database)
   */
  async query(_query: AuditLogQuery): Promise<AuditEvent[]> {
    // This would query from database in production
    // For now, return from buffer
    return [...this.logBuffer];
  }

  /**
   * Flush buffer to persistent storage
   */
  async flush(): Promise<void> {
    if (this.logBuffer.length === 0) return;

    const events = [...this.logBuffer];
    this.logBuffer.length = 0;

    // In production, this would write to database
    // For now, write to console in development
    if (config.app.isDevelopment) {
      for (const event of events) {
        console.log(JSON.stringify({
          type: 'audit',
          ...event,
        }));
      }
    }

    // TODO: Persist to database
    // await prisma.auditLog.createMany({ data: events });
  }

  /**
   * Start periodic flush timer
   */
  private startFlushTimer(): void {
    this.flushTimer = setInterval(() => {
      this.flush().catch(console.error);
    }, 5000); // Flush every 5 seconds
  }

  /**
   * Stop flush timer
   */
  stopFlushTimer(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  /**
   * Generate unique audit ID
   */
  private generateId(): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 10);
    return `audit_${timestamp}_${random}`;
  }

  /**
   * Sanitize details to remove sensitive information
   */
  private sanitizeDetails(details: Record<string, unknown>): Record<string, unknown> {
    const sensitiveKeys = ['password', 'token', 'apiKey', 'secret', 'creditCard', 'ssn'];
    const sanitized: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(details)) {
      if (sensitiveKeys.some(k => key.toLowerCase().includes(k))) {
        sanitized[key] = '[REDACTED]';
      } else if (typeof value === 'string') {
        // Mask PII in string values
        sanitized[key] = contentModerationService.isSafeForLogging(value)
          ? value
          : contentModerationService.prepareForLogging(value);
      } else {
        sanitized[key] = value;
      }
    }

    return sanitized;
  }

  /**
   * Get audit summary for compliance reports
   */
  async getComplianceSummary(
    organizationId: string,
    startDate: Date,
    endDate: Date
  ): Promise<{
    totalEvents: number;
    byCategory: Record<string, number>;
    byStatus: Record<string, number>;
    securityEvents: number;
    dataAccessEvents: number;
  }> {
    const events = await this.query({
      organizationId,
      startDate,
      endDate,
    });

    const byCategory: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    let securityEvents = 0;
    let dataAccessEvents = 0;

    for (const event of events) {
      byCategory[event.category] = (byCategory[event.category] || 0) + 1;
      byStatus[event.status] = (byStatus[event.status] || 0) + 1;

      if (event.category === 'security_event') securityEvents++;
      if (event.category === 'data_access') dataAccessEvents++;
    }

    return {
      totalEvents: events.length,
      byCategory,
      byStatus,
      securityEvents,
      dataAccessEvents,
    };
  }
}

export const auditLogService = new AuditLogService();
