import { paymentLimiter } from '../middleware/rateLimiter.js';
import { Router } from 'express';
import { walletController } from '../controllers/walletController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/rbac.js';

const router = Router();

// User Wallet Routes (Authenticated)
router.get('/balance', authenticateToken, walletController.getBalance);
router.post('/deposit', authenticateToken, paymentLimiter, walletController.createDeposit);
router.post('/deposit/confirm', authenticateToken, paymentLimiter, walletController.confirmDeposit);
router.post('/pay', authenticateToken, walletController.payWithWallet);

// Admin Balance Adjustments
router.post('/admin/adjust', authenticateToken, requireAdmin, walletController.adminAdjustBalance);

export default router;
