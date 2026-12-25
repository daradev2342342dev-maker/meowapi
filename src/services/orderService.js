import { isStorePackage } from './catalog.js';
import { requireKhqr } from './khqrAvailability.js';
import { randomUUID } from 'node:crypto';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { generateOrderId } from '../utils/orderIdGenerator.js';
import { couponService } from './couponService.js';
import { topupFox } from '../providers/game/topupFox.js';
import { emailService } from './emailService.js';
import { telegramService } from './telegramService.js';
import { logger } from '../utils/logger.js';

async function checkoutPackage(packageId, quantity) {
  let pkg, game;
  if (isUsingLiveSupabase()) {
    const { data, error } = await getSupabase().from('packages')
      .select('*,game:games(id,slug,name,status,deleted_at,logo,banner)').eq('id', packageId).maybeSingle();
    if (error && error.code !== '22P02') {
      throw Object.assign(new Error('Unable to check package availability.'), { statusCode: 503 });
    }
    pkg = data;
    game = data?.game;
  } else {
    pkg = db.packages.find(p => p.id === packageId);
    game = db.games.find(g => g.id === pkg?.game_id);
  }
  if (!isStorePackage(pkg) || !game || game.deleted_at || game.status !== 'active') {
    throw Object.assign(new Error('Package unavailable. Refresh and choose another package.'), {statusCode:409});
  }

  const isDigitalCode = pkg.stock_type === 'digital_code' || pkg.stock_type === 'voucher';

  if (isDigitalCode && !isUsingLiveSupabase()) {
    const count = db.stock_items.filter(s => s.package_id === packageId && s.status === 'available').length;
    if (count < quantity) throw Object.assign(new Error('This package is out of stock'), { statusCode: 409 });
  } else if (isDigitalCode) {
    const { count, error } = await getSupabase().from('stock_items').select('id', { count: 'exact', head: true })
      .eq('package_id', packageId).eq('status', 'available');
    if (error) throw error;
    if (count < quantity) throw Object.assign(new Error('This package is out of stock'), { statusCode: 409 });
  }
  return { pkg, game, isDigitalCode };
}

export const orderService = {
  async checkAvailability(packageId) {
    try {
      const { pkg, game, isDigitalCode } = await checkoutPackage(packageId, 1);
      if (!isDigitalCode) await topupFox.requireFunds(game.slug, pkg.provider_product_code);
      return { available: true };
    } catch (error) {
      if (error.statusCode === 409) return { available: false, message: error.message };
      throw error;
    }
  },


  /**
   * Create new verified order
   * Strictly calculates price from DB, never trusting client numbers
   */
  async createOrder(orderData, clientMeta = {}) {
    const {
      packageId,
      quantity = 1,
      playerId,
      serverId,
      username,
      customerName,
      customerEmail,
      customerPhone,
      couponCode,
      paymentMethod = 'cutluy',
      userId = null
    } = orderData;

    if (paymentMethod !== 'wallet' || !userId) await requireKhqr();

    logger.info('Processing order creation request', {
      packageId,
      customerEmail,
      paymentMethod,
      playerId,
      username
    });

    const { pkg, game, isDigitalCode } = await checkoutPackage(packageId, quantity);
    if (orderData.expectedPrice != null && Number(pkg.price) !== orderData.expectedPrice) {
      throw Object.assign(new Error('The selling price changed. Refresh to review it before paying.'), {statusCode:409});
    }

    // 1b. Enforce in-game nickname verification for direct top-up products
    let verifiedInGameName = username ? String(username).trim() : '';
    const cleanPlayerId = String(playerId || '').trim();
    if (!isDigitalCode) {
      verifiedInGameName = await topupFox.verifyPackage(game?.slug, pkg.provider_product_code, cleanPlayerId, serverId, quantity);
    }

    // 2. Validate price and calculate subtotal
    const realPrice = Number(pkg.price);
    const orderQty = Math.max(1, parseInt(quantity, 10));
    const subtotal = Math.round(realPrice * orderQty * 100) / 100;

    // 3. Validate coupon if provided
    let discount = 0;
    let appliedCoupon = null;
    if (couponCode) {
      const couponCheck = await couponService.validateCoupon(couponCode, subtotal, customerEmail);
      if (couponCheck.valid) {
        discount = couponCheck.discount;
        appliedCoupon = couponCheck.coupon;
      }
    }

    // 4. Calculate total & payment fee
    const paymentFee = 0.00; // Zero surcharge for customer
    const total = Math.max(0, Math.round((subtotal - discount + paymentFee) * 100) / 100);

    // 5. Generate unique Order ID: DAT-YYYYMMDD-RANDOM
    const orderId = generateOrderId();

    const newOrder = {
      id: randomUUID(),
      order_id: orderId,
      user_id: userId || null,
      game_id: pkg.game_id,
      game_slug: game ? game.slug : null,
      product_id: pkg.product_id || null,
      package_id: pkg.id,
      game_name: game ? game.name : 'Game Top-Up',
      package_name: pkg.name,
      sku: pkg.sku || null,
      provider_product_code: pkg.provider_product_code || pkg.product_code || null,
      quantity: orderQty,
      player_id: cleanPlayerId,
      server_id: serverId || '',
      username: verifiedInGameName,
      customer_name: customerName || 'Customer',
      customer_email: customerEmail || 'genzoffical@gmail.com',
      customer_phone: customerPhone || '',
      subtotal: subtotal,
      discount: discount,
      coupon_code: appliedCoupon ? appliedCoupon.code : null,
      payment_fee: paymentFee,
      total: total,
      currency: pkg.currency || 'USD',
      payment_method: paymentMethod === 'wallet' && userId ? 'wallet' : 'cutluy',
      payment_transaction_id: null,
      delivery_status: 'pending',
      order_status: 'pending',
      delivered_items: [],
      delivery_notes: null,
      admin_notes: null,
      ip_address: clientMeta.ip || null,
      user_agent: clientMeta.userAgent || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    // Snapshot game artwork with the order so images keep working in every
    // dashboard even when the games catalog is not loaded. (Fallback store only.)
    if (!isUsingLiveSupabase() && game) {
      newOrder.game_logo = game.logo || null;
      newOrder.game_banner = game.banner || null;
    }

    let createdOrder = newOrder;
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('orders').insert(newOrder).select().single();
      if (error) {
        logger.error('Failed to insert order into Supabase', { error: error.message });
        throw new Error(`Order creation failed: ${error.message}`);
      }
      createdOrder = data;
    } else {
      db.orders.unshift(newOrder);
    }

    logger.info('Order successfully created', { orderId: createdOrder.order_id, total: createdOrder.total });

    // Send confirmation receipt to user Gmail and Telegram Alert to Admin
    try {
      emailService.sendOrderConfirmation(createdOrder).catch(e => logger.warn('Email send background notice:', e?.message));
    } catch (err) {
      logger.warn('Could not dispatch order confirmation email:', err?.message);
    }

    try {
      telegramService.sendOrderNotification(createdOrder);
    } catch (err) {
      logger.warn('Could not dispatch Telegram order notification:', err?.message);
    }

    return createdOrder;
  },

  // A pending order can outlive the balance check at checkout.
  async requireDeliveryFunds(order, admin = false) {
    const pkg = isUsingLiveSupabase()
      ? (await getSupabase().from('packages').select('stock_type').eq('id', order.package_id).single()).data
      : db.packages.find(p => p.id === order.package_id);
    if (!pkg) throw Object.assign(new Error('Package unavailable.'), { statusCode: 409 });
    if (!['digital_code', 'voucher'].includes(pkg.stock_type)) {
      await topupFox.requireFunds(order.game_slug, order.provider_product_code, undefined, admin);
    }
  },

  async getOrder(orderId) {
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data } = await supabase.from('orders').select('*,game:games(logo,banner)').eq('order_id', orderId).single();
      return data;
    }
    return db.orders.find(o => o.order_id === orderId) || null;
  },

  /**
   * Track order by Order ID + optional Email verification for privacy
   */
  async trackOrder(orderId, email = null) {
    const order = await this.getOrder(orderId);
    if (!order) return null;

    if (email && order.customer_email.toLowerCase() !== email.toLowerCase().trim()) {
      return null;
    }

    return order;
  }
};
