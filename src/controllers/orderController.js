import { orderService } from '../services/orderService.js';
import { deliveryService } from '../services/deliveryService.js';
import { auditService } from '../services/auditService.js';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';

export const describeCheckout = async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const { packageId } = req.query;
  if (packageId === undefined) {
    return res.json({ success: true, data: {
      method: 'POST', path: '/api/orders', availability: 'GET /api/orders?packageId=<packageId>',
      myOrders: 'GET /api/orders/my-orders (requires sign-in)',
      message: 'Select a package in the store to order. This page does not create an order.'
    } });
  }
  if (typeof packageId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(packageId)) {
    return res.status(400).json({ success: false, message: 'Invalid package ID.' });
  }
  try {
    return res.json({ success: true, data: await orderService.checkAvailability(packageId) });
  } catch (error) {
    next(error);
  }
};

export const createOrder = async (req, res, next) => {
  try {
    const clientMeta = {
      ip: req.ip || req.connection.remoteAddress,
      userAgent: req.headers['user-agent']
    };

    const orderData = {
      ...req.body,
      userId: req.user ? req.user.id : null
    };

    const order = await orderService.createOrder(orderData, clientMeta);

    return res.status(201).json({
      success: true,
      message: 'Order created successfully',
      data: { order },
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const getOrderById = async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const order = await orderService.getOrder(orderId);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found',
        data: null,
        error: 'ORDER_NOT_FOUND'
      });
    }

    // IDOR Protection: If order belongs to an authenticated user, only the owner or an admin can view the full order
    if (req.user && order.user_id && order.user_id !== req.user.id && req.user.role !== 'admin' && req.user.role !== 'super_admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not authorized to view this order.',
        data: null,
        error: 'FORBIDDEN_IDOR'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Order fetched',
      data: { order },
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const getOrderStatus = async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const order = await orderService.getOrder(orderId);

    if (!order) {
      return res.status(404).json({
        success: false,
        status: 'not_found',
        message: 'Order not found'
      });
    }

    const currentStatus = order.payment_transaction_id || ['completed','paid'].includes(order.order_status) ? 'paid' : order.order_status;

    return res.status(200).json({
      success: true,
      status: currentStatus,
      isPaid: currentStatus === 'paid',
      order_id: orderId,
      delivery_status: order.delivery_status
    });
  } catch (error) {
    next(error);
  }
};

export const trackOrder = async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const { email } = req.query;

    const order = await orderService.trackOrder(orderId, email);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'No matching order found. Please check your Order ID and Email.',
        data: null,
        error: 'ORDER_NOT_FOUND'
      });
    }

    // Return sanitized public tracking data
    const trackingInfo = {
      order_id: order.order_id,
      game_name: order.game_name,
      game_logo: order.game?.logo || order.game_logo,
      game_banner: order.game?.banner || order.game_banner,
      package_name: order.package_name,
      quantity: order.quantity,
      player_id: order.player_id,
      server_id: order.server_id,
      customer_email: order.customer_email.replace(/(.{2})(.*)(?=@)/, (_, a, b) => a + '*'.repeat(b.length)),
      total: order.total,
      currency: order.currency,
      payment_method: order.payment_method,
      order_status: order.order_status,
      delivery_status: order.delivery_status,
      delivery_notes: order.delivery_notes,
      delivered_items: order.order_status === 'completed' ? order.delivered_items : [],
      created_at: order.created_at,
      updated_at: order.updated_at
    };

    return res.status(200).json({
      success: true,
      message: 'Order tracking found',
      data: { order: trackingInfo },
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const getUserOrders = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('orders')
        .select('*,game:games(logo,banner)')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return res.status(200).json({ success: true, data: { orders: data } });
    }

    const orders = db.orders
      .filter(o => o.user_id === userId || o.customer_email === req.user.email)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    return res.status(200).json({ success: true, data: { orders } });
  } catch (error) {
    next(error);
  }
};

export const adminGetOrders = async (req, res, next) => {
  try {
    const { status, search, page = 1, limit = 50 } = req.query;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      let query = supabase.from('orders').select('*,game:games(logo,banner)', { count: 'exact' });

      if (status && status !== 'all') {
        query = query.eq('order_status', status);
      }
      if (search) {
        query = query.or(`order_id.ilike.%${search}%,customer_email.ilike.%${search}%,player_id.ilike.%${search}%`);
      }

      query = query.order('created_at', { ascending: false });
      const from = (parseInt(page) - 1) * parseInt(limit);
      const to = from + parseInt(limit) - 1;
      query = query.range(from, to);

      const { data, error, count } = await query;
      if (error) throw error;
      return res.status(200).json({ success: true, data: { orders: data, total: count } });
    }

    let orders = [...db.orders];
    if (status && status !== 'all') {
      orders = orders.filter(o => o.order_status === status);
    }
    if (search) {
      const q = search.toLowerCase();
      orders = orders.filter(
        o => o.order_id.toLowerCase().includes(q) ||
             o.customer_email.toLowerCase().includes(q) ||
             (o.player_id && o.player_id.toLowerCase().includes(q))
      );
    }

    orders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return res.status(200).json({ success: true, data: { orders, total: orders.length } });
  } catch (error) {
    next(error);
  }
};

export const adminUpdateOrderStatus = async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const { order_status, delivery_status, admin_notes } = req.body;
    const order = await orderService.getOrder(orderId);

    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const oldValue = {
      order_status: order.order_status,
      delivery_status: order.delivery_status,
      admin_notes: order.admin_notes
    };

    const updates = {
      order_status: order_status || order.order_status,
      delivery_status: delivery_status || order.delivery_status,
      admin_notes: admin_notes !== undefined ? admin_notes : order.admin_notes,
      updated_at: new Date().toISOString()
    };

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      await supabase.from('orders').update(updates).eq('order_id', orderId);
    } else {
      Object.assign(order, updates);
    }

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'update_order_status',
      entity: 'order',
      entityId: orderId,
      oldValue,
      newValue: updates
    });

    return res.status(200).json({ success: true, message: 'Order updated successfully', data: { order } });
  } catch (error) {
    next(error);
  }
};

export const adminRetryDelivery = async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const order = await orderService.getOrder(orderId);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    if (!order.payment_transaction_id || !['paid','processing'].includes(order.order_status)) {
      return res.status(409).json({ success: false, message: 'Only paid, undelivered orders can be retried' });
    }
    if (!order.delivered_items?.length) await orderService.requireDeliveryFunds(order, true);
    const result = await deliveryService.processDelivery(order);

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'retry_delivery',
      entity: 'order',
      entityId: orderId,
      newValue: result
    });

    return res.status(result.success ? 200 : 409).json({ success: result.success, message: result.success ? 'Delivery dispatch executed' : 'Review the existing provider order before retrying.', data: result });
  } catch (error) {
    next(error);
  }
};
