import { requireKhqr } from './khqrAvailability.js';
import { randomUUID } from 'node:crypto';
import { cutLuyProvider, assertMatch, paymentError, cents } from '../providers/payments/cutluy.js';
import { db, getSupabase, isUsingLiveSupabase, persistFallbackStore } from '../config/supabase.js';
import { orderService } from './orderService.js';
import { deliveryService } from './deliveryService.js';

const creating = new Map();
const payable = order => order && ['pending', 'awaiting_payment'].includes(order.order_status);

async function lookup(reference) {
  if (typeof reference !== 'string' || !reference) throw paymentError('Missing payment reference');
  if (!isUsingLiveSupabase()) return db.payments.find(p => p.transaction_id === reference);
  const { data, error } = await getSupabase().from('payments').select('*').eq('transaction_id', reference).maybeSingle();
  if (error) throw error;
  return data;
}

async function start(reference, userId = null, deposit = null) {
  // Complete all read-only checks before requesting a QR from the provider.
  const [order, existing] = await Promise.all([
    deposit ?? orderService.getOrder(reference),
    lookup(reference),
    requireKhqr()
  ]);
  if (!userId && (!payable(order) || order.payment_method === 'wallet')) {
    throw paymentError('Order missing or no longer payable', 409);
  }
  if (!userId) await orderService.requireDeliveryFunds(order);
  if (existing) {
    if (existing.provider !== 'cutluy' || !['pending', 'expired', 'failed'].includes(existing.status) || !existing.response_payload?.qr_string) {
      throw paymentError('This payment session cannot be reused', 409);
    }
    assertMatch(existing.response_payload, reference, order.total, order.currency, existing.provider_transaction_id);
    return { ...existing.response_payload, status: existing.status };
  }
  const session = await cutLuyProvider.createPayment(order);
  const record = {
    id: randomUUID(), transaction_id: reference, order_id: userId ? null : reference,
    wallet_user_id: userId, provider: 'cutluy', provider_transaction_id: session.id,
    amount: session.amount, currency: session.currency, status: 'pending',
    response_payload: session, created_at: new Date().toISOString()
  };
  if (isUsingLiveSupabase()) {
    const client = getSupabase();
    const { error } = await client.from('payments').insert(record);
    if (error) {
      if (error.code === '23505' && (await lookup(reference))) return start(reference, userId, deposit);
      throw error;
    }
    if (!userId) {
      const result = await client.from('orders').update({ order_status: 'awaiting_payment', payment_method: 'cutluy' })
        .eq('order_id', reference).in('order_status', ['pending', 'awaiting_payment']).select().single();
      if (result.error) throw result.error;
    }
  } else {
    if (!userId && !payable(order)) throw paymentError('Order no longer payable', 409);
    db.payments.push(record);
    if (!userId) Object.assign(order, { payment_method: 'cutluy', order_status: 'awaiting_payment' });
  }
  return session;
}

function settleLocal(record, payment) {
  if (record.status === 'paid') return null;
  const now = new Date().toISOString();
  let order;
  if (record.wallet_user_id) {
    const user = db.profiles.find(u => u.id === record.wallet_user_id);
    if (!user) throw paymentError('Wallet not found', 404);
    user.wallet_balance = (cents(user.wallet_balance || 0) + cents(record.amount)) / 100;
    db.wallet_transactions ??= [];
    db.wallet_transactions.unshift({
      id: randomUUID(), user_id: user.id, type: 'deposit', amount: record.amount,
      currency: 'USD', method: 'cutluy', reference_no: record.transaction_id,
      status: 'completed', balance_after: user.wallet_balance, created_at: now
    });
  } else {
    order = db.orders.find(o => o.order_id === record.order_id);
    if (!payable(order)) throw paymentError('Order no longer payable', 409);
    assertMatch(payment, order.order_id, order.total, order.currency);
    Object.assign(order, { order_status: 'paid', delivery_status: 'processing',
      payment_transaction_id: payment.id, updated_at: now });
  }
  Object.assign(record, { status: 'paid', paid_at: now, updated_at: now, verification_response: payment });
  persistFallbackStore();
  return order;
}

export const paymentService = {
  async createPayment(reference) {
    if (typeof reference !== 'string' || !reference) throw paymentError('Order ID required');
    if (!creating.has(reference)) {
      const pending = start(reference).finally(() => creating.delete(reference));
      creating.set(reference, pending);
    }
    const paymentData = await creating.get(reference);
    return { orderId: reference, provider: 'cutluy', amount: paymentData.amount, currency: paymentData.currency, paymentData };
  },

  async payWallet(reference, userId) {
    if (!userId || typeof reference !== 'string') throw paymentError('Order ID required');
    const pending = await orderService.getOrder(reference);
    if (!pending || pending.user_id !== userId || pending.payment_method !== 'wallet') {
      throw paymentError('Invalid wallet order', 409);
    }
    if (pending.order_status === 'pending' && !pending.payment_transaction_id) {
      await orderService.requireDeliveryFunds(pending);
    }
    let order;
    if (isUsingLiveSupabase()) {
      const { data, error } = await getSupabase().rpc('pay_wallet_order', { ref: reference, owner_id: userId });
      if (error) throw paymentError('Check your wallet balance and order status', 409);
      order = data;
    } else {
      order = db.orders.find(o => o.order_id === reference && o.user_id === userId && o.payment_method === 'wallet');
      if (!order || order.currency !== 'USD' || cents(order.total) <= 0) throw paymentError('Invalid wallet order');
      if (order.payment_transaction_id === reference) return { isPaid: true };
      const user = db.profiles.find(u => u.id === userId);
      if (order.order_status !== 'pending' || !user || cents(user.wallet_balance) < cents(order.total)) {
        throw paymentError('Check your wallet balance and order status', 409);
      }
      const now = new Date().toISOString();
      user.wallet_balance = (cents(user.wallet_balance) - cents(order.total)) / 100;
      db.wallet_transactions.unshift({ id: randomUUID(), user_id: userId, type: 'purchase',
        amount: -order.total, currency: 'USD', method: 'wallet', reference_no: reference,
        balance_after: user.wallet_balance, status: 'completed', created_at: now });
      db.payments.push({ id: randomUUID(), order_id: reference, transaction_id: reference,
        provider: 'wallet', provider_transaction_id: reference, amount: order.total, currency: 'USD',
        status: 'paid', paid_at: now, created_at: now });
      Object.assign(order, { payment_transaction_id: reference, order_status: 'paid', delivery_status: 'processing' });
      persistFallbackStore();
    }
    if (order) await deliveryService.processDelivery(order);
    return { isPaid: true };
  },

  async createDeposit(userId, amount) {
    if (!userId || cents(amount) < 50 || cents(amount) > 1000000) throw paymentError('Deposit must be $0.50 to $10,000');
    const deposit_id = 'DEP-' + randomUUID();
    const session = await start(deposit_id, userId, { order_id: deposit_id, total: amount, currency: 'USD' });
    return { ...session, deposit_id };
  },

  async verifyStatus(reference, userId = null) {
    const record = await lookup(reference);
    if (!record || record.provider !== 'cutluy' || !record.provider_transaction_id ||
        (record.wallet_user_id ?? null) !== userId) throw paymentError('Payment not found', 404);
    if (record.status === 'paid') return { isPaid: true, status: 'paid' };
    const payment = await cutLuyProvider.getPayment(record.provider_transaction_id);
    return this.reconcile(payment, record);
  },

  async reconcile(payment, record) {
    record ??= await lookup(payment.reference_id);
    if (!record || record.provider !== 'cutluy' || !record.provider_transaction_id) throw paymentError('Unknown payment', 404);
    assertMatch(payment, record.transaction_id, record.amount, record.currency, record.provider_transaction_id);
    if (record.status === 'paid') return { isPaid: true, status: 'paid' };
    if (!['pending', 'expired', 'failed'].includes(record.status)) throw paymentError('Payment closed', 409);
    if (payment.status !== 'paid') {
      if (!['pending','scanned','expired','failed'].includes(payment.status)) throw paymentError('Unknown payment state', 502);
      if (['expired', 'failed'].includes(payment.status) && record.status === 'pending') {
        if (isUsingLiveSupabase()) {
          const { error } = await getSupabase().from('payments').update({ status: payment.status })
            .eq('id', record.id).eq('status', 'pending');
          if (error) throw error;
        } else {
          record.status = payment.status;
        }
      }
      return { isPaid: false, status: payment.status };
    }
    let order;
    if (isUsingLiveSupabase()) {
      const { data, error } = await getSupabase().rpc('settle_cutluy', { payment });
      if (error) throw error;
      order = data;
    } else {
      order = settleLocal(record, payment);
    }
    if (order) await deliveryService.processDelivery(order);
    return { isPaid: true, status: 'paid' };
  }
};
