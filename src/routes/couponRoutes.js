import { Router } from 'express';
import { validateCoupon, adminGetCoupons, adminCreateCoupon, adminDeleteCoupon } from '../controllers/couponController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validate } from '../middleware/validate.js';
import { validateCouponSchema } from '../validators/schemas.js';

const router = Router();

router.post('/validate', validate(validateCouponSchema), validateCoupon);
router.get('/admin/all', authenticateToken, requireRole('admin', 'super_admin'), adminGetCoupons);
router.post('/admin', authenticateToken, requireRole('admin', 'super_admin'), adminCreateCoupon);
router.delete('/admin/:id', authenticateToken, requireRole('admin', 'super_admin'), adminDeleteCoupon);

export default router;
