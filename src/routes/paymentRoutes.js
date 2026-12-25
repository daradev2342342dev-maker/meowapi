import { Router } from 'express';
import * as payments from '../controllers/paymentController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { paymentLimiter } from '../middleware/rateLimiter.js';

const router = Router();
const admin = [authenticateToken, requireRole('admin', 'super_admin')];

router.get(['/', '/methods'], payments.getPaymentMethods);
router.get('/create', payments.describeCheckout);
router.post(['/create', '/cutluy'], paymentLimiter, payments.createPayment);
router.post(['/verify', '/cutluy/verify'], paymentLimiter, payments.verifyPayment);
router.post('/cutluy/webhook', payments.handleCutLuyWebhook);

router.get('/admin/all', ...admin, payments.adminGetPayments);
router.get('/cutluy/usage', ...admin, payments.getCutLuyUsage);
router.get('/cutluy', ...admin, payments.listCutLuyPayments);
router.get(['/cutluy/:paymentId', '/cutluy/status/:paymentId'], ...admin, payments.getCutLuyPayment);

export default router;
