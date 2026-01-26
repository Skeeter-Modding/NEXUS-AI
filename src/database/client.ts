import { PrismaClient } from '@prisma/client';
import { config } from '../config/index.js';

// Extend PrismaClient with soft delete functionality
const prismaClientSingleton = () => {
  const client = new PrismaClient({
    log: config.app.isDevelopment
      ? ['query', 'info', 'warn', 'error']
      : ['error'],
    errorFormat: 'pretty',
  });

  // Add middleware for soft deletes
  client.$use(async (params, next) => {
    // Soft delete for findMany
    if (params.action === 'findMany' || params.action === 'findFirst') {
      if (!params.args) params.args = {};
      if (!params.args.where) params.args.where = {};

      // Check if model has deletedAt field (soft delete enabled)
      const softDeleteModels = ['User', 'Organization', 'Document'];
      if (softDeleteModels.includes(params.model || '')) {
        if (params.args.where.deletedAt === undefined) {
          params.args.where.deletedAt = null;
        }
      }
    }

    // Convert delete to soft delete
    if (params.action === 'delete') {
      const softDeleteModels = ['User', 'Organization', 'Document'];
      if (softDeleteModels.includes(params.model || '')) {
        params.action = 'update';
        params.args.data = { deletedAt: new Date() };
      }
    }

    // Convert deleteMany to soft delete
    if (params.action === 'deleteMany') {
      const softDeleteModels = ['User', 'Organization', 'Document'];
      if (softDeleteModels.includes(params.model || '')) {
        params.action = 'updateMany';
        if (!params.args) params.args = {};
        params.args.data = { deletedAt: new Date() };
      }
    }

    return next(params);
  });

  return client;
};

declare const globalThis: {
  prismaGlobal: ReturnType<typeof prismaClientSingleton>;
} & typeof global;

// Prevent multiple instances in development
export const prisma = globalThis.prismaGlobal ?? prismaClientSingleton();

if (config.app.isDevelopment) {
  globalThis.prismaGlobal = prisma;
}

// Database health check
export async function checkDatabaseHealth(): Promise<{
  healthy: boolean;
  latencyMs: number;
  error?: string;
}> {
  const start = Date.now();

  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      healthy: true,
      latencyMs: Date.now() - start,
    };
  } catch (error) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

// Graceful shutdown
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}

// Connection test
export async function connectDatabase(): Promise<void> {
  console.log('🗄️  Connecting to database...');
  await prisma.$connect();
  const health = await checkDatabaseHealth();
  if (health.healthy) {
    console.log(`   ✓ Database connected (${health.latencyMs}ms)`);
  } else {
    throw new Error(`Database connection failed: ${health.error}`);
  }
}
