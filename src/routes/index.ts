import { Router } from 'express';
import authRoutes from './auth.js';
import aiRoutes from './ai.js';
import organizationsRoutes from './organizations.js';
import projectsRoutes from './projects.js';
import apiKeysRoutes from './apiKeys.js';
import webhooksRoutes from './webhooks.js';
import billingRoutes from './billing.js';
import wikiRoutes from './wiki.js';

const router = Router();

// Mount routes
router.use('/auth', authRoutes);
router.use('/ai', aiRoutes);
router.use('/organizations', organizationsRoutes);
router.use('/projects', projectsRoutes);
router.use('/api-keys', apiKeysRoutes);
router.use('/webhooks', webhooksRoutes);
router.use('/billing', billingRoutes);
router.use('/wiki', wikiRoutes);

export default router;
