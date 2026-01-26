/**
 * Security Module - All security components exported from here
 */

export * from './encryption.js';
export * from './sanitization.js';
export * from './auth.js';
export * from './rateLimiter.js';
export * from './contentModeration.js';
export * from './auditLog.js';

// Initialize security services
import { rateLimiter } from './rateLimiter.js';
import { auditLogService } from './auditLog.js';

export async function initializeSecurity(): Promise<void> {
  console.log('🔐 Initializing security services...');

  // Initialize rate limiter (Redis connection)
  await rateLimiter.initialize();
  console.log('   ✓ Rate limiter initialized');

  console.log('   ✓ Audit logging enabled');
  console.log('🔐 Security services ready');
}

export async function shutdownSecurity(): Promise<void> {
  console.log('🔐 Shutting down security services...');

  // Flush audit logs
  await auditLogService.flush();
  auditLogService.stopFlushTimer();

  // Close rate limiter
  await rateLimiter.close();

  console.log('🔐 Security services shut down');
}
