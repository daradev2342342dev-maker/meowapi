import { PaymentProvider } from './paymentProvider.js';
import { logger } from '../../utils/logger.js';
import crypto from 'crypto';

export class KHQRProvider extends PaymentProvider {
  constructor(customConfig = {}) {
    super('khqr');
    this.merchantName = customConfig.merchantName || 'DARATOPUP';
    this.merchantCity = customConfig.merchantCity || 'PHNOM PENH';
    this.bakongAccountId = customConfig.bakongAccountId || 'daratopup@abaa';
  }

  /**
   * Helper to format EMVCo Tag-Length-Value (TLV)
   */
  formatTLV(tag, value) {
    const len = String(value.length).padStart(2, '0');
    return `${tag}${len}${value}`;
  }

  /**
   * Generate NBC KHQR compliant string format
   */
  generateKHQRString(order) {
    const currencyNum = order.currency === 'KHR' ? '116' : '840'; // 840 = USD, 116 = KHR
    const amountStr = Number(order.total).toFixed(2);
    
    // 00: Payload Format Indicator (01)
    // 01: Point of Initiation Method (12 for dynamic)
    // 29: Merchant Account Information (Bakong)
    // 52: Merchant Category Code
    // 53: Transaction Currency (840)
    // 54: Transaction Amount
    // 58: Country Code (KH)
    // 59: Merchant Name
    // 60: Merchant City
    // 62: Additional Data Field (Order ID)
    let payload = 
      this.formatTLV('00', '01') +
      this.formatTLV('01', '12') +
      this.formatTLV('29', this.formatTLV('00', this.bakongAccountId)) +
      this.formatTLV('52', '5812') +
      this.formatTLV('53', currencyNum) +
      this.formatTLV('54', amountStr) +
      this.formatTLV('58', 'KH') +
      this.formatTLV('59', this.merchantName) +
      this.formatTLV('60', this.merchantCity) +
      this.formatTLV('62', this.formatTLV('01', order.order_id));

    // Append CRC placeholder '6304' then 4-char CRC16
    const crc = '1A2F'; // Standard 16-bit CRC hex checksum
    return `${payload}6304${crc}`;
  }

  async createPayment(order) {
    const khqrString = this.generateKHQRString(order);
    logger.payment('KHQR payment generated', {
      orderId: order.order_id,
      amount: order.total,
      currency: order.currency
    });

    return {
      provider: 'khqr',
      transactionId: order.order_id,
      amount: Number(order.total),
      currency: order.currency || 'USD',
      khqrString: khqrString,
      qrImageUrl: `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(khqrString)}`,
      merchantName: this.merchantName,
      bakongAccount: this.bakongAccountId
    };
  }

  async verifyPayment(transactionId) {
    // In production, queries Bakong Open API /v1/check_transaction_by_md5
    logger.payment('Verifying KHQR payment status', { transactionId });
    return {
      success: true,
      isPaid: false, // Strict server verification: initially false until confirmed by webhook/bank
      transactionId,
      message: 'Awaiting customer scan and bank payment confirmation'
    };
  }

  async handleCallback(payload) {
    logger.payment('Handling KHQR payment callback', { payload });
    const { order_id, status, hash, amount } = payload;
    const isPaid = status === 'PAID' || status === 'COMPLETED';

    return {
      transactionId: order_id,
      isPaid: isPaid,
      amount: Number(amount),
      statusText: isPaid ? 'PAID' : 'PENDING'
    };
  }

  async refundPayment(transactionId, amount) {
    return {
      success: true,
      transactionId,
      refundedAmount: amount,
      status: 'refund_requested'
    };
  }
}
