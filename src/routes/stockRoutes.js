import { Router } from 'express';
import { adminGetStock, adminAddStock, adminDeleteStock } from '../controllers/stockController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';

const router = Router();

router.get('/admin/all', authenticateToken, requireRole('admin', 'super_admin'), adminGetStock);
router.post('/admin/add', authenticateToken, requireRole('admin', 'super_admin'), adminAddStock);
router.delete('/admin/:id', authenticateToken, requireRole('admin', 'super_admin'), adminDeleteStock);

export default router;
