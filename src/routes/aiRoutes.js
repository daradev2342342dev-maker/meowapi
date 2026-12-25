import { Router } from 'express';
import {
  generateGameInfo,
  generateImage,
  oneClickCreateGame,
  processAdminChat,
  getLiveAnalytics,
  createSmartCoupon,
  getSystemDiagnostics,
  processCustomerChat
} from '../controllers/aiController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';

const router = Router();

// 1. Public Customer Storefront AI Chat (No login required)
router.post('/customer-chat', processCustomerChat);
router.post('/ask', processCustomerChat);

// 2. Protected Admin AI Studio Operations (Requires admin token)
router.post('/generate-game', authenticateToken, requireRole('admin', 'super_admin', 'staff'), generateGameInfo);
router.post('/generate-image', authenticateToken, requireRole('admin', 'super_admin', 'staff'), generateImage);
router.post('/one-click-create', authenticateToken, requireRole('admin', 'super_admin', 'staff'), oneClickCreateGame);
router.post('/chat', authenticateToken, requireRole('admin', 'super_admin', 'staff'), processAdminChat);
router.get('/analytics', authenticateToken, requireRole('admin', 'super_admin', 'staff'), getLiveAnalytics);
router.post('/generate-coupon', authenticateToken, requireRole('admin', 'super_admin', 'staff'), createSmartCoupon);
router.get('/diagnostics', authenticateToken, requireRole('admin', 'super_admin', 'staff'), getSystemDiagnostics);

export default router;
