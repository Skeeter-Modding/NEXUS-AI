import { Request, Response, NextFunction } from 'express';
import { rateLimiter, RateLimiter, RateLimitConfig } from '../security/rateLimiter.js';
import { auditLogService } from '../security/auditLog.js';
import { ApiResponse, ErrorCode } from '../types/index.js';

/**
 * Rate limiting middleware
 */
export function rateLimit(customConfig?: Partial<RateLimitConfig>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Determine rate limit key
      const key = getRateLimitKey(req);

      // Check rate limit
      const result = await rateLimiter.checkLimit(key, customConfig);

      // Set rate limit headers
      res.set('X-RateLimit-Limit', String(customConfig?.maxRequests || 100));
      res.set('X-RateLimit-Remaining', String(result.remaining));
      res.set('X-RateLimit-Reset', result.resetAt.toISOString());

      if (!result.allowed) {
        // Log rate limit exceeded
        await auditLogService.logSecurityEvent(
          'rate_limit_exceeded',
          req.ip || 'unknown',
          req.user?.id,
          {
            path: req.path,
            method: req.method,
            retryAfter: result.retryAfter,
          }
        );

        res.set('Retry-After', String(result.retryAfter));

        const response: ApiResponse = {
          success: false,
          error: {
            code: ErrorCode.RATE_LIMITED,
            message: 'Too many requests. Please try again later.',
            details: {
              retryAfter: result.retryAfter,
              resetAt: result.resetAt.toISOString(),
            },
          },
        };

        return res.status(429).json(response);
      }

      next();
    } catch (error) {
      console.error('Rate limiter error:', error);
      // On error, allow the request but log it
      next();
    }
  };
}

/**
 * Tier-based rate limiting middleware
 */
export function tierRateLimit() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Determine tier from user/org
      const tier = await getUserTier(req);
      const config = RateLimiter.getTierConfig(tier);

      // Apply rate limit with tier config
      return rateLimit(config)(req, res, next);
    } catch (error) {
      console.error('Tier rate limit error:', error);
      next();
    }
  };
}

/**
 * API endpoint specific rate limiting
 */
export function endpointRateLimit(maxRequests: number, windowMs: number = 60000) {
  return rateLimit({
    maxRequests,
    windowMs,
    keyPrefix: `endpoint:${maxRequests}:`,
  });
}

/**
 * Strict rate limiting for sensitive endpoints
 */
export function strictRateLimit() {
  return rateLimit({
    maxRequests: 5,
    windowMs: 60000, // 5 requests per minute
    keyPrefix: 'strict:',
  });
}

/**
 * Get rate limit key for request
 */
function getRateLimitKey(req: Request): string {
  // Use user ID if authenticated
  if (req.user?.id) {
    return `user:${req.user.id}`;
  }

  // Use API key ID if present
  if (req.apiKey?.id) {
    return `apikey:${req.apiKey.id}`;
  }

  // Fall back to IP address
  return `ip:${req.ip || 'unknown'}`;
}

/**
 * Get user's subscription tier
 */
async function getUserTier(req: Request): Promise<'free' | 'starter' | 'professional' | 'enterprise'> {
  // If we have organization context, check their plan
  const orgId = req.user?.organizationId || req.apiKey?.organizationId;

  if (!orgId) {
    return 'free';
  }

  // In production, this would query the database
  // For now, return based on some heuristic
  // const org = await prisma.organization.findUnique({ where: { id: orgId } });
  // return org?.planTier.toLowerCase() as any || 'free';

  return 'free';
}
