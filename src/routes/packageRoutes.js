import { Router } from 'express';
import {
  getPackagesByGame,
  adminCreatePackage,
  adminBatchCreatePackages,
  adminSyncProviderPackages,
  adminUpdatePackage,
  adminBulkStatusUpdate,
  adminBulkPriceUpdate,
  adminDeletePackage
} from '../controllers/packageController.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';

const router = Router();

// Public / Storefront & Admin queries
router.get('/game/:gameId', optionalAuth, getPackagesByGame);

// Admin Management
router.post('/', authenticateToken, requireRole('admin', 'super_admin'), adminCreatePackage);
router.post('/batch', authenticateToken, requireRole('admin', 'super_admin'), adminBatchCreatePackages);
router.post('/sync-provider', authenticateToken, requireRole('admin', 'super_admin'), adminSyncProviderPackages);
router.put('/bulk-status', authenticateToken, requireRole('admin', 'super_admin'), adminBulkStatusUpdate);
router.put('/bulk-price', authenticateToken, requireRole('admin', 'super_admin'), adminBulkPriceUpdate);
router.put('/:id', authenticateToken, requireRole('admin', 'super_admin'), adminUpdatePackage);
router.delete('/:id', authenticateToken, requireRole('admin', 'super_admin'), adminDeletePackage);

export default router;

