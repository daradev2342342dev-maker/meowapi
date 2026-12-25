import { Router } from 'express';
import {
  describeCheckout,
  createOrder,
  getOrderById,
  getOrderStatus,
  trackOrder,
  getUserOrders,
  adminGetOrders,
  adminUpdateOrderStatus,
  adminRetryDelivery
} from '../controllers/orderController.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validate } from '../middleware/validate.js';
import { createOrderSchema } from '../validators/schemas.js';

const router = Router();

// Public / Guest / Customer Checkout
router.get('/', describeCheckout);
router.post('/', optionalAuth, validate(createOrderSchema), createOrder);
router.get('/track/:orderId', trackOrder);
router.get('/detail/:orderId', optionalAuth, getOrderById);
router.get('/status/:orderId', getOrderStatus);
router.get('/:orderId/status', getOrderStatus);

// Authenticated user orders
router.get('/my-orders', authenticateToken, getUserOrders);

// Admin Order Management
router.get('/admin/all', authenticateToken, requireRole('admin', 'super_admin', 'staff'), adminGetOrders);
router.put('/admin/:orderId/status', authenticateToken, requireRole('admin', 'super_admin', 'staff'), adminUpdateOrderStatus);
router.post('/admin/:orderId/retry-delivery', authenticateToken, requireRole('admin', 'super_admin'), adminRetryDelivery);

export default router;
