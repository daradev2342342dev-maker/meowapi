import { Router } from 'express';
import { getUserNotifications, markAsRead } from '../controllers/notificationController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

router.get('/', authenticateToken, getUserNotifications);
router.put('/:id/read', authenticateToken, markAsRead);

export default router;
