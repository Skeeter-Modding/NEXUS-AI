import { createApp } from './app.js';
import { config } from './config/index.js';
import { connectDatabase, disconnectDatabase } from './database/client.js';
import { initializeSecurity, shutdownSecurity } from './security/index.js';

/**
 * Nexus AI Platform - Main Entry Point
 */
async function main() {
  console.log(`
  ╔═══════════════════════════════════════════════════════════╗
  ║                                                           ║
  ║     ███╗   ██╗███████╗██╗  ██╗██╗   ██╗███████╗          ║
  ║     ████╗  ██║██╔════╝╚██╗██╔╝██║   ██║██╔════╝          ║
  ║     ██╔██╗ ██║█████╗   ╚███╔╝ ██║   ██║███████╗          ║
  ║     ██║╚██╗██║██╔══╝   ██╔██╗ ██║   ██║╚════██║          ║
  ║     ██║ ╚████║███████╗██╔╝ ██╗╚██████╔╝███████║          ║
  ║     ╚═╝  ╚═══╝╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚══════╝          ║
  ║                                                           ║
  ║              Enterprise AI Platform v1.0.0                ║
  ║                                                           ║
  ╚═══════════════════════════════════════════════════════════╝
  `);

  try {
    console.log('🚀 Starting Nexus AI Platform...\n');

    // Initialize database
    await connectDatabase();

    // Initialize security services
    await initializeSecurity();

    // Create Express app
    const app = createApp();

    // Start server
    const server = app.listen(config.app.port, () => {
      console.log(`
  ════════════════════════════════════════════════════════════
    ✅ Server running on ${config.app.url}
    📚 API Documentation: ${config.app.url}/docs
    🔧 Environment: ${config.app.env}
  ════════════════════════════════════════════════════════════
      `);
    });

    // Graceful shutdown
    const shutdown = async (signal: string) => {
      console.log(`\n⚠️  Received ${signal}. Starting graceful shutdown...`);

      // Stop accepting new connections
      server.close(async () => {
        console.log('   ✓ HTTP server closed');

        try {
          // Shutdown services
          await shutdownSecurity();
          await disconnectDatabase();
          console.log('   ✓ Database connection closed');

          console.log('✅ Graceful shutdown complete');
          process.exit(0);
        } catch (error) {
          console.error('❌ Error during shutdown:', error);
          process.exit(1);
        }
      });

      // Force exit after 30 seconds
      setTimeout(() => {
        console.error('❌ Forced shutdown after timeout');
        process.exit(1);
      }, 30000);
    };

    // Handle shutdown signals
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    // Handle uncaught errors
    process.on('uncaughtException', (error) => {
      console.error('❌ Uncaught Exception:', error);
      shutdown('uncaughtException');
    });

    process.on('unhandledRejection', (reason, promise) => {
      console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Start the application
main();
