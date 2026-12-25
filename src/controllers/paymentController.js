import { khqrAvailable } from '../services/khqrAvailability.js';
import { config } from '../config/app.js';
import { paymentService } from '../services/paymentService.js';
import { cutLuyProvider } from '../providers/payments/cutluy.js';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';

const endpoint = fn => async (req, res, next) => {
  try {
    res.json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

// Browsers and link previews can inspect this URL without opening a live session.
export const describeCheckout = endpoint(() => ({
  message: 'Start checkout from the store. Opening this URL does not create a payment.',
  store: new URL('/games', config.frontendUrl).href,
  method: 'POST',
  path: '/api/payments/create',
  contentType: 'application/json',
  body: { orderId: '<existing order ID>' }
}));

export const createPayment = endpoint(req => paymentService.createPayment(req.body?.orderId));
export const verifyPayment = endpoint(req => paymentService.verifyStatus(req.body.transactionId));
export const getPaymentMethods = endpoint(async () => ({
  paymentMethods: [{ id: 'cutluy', name: 'ABAKHQR', icon: 'khqr',
    supportedCurrencies: ['USD', 'KHR'], active: await khqrAvailable() }]
}));

export const handleCutLuyWebhook = async (req, res, next) => {
  try {
    const payment = cutLuyProvider.handleWebhook(req);
    if (payment) await paymentService.reconcile(payment);
    res.json({ received: true });
  } catch (error) {
    next(error);
  }
};

export const adminGetPayments = endpoint(async () => {
  if (!isUsingLiveSupabase()) return { payments: db.payments };
  const { data, error } = await getSupabase().from('payments').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return { payments: data };
});

export const getCutLuyUsage = endpoint(() => cutLuyProvider.request('/usage'));
export const getCutLuyPayment = endpoint(req => cutLuyProvider.getPayment(req.params.paymentId));
export const listCutLuyPayments = endpoint(req => {
  const params = new URLSearchParams();
  if (typeof req.query.status === 'string') params.set('status', req.query.status);
  params.set('limit', String(Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 20))));
  return cutLuyProvider.request('/payments?' + params);
});
