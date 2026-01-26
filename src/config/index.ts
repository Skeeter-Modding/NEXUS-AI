import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

// Load environment variables
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

// Environment validation schema
const envSchema = z.object({
  // Application
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.string().transform(Number).default('3000'),
  API_VERSION: z.string().default('v1'),
  APP_NAME: z.string().default('NexusAI'),
  APP_URL: z.string().url().default('http://localhost:3000'),

  // Security
  JWT_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY: z.string().default('7d'),
  ENCRYPTION_KEY: z.string().length(32),
  ENCRYPTION_IV: z.string().length(16),

  // Database
  DATABASE_URL: z.string(),
  DATABASE_POOL_MIN: z.string().transform(Number).default('2'),
  DATABASE_POOL_MAX: z.string().transform(Number).default('10'),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_TLS: z.string().transform(v => v === 'true').default('false'),

  // AI Providers
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  COHERE_API_KEY: z.string().optional(),
  HUGGINGFACE_API_KEY: z.string().optional(),

  // AI Settings
  DEFAULT_AI_PROVIDER: z.string().default('openai'),
  DEFAULT_AI_MODEL: z.string().default('gpt-4-turbo-preview'),
  AI_REQUEST_TIMEOUT: z.string().transform(Number).default('120000'),
  AI_MAX_RETRIES: z.string().transform(Number).default('3'),

  // Stripe
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string().optional(),

  // Email
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().transform(Number).default('587'),
  SMTP_SECURE: z.string().transform(v => v === 'true').default('false'),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().email().optional(),

  // Storage
  STORAGE_TYPE: z.enum(['local', 's3', 'gcs']).default('local'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: z.string().transform(Number).default('60000'),
  RATE_LIMIT_MAX_REQUESTS: z.string().transform(Number).default('100'),

  // Logging
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  LOG_FORMAT: z.enum(['json', 'pretty']).default('json'),
  LOG_FILE_PATH: z.string().default('./logs'),

  // Security Settings
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  BCRYPT_ROUNDS: z.string().transform(Number).default('12'),

  // Feature Flags
  ENABLE_SIGNUP: z.string().transform(v => v === 'true').default('true'),
  ENABLE_2FA: z.string().transform(v => v === 'true').default('true'),
  ENABLE_AUDIT_LOG: z.string().transform(v => v === 'true').default('true'),
  ENABLE_CONTENT_MODERATION: z.string().transform(v => v === 'true').default('true'),

  // Webhook
  WEBHOOK_SECRET: z.string().optional(),
  WEBHOOK_TIMEOUT_MS: z.string().transform(Number).default('30000'),
  WEBHOOK_MAX_RETRIES: z.string().transform(Number).default('5'),

  // Admin
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_DEFAULT_PASSWORD: z.string().optional(),

  // Monitoring
  SENTRY_DSN: z.string().optional(),
  PROMETHEUS_ENABLED: z.string().transform(v => v === 'true').default('false'),
});

// Parse and validate environment
const parseEnv = () => {
  try {
    return envSchema.parse(process.env);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const missing = error.errors.map(e => `${e.path.join('.')}: ${e.message}`);
      console.error('❌ Environment validation failed:');
      missing.forEach(m => console.error(`   - ${m}`));
      process.exit(1);
    }
    throw error;
  }
};

const env = parseEnv();

// Export structured configuration
export const config = {
  app: {
    name: env.APP_NAME,
    url: env.APP_URL,
    port: env.PORT,
    apiVersion: env.API_VERSION,
    env: env.NODE_ENV,
    isDevelopment: env.NODE_ENV === 'development',
    isProduction: env.NODE_ENV === 'production',
    isTest: env.NODE_ENV === 'test',
  },

  security: {
    jwt: {
      secret: env.JWT_SECRET,
      refreshSecret: env.JWT_REFRESH_SECRET,
      expiry: env.JWT_EXPIRY,
      refreshExpiry: env.JWT_REFRESH_EXPIRY,
    },
    encryption: {
      key: env.ENCRYPTION_KEY,
      iv: env.ENCRYPTION_IV,
    },
    bcryptRounds: env.BCRYPT_ROUNDS,
    corsOrigins: env.CORS_ORIGINS.split(',').map(s => s.trim()),
  },

  database: {
    url: env.DATABASE_URL,
    poolMin: env.DATABASE_POOL_MIN,
    poolMax: env.DATABASE_POOL_MAX,
  },

  redis: {
    url: env.REDIS_URL,
    password: env.REDIS_PASSWORD,
    tls: env.REDIS_TLS,
  },

  ai: {
    providers: {
      openai: {
        apiKey: env.OPENAI_API_KEY,
        enabled: !!env.OPENAI_API_KEY,
      },
      anthropic: {
        apiKey: env.ANTHROPIC_API_KEY,
        enabled: !!env.ANTHROPIC_API_KEY,
      },
      cohere: {
        apiKey: env.COHERE_API_KEY,
        enabled: !!env.COHERE_API_KEY,
      },
      huggingface: {
        apiKey: env.HUGGINGFACE_API_KEY,
        enabled: !!env.HUGGINGFACE_API_KEY,
      },
    },
    defaultProvider: env.DEFAULT_AI_PROVIDER,
    defaultModel: env.DEFAULT_AI_MODEL,
    requestTimeout: env.AI_REQUEST_TIMEOUT,
    maxRetries: env.AI_MAX_RETRIES,
  },

  stripe: {
    secretKey: env.STRIPE_SECRET_KEY,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY,
    enabled: !!env.STRIPE_SECRET_KEY,
  },

  email: {
    smtp: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
    },
    from: env.EMAIL_FROM,
    enabled: !!env.SMTP_HOST,
  },

  storage: {
    type: env.STORAGE_TYPE,
    s3: {
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      accessKey: env.S3_ACCESS_KEY,
      secretKey: env.S3_SECRET_KEY,
      endpoint: env.S3_ENDPOINT,
    },
  },

  rateLimit: {
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    maxRequests: env.RATE_LIMIT_MAX_REQUESTS,
  },

  logging: {
    level: env.LOG_LEVEL,
    format: env.LOG_FORMAT,
    filePath: env.LOG_FILE_PATH,
  },

  features: {
    enableSignup: env.ENABLE_SIGNUP,
    enable2FA: env.ENABLE_2FA,
    enableAuditLog: env.ENABLE_AUDIT_LOG,
    enableContentModeration: env.ENABLE_CONTENT_MODERATION,
  },

  webhook: {
    secret: env.WEBHOOK_SECRET,
    timeoutMs: env.WEBHOOK_TIMEOUT_MS,
    maxRetries: env.WEBHOOK_MAX_RETRIES,
  },

  admin: {
    email: env.ADMIN_EMAIL,
    defaultPassword: env.ADMIN_DEFAULT_PASSWORD,
  },

  monitoring: {
    sentryDsn: env.SENTRY_DSN,
    prometheusEnabled: env.PROMETHEUS_ENABLED,
  },
} as const;

export type Config = typeof config;
export default config;
