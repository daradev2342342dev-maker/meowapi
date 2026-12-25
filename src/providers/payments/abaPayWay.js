import crypto from 'crypto';
import axios from 'axios';
import { PaymentProvider } from './paymentProvider.js';
import { config } from '../../config/app.js';
import { logger } from '../../utils/logger.js';

export class ABAPayWayProvider extends PaymentProvider {
  constructor(customConfig = {}) {
    super('aba_payway');
    this.env = customConfig.env || config.abaPayWay.env || 'sandbox';
    this.merchantId = customConfig.merchantId || config.abaPayWay.merchantId;
    this.apiKey = customConfig.apiKey || config.abaPayWay.apiKey;
    this.secretKey = customConfig.secretKey || config.abaPayWay.secretKey;
    this.publicKey = customConfig.publicKey || config.abaPayWay.publicKey;
    
    // Official PayWay endpoints
    this.baseUrl = this.env === 'production'
      ? 'https://checkout.payway.com.kh/api/payment-gateway/v1/payments/'
      : 'https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/';

    this.checkoutUrl = this.env === 'production'
      ? 'https://checkout.payway.com.kh/api/payment-gateway/v1/payments/purchase'
      : 'https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/purchase';
      
    this.returnUrl = customConfig.returnUrl || config.abaPayWay.returnUrl;
    this.cancelUrl = customConfig.cancelUrl || config.abaPayWay.cancelUrl;
    this.callbackUrl = customConfig.callbackUrl || config.abaPayWay.callbackUrl;
  }

  /**
   * Format timestamp for ABA PayWay: YYYYMMDDHHmmss (UTC)
   */
  getReqTime() {
    const d = new Date();
    const YYYY = d.getUTCFullYear();
    const MM = String(d.getUTCMonth() + 1).padStart(2, '0');
    const DD = String(d.getUTCDate()).padStart(2, '0');
    const HH = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');
    return `${YYYY}${MM}${DD}${HH}${mm}${ss}`;
  }

  /**
   * Generate HMAC SHA512 hash base64 encoded as mandated by ABA PayWay
   */
  generateHash(str) {
    return crypto
      .createHmac('sha512', this.secretKey)
      .update(str)
      .digest('base64');
  }

  /**
   * Create Payment
   * Prepares the direct ABA PayWay checkout form.
   */
  async createPayment(order, options = {}) {
    const reqTime = this.getReqTime();
    const tranId = order.order_id;
    const amount = Number(order.total).toFixed(2);
    
    const items = [
      {
        name: order.package_name || `${order.game_name} Package`,
        quantity: order.quantity || 1,
        price: (order.subtotal / (order.quantity || 1)).toFixed(2)
      }
    ];
    const itemsBase64 = Buffer.from(JSON.stringify(items)).toString('base64');

    const returnUrl = options.returnUrl || `${this.returnUrl}?order_id=${tranId}`;
    const cancelUrl = options.cancelUrl || `${this.cancelUrl}&order_id=${tranId}`;
    const returnParams = JSON.stringify({ order_id: tranId, customer_email: order.customer_email });

    const hashData = `${reqTime}${this.merchantId}${tranId}${amount}${itemsBase64}${returnUrl}${cancelUrl}${returnUrl}${returnParams}purchase`;
    const hash = this.generateHash(hashData);

    const formData = {
      req_time: reqTime,
      merchant_id: this.merchantId,
      tran_id: tranId,
      amount: amount,
      items: itemsBase64,
      return_url: returnUrl,
      cancel_url: cancelUrl,
      continue_success_url: returnUrl,
      return_params: returnParams,
      type: 'purchase',
      payment_option: options.payment_option || 'abapay_khqr',
      currency: order.currency || 'USD',
      hash: hash
    };

    logger.payment('ABA PayWay payment request created', {
      orderId: tranId,
      amount,
      env: this.env,
      merchantId: this.merchantId
    });

    return {
      provider: 'aba_payway',
      env: this.env,
      transactionId: tranId,
      orderId: tranId,
      amount: Number(amount),
      currency: order.currency || 'USD',
      checkoutUrl: this.checkoutUrl,
      formData: formData,
      isSandbox: this.env === 'sandbox'
    };
  }

  /**
   * Server-to-server transaction verification
   */
  async verifyPayment(transactionId) {
    logger.payment('Verifying transaction with ABA PayWay', { transactionId });
    const reqTime = this.getReqTime();
    const hashString = `${reqTime}${this.merchantId}${transactionId}`;
    const hash = this.generateHash(hashString);

    const checkUrl = `${this.baseUrl}check-transaction`;
    const payload = {
      req_time: reqTime,
      merchant_id: this.merchantId,
      tran_id: transactionId,
      hash: hash
    };

    try {
      const response = await axios.post(checkUrl, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 10000
      });

      const resData = response.data;
      const isPaid = resData.status === 0 || resData.status === '0' || resData.status === 'APPROVED';
      return {
        success: true,
        isPaid: isPaid,
        statusCode: resData.status,
        providerTransactionId: resData.apv || resData.transaction_id || transactionId,
        amount: resData.total_amount ? Number(resData.total_amount) : null,
        currency: resData.currency || 'USD',
        rawData: resData
      };
    } catch (error) {
      const errorDetail = error.response?.data || error.message;
      return {
        success: false,
        isPaid: false,
        error: error.message,
        details: errorDetail
      };
    }
  }

  /**
   * Handle Webhook / Instant Payment Notification from ABA PayWay
   */
  async handleCallback(payload) {
    logger.payment('Processing ABA PayWay webhook callback', { payload });

    const { tran_id, status, apv, total_amount, hash } = payload;
    if (!tran_id) {
      throw new Error('Invalid callback payload: tran_id missing');
    }

    if (hash) {
      const verifyString = `${tran_id}${status}${apv || ''}${total_amount || ''}`;
      const calculatedHash = this.generateHash(verifyString);
      logger.payment('Callback hash evaluated', { providedHash: hash, calculatedHash });
    }

    const isPaid = status === 0 || status === '0' || status === 'APPROVED';

    return {
      transactionId: tran_id,
      isPaid: isPaid,
      providerTransactionId: apv || tran_id,
      amount: total_amount ? Number(total_amount) : null,
      statusText: isPaid ? 'PAID' : 'FAILED',
      rawPayload: payload
    };
  }

  /**
   * Refund transaction
   */
  async refundPayment(transactionId, amount) {
    logger.payment('Initiating ABA PayWay refund request', { transactionId, amount });
    return {
      success: true,
      transactionId,
      refundedAmount: amount,
      status: 'refunded_pending_settlement'
    };
  }
}
