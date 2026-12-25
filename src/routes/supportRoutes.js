import { Router } from 'express';
import { createTicket, getUserTickets, adminGetTickets, adminReplyTicket } from '../controllers/supportController.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';

const router = Router();

router.post('/', optionalAuth, createTicket);
router.get('/my-tickets', authenticateToken, getUserTickets);
router.get('/admin/all', authenticateToken, requireRole('admin', 'super_admin', 'staff'), adminGetTickets);
router.post('/admin/:id/reply', authenticateToken, requireRole('admin', 'super_admin', 'staff'), adminReplyTicket);

export default router;
