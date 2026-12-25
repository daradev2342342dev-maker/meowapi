import axios from 'axios';
import { logger } from '../../utils/logger.js';
import crypto from 'node:crypto';
import { PaymentProvider } from './paymentProvider.js';
import { config } from '../../config/app.js';

export function paymentError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

export function cents(amount) {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(String(amount))) throw paymentError('Invalid payment amount');
  return Math.round(Number(amount) * 100);
}

export function assertMatch(data, reference, amount, currency, id) {
  if (!data || typeof data.id !== 'string' || !/^[\w-]{1,100}$/.test(data.id) ||
      (id !== undefined && data.id !== id) || data.reference_id !== reference ||
      data.currency !== currency || cents(data.amount) !== cents(amount) || cents(amount) <= 0) {
    throw paymentError('CutLuy payment details do not match', 409);
  }
}

export class CutLuyProvider extends PaymentProvider {
  constructor(options = {}) {
    super('cutluy');
    this.settings = { ...config.cutluy, ...options };
  }

  async request(path, data) {
    const { apiKey, apiUrl } = this.settings;
    if (!apiKey) throw paymentError('CutLuy API key is missing', 503);
    try {
      const result = await axios({
        url: apiUrl.replace(/\/+$/, '') + path,
        method: data ? 'POST' : 'GET', data, timeout: 12000, maxRedirects: 0,
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' }
      });
      return result.data;
    } catch (err) {
      const status = err.response?.status;
      logger.warn('CutLuy connection failed', { status, code: err.code, method: data ? 'POST' : 'GET' });
      if (status === 429) throw paymentError('Payment requests are temporarily limited. Try again later.', 429);
      if (status === 401 || status === 403) throw paymentError('Payment gateway authorization failed. Contact the store.', 503);
      if (status === 400 || status === 422) throw paymentError('CutLuy declined the payment request. Check the store currency and amount.', 422);
      if (!status) throw paymentError('The store cannot reach CutLuy. Please retry this order in a moment.', 503);
      throw paymentError('CutLuy is temporarily unavailable. Please retry this order later.', 502);
    }
  }

  async createPayment({ order_id, total, currency }) {
    if (!['USD', 'KHR'].includes(currency) || cents(total) < (currency === 'USD' ? 1 : 10000) ||
        (currency === 'KHR' && !Number.isInteger(Number(total)))) {
      throw paymentError('Minimum payment is 0.01 USD or 100 KHR. Use whole riel for KHR.');
    }
    const data = await this.request('/payments', { amount: Number(total), reference_id: order_id });
    assertMatch(data, order_id, total, currency);
    const { id, status, amount, qr_string, checkout_url, expires_at } = data;
    if (status !== 'pending' || !(Date.parse(expires_at) > Date.now()) ||
        typeof qr_string !== 'string' || !qr_string.trim() ||
        checkout_url !== 'https://cutluy.com/pay/' + id) {
      throw paymentError('Invalid or expired CutLuy session', 502);
    }
    return { id, reference_id: order_id, status, amount: Number(amount), currency, qr_string, checkout_url, expires_at };
  }

  getPayment(id) {
    if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id)) throw paymentError('Invalid payment ID');
    return this.request('/payments/' + id);
  }

  handleWebhook(req) {
    const secret = this.settings.webhookSecret;
    if (!secret) throw paymentError('Webhook not configured', 503);
    const header = req.get('X-CutLuy-Signature') || '';
    const { t, v1 } = Object.fromEntries(header.split(',').map(part => part.trim().split('=')));
    if (!req.rawBody || !/^\d+$/.test(t) || Math.abs(Date.now()/1000 - Number(t)) >= 300 ||
        !/^[a-f0-9]{64}$/i.test(v1)) throw paymentError('Invalid webhook signature');
    const expected = crypto.createHmac('sha256', secret).update(t + '.').update(req.rawBody).digest();
    if (!crypto.timingSafeEqual(expected, Buffer.from(v1, 'hex'))) throw paymentError('Invalid webhook signature');
    const event = JSON.parse(req.rawBody);
    if (event.type !== 'payment.completed') return null;
    if (event.data?.payment?.status !== 'paid') throw paymentError('Invalid completion event');
    return event.data.payment;
  }
}

export const cutLuyProvider = new CutLuyProvider();
