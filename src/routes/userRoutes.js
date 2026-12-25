import { Router } from 'express';
import { adminGetUsers, adminUpdateUser } from '../controllers/userController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';

const router = Router();

router.get('/admin/all', authenticateToken, requireRole('admin', 'super_admin'), adminGetUsers);
router.put('/admin/:id', authenticateToken, requireRole('admin', 'super_admin'), adminUpdateUser);

export default router;
