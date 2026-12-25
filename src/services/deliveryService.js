import { db, getSupabase, isUsingLiveSupabase, persistFallbackStore } from '../config/supabase.js';
import { stockService } from './stockService.js';
import { topupFox } from '../providers/game/topupFox.js';
import { emailService } from './emailService.js';
import { telegramService } from './telegramService.js';
import { logger } from '../utils/logger.js';

// Only one worker can claim a paid order or finalize a queued delivery.
async function transition(order, expected, patch) {
  const changes = { ...patch, updated_at: new Date().toISOString() };
  if (isUsingLiveSupabase()) {
    const { data, error } = await getSupabase().from('orders').update(changes)
      .eq('order_id', order.order_id).eq('payment_transaction_id', order.payment_transaction_id)
      .in('order_status', expected).select().maybeSingle();
    if (error) throw error;
    return data;
  }
  const row = db.orders.find(o => o.order_id === order.order_id);
  if (!row || row.payment_transaction_id !== order.payment_transaction_id || !expected.includes(row.order_status)) return null;
  Object.assign(row, changes);
  persistFallbackStore();
  return row;
}

async function complete(order, items, notes) {
  const updated = await transition(order, ['delivering'], {
    order_status:'completed', delivery_status:'completed', delivered_items:items, delivery_notes:notes
  });
  if (!updated) return {success:false, deliveryStatus:'unchanged'};
  if (order.user_id) {
    const notice = { user_id:order.user_id, title:'Order #' + order.order_id + ' completed',
      message:notes, type:'order_update', link:'/order/' + order.order_id };
    if (isUsingLiveSupabase()) await getSupabase().from('notifications').insert(notice);
    else db.notifications.push({...notice,id:crypto.randomUUID(),is_read:false,created_at:new Date().toISOString()});
  }
  await Promise.allSettled([
    Promise.resolve().then(() => emailService.sendDeliverySuccess(updated)),
    Promise.resolve().then(() => telegramService.sendDeliveryNotification(updated))
  ]);
  return {success:true, deliveryStatus:'completed', deliveredItems:items, deliveryNotes:notes};
}

async function recordFox(order, response, previousId) {
  const id = String(response.id ?? previousId ?? '');
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || (previousId && id !== previousId) ||
      (response.reference && response.reference !== order.order_id)) throw new Error('TopupFox reference mismatch');
  const status = String(response.status || '').toLowerCase();
  const items = [{type:'topupfox',provider_reference:id,status}];
  if (status === 'success') return complete(order, items, 'Top-up delivered successfully.');
  const pending = ['queued','pending','processing','running'].includes(status);
  // A reseller refund does not mean the customer's payment was refunded.
  const notes = pending ? 'Top-up queued for delivery.' : 'TopupFox ' + status + '. Contact support for review.';
  await transition(order, ['delivering'], {
    order_status:pending ? 'delivering' : 'processing', delivery_status:pending ? 'delivering' : 'failed',
    delivered_items:items, delivery_notes:notes
  });
  return {success:pending,deliveryStatus:pending ? 'delivering' : 'failed',deliveryNotes:notes};
}

export const deliveryService = {
  async processDelivery(order) {
    if (!order?.payment_transaction_id || order.delivered_items?.[0]?.type === 'topupfox') {
      return {success:false,deliveryStatus:'unchanged'};
    }
    const claimed = await transition(order, ['paid','processing'], {order_status:'delivering',delivery_status:'delivering'});
    if (!claimed) return {success:false,deliveryStatus:'unchanged'};
    try {
      if (claimed.delivered_items?.[0]?.type === 'topupfox') {
        return await recordFox(claimed, claimed.delivered_items[0], claimed.delivered_items[0].provider_reference);
      }
      const pkg = isUsingLiveSupabase()
        ? (await getSupabase().from('packages').select('stock_type').eq('id',claimed.package_id).single()).data
        : db.packages.find(p => p.id === claimed.package_id);
      if (!pkg) throw new Error('No package');
      if (['digital_code','voucher'].includes(pkg.stock_type)) {
        const items = await stockService.allocateStock(claimed.package_id,claimed.order_id,claimed.quantity);
        if (items.length !== claimed.quantity) throw new Error('Incomplete stock');
        return await complete(claimed,items,'Voucher delivery complete.');
      }
      if (claimed.quantity !== 1) throw new Error('Unsupported quantity');
      return await recordFox(claimed, await topupFox.createOrder(claimed));
    } catch (error) {
      logger.warn('Delivery requires review', {orderId:order.order_id, reason:error.message});
      await transition(claimed,['delivering'],{order_status:'processing',delivery_status:'processing',
        delivery_notes:'Delivery could not be confirmed. Contact support before retrying.'});
      return {success:false,deliveryStatus:'processing'};
    }
  },

  async reconcile() {
    const rows = isUsingLiveSupabase()
      ? (await getSupabase().from('orders').select('*').eq('order_status','delivering')
          .eq('delivered_items->0->>type','topupfox').order('updated_at').limit(5).throwOnError()).data
      : db.orders.filter(o => o.order_status === 'delivering');
    for (const row of rows) {
      const item = row.delivered_items?.[0];
      if (item?.type !== 'topupfox') continue;
      try {
        const status = await topupFox.checkOrder(item.provider_reference);
        await recordFox(row,status,item.provider_reference);
      } catch {
        logger.warn('TopupFox status check deferred', {orderId:row.order_id});
      }
    }
  }
};

export function startDeliveryPolling() {
  if (!topupFox.configured) return;
  async function poll() {
    try { await deliveryService.reconcile(); }
    catch { logger.warn('Delivery queue unavailable'); }
    finally { setTimeout(poll, 30000).unref(); }
  }
  setTimeout(poll, 10000).unref();
}

