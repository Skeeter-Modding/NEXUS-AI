import { Redis } from 'ioredis';
import { config } from '../config/index.js';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
  retryAfter?: number;
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
}

/**
 * Distributed rate limiter using Redis sliding window algorithm
 */
export class RateLimiter {
  private redis: Redis | null = null;
  private localCache: Map<string, { count: number; resetAt: number }> = new Map();
  private readonly defaultConfig: RateLimitConfig;

  constructor() {
    this.defaultConfig = {
      windowMs: config.rateLimit.windowMs,
      maxRequests: config.rateLimit.maxRequests,
      keyPrefix: 'ratelimit:',
    };
  }

  /**
   * Initialize Redis connection
   */
  async initialize(): Promise<void> {
    try {
      this.redis = new Redis(config.redis.url, {
        password: config.redis.password || undefined,
        tls: config.redis.tls ? {} : undefined,
        maxRetriesPerRequest: 3,
        retryStrategy: (times) => {
          if (times > 3) return null;
          return Math.min(times * 100, 3000);
        },
      });

      this.redis.on('error', (err) => {
        console.error('Redis rate limiter error:', err);
        this.redis = null;
      });
    } catch (error) {
      console.warn('Redis unavailable, falling back to local rate limiting');
      this.redis = null;
    }
  }

  /**
   * Check rate limit for a key
   */
  async checkLimit(
    key: string,
    customConfig?: Partial<RateLimitConfig>
  ): Promise<RateLimitResult> {
    const cfg = { ...this.defaultConfig, ...customConfig };
    const fullKey = `${cfg.keyPrefix}${key}`;

    if (this.redis) {
      return this.checkRedisLimit(fullKey, cfg);
    }

    return this.checkLocalLimit(fullKey, cfg);
  }

  /**
   * Check limit using Redis (distributed)
   */
  private async checkRedisLimit(
    key: string,
    config: RateLimitConfig
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const windowStart = now - config.windowMs;

    try {
      // Use Redis transaction for atomic operations
      const multi = this.redis!.multi();

      // Remove old entries outside the window
      multi.zremrangebyscore(key, 0, windowStart);

      // Add current request
      multi.zadd(key, now.toString(), `${now}-${Math.random()}`);

      // Count requests in window
      multi.zcard(key);

      // Set expiry
      multi.pexpire(key, config.windowMs);

      const results = await multi.exec();

      if (!results) {
        throw new Error('Redis transaction failed');
      }

      const count = results[2][1] as number;
      const resetAt = new Date(now + config.windowMs);

      if (count > config.maxRequests) {
        // Remove the request we just added since it's denied
        await this.redis!.zremrangebyscore(key, now, now);

        return {
          allowed: false,
          remaining: 0,
          resetAt,
          retryAfter: Math.ceil(config.windowMs / 1000),
        };
      }

      return {
        allowed: true,
        remaining: config.maxRequests - count,
        resetAt,
      };
    } catch (error) {
      console.error('Redis rate limit error:', error);
      // Fall back to allowing the request
      return {
        allowed: true,
        remaining: config.maxRequests,
        resetAt: new Date(now + config.windowMs),
      };
    }
  }

  /**
   * Check limit using local memory (single instance)
   */
  private checkLocalLimit(
    key: string,
    config: RateLimitConfig
  ): RateLimitResult {
    const now = Date.now();
    const entry = this.localCache.get(key);

    // Clean up old entries periodically
    if (Math.random() < 0.01) {
      this.cleanupLocalCache();
    }

    if (!entry || entry.resetAt <= now) {
      // Start new window
      this.localCache.set(key, {
        count: 1,
        resetAt: now + config.windowMs,
      });

      return {
        allowed: true,
        remaining: config.maxRequests - 1,
        resetAt: new Date(now + config.windowMs),
      };
    }

    if (entry.count >= config.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        resetAt: new Date(entry.resetAt),
        retryAfter: Math.ceil((entry.resetAt - now) / 1000),
      };
    }

    entry.count++;

    return {
      allowed: true,
      remaining: config.maxRequests - entry.count,
      resetAt: new Date(entry.resetAt),
    };
  }

  /**
   * Clean up expired entries from local cache
   */
  private cleanupLocalCache(): void {
    const now = Date.now();
    for (const [key, entry] of this.localCache.entries()) {
      if (entry.resetAt <= now) {
        this.localCache.delete(key);
      }
    }
  }

  /**
   * Reset rate limit for a key
   */
  async resetLimit(key: string): Promise<void> {
    const fullKey = `${this.defaultConfig.keyPrefix}${key}`;

    if (this.redis) {
      await this.redis.del(fullKey);
    }

    this.localCache.delete(fullKey);
  }

  /**
   * Get current usage for a key
   */
  async getUsage(key: string): Promise<{ count: number; resetAt: Date } | null> {
    const fullKey = `${this.defaultConfig.keyPrefix}${key}`;

    if (this.redis) {
      const count = await this.redis.zcard(fullKey);
      const ttl = await this.redis.pttl(fullKey);

      if (ttl <= 0) return null;

      return {
        count,
        resetAt: new Date(Date.now() + ttl),
      };
    }

    const entry = this.localCache.get(fullKey);
    if (!entry || entry.resetAt <= Date.now()) {
      return null;
    }

    return {
      count: entry.count,
      resetAt: new Date(entry.resetAt),
    };
  }

  /**
   * Create rate limit configurations for different tiers
   */
  static getTierConfig(tier: 'free' | 'starter' | 'professional' | 'enterprise'): RateLimitConfig {
    const configs: Record<string, RateLimitConfig> = {
      free: {
        windowMs: 60000, // 1 minute
        maxRequests: 10,
        keyPrefix: 'ratelimit:free:',
      },
      starter: {
        windowMs: 60000,
        maxRequests: 60,
        keyPrefix: 'ratelimit:starter:',
      },
      professional: {
        windowMs: 60000,
        maxRequests: 300,
        keyPrefix: 'ratelimit:pro:',
      },
      enterprise: {
        windowMs: 60000,
        maxRequests: 1000,
        keyPrefix: 'ratelimit:enterprise:',
      },
    };

    return configs[tier] || configs.free;
  }

  /**
   * Close Redis connection
   */
  async close(): Promise<void> {
    if (this.redis) {
      await this.redis.quit();
      this.redis = null;
    }
  }
}

export const rateLimiter = new RateLimiter();
