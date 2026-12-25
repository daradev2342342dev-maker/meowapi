import { Router } from 'express';
import {
  getDashboardStats,
  getActivityLogs,
  getSettings,
  updateSettings,
  backupDatabase,
  testTelegramConnection
} from '../controllers/adminController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';

const router = Router();

router.use(authenticateToken, requireRole('admin', 'super_admin', 'staff'));

router.get('/dashboard', getDashboardStats);
router.get('/activity-logs', requireRole('super_admin', 'admin'), getActivityLogs);
router.get('/settings', requireRole('super_admin', 'admin'), getSettings);
router.post('/settings', requireRole('super_admin', 'admin'), updateSettings);
router.post('/telegram/test', requireRole('super_admin', 'admin'), testTelegramConnection);
router.post('/backup', requireRole('super_admin', 'admin'), backupDatabase);

export default router;
