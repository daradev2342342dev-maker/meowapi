/**
 * Base Abstract Payment Provider
 */
export class PaymentProvider {
  constructor(name) {
    if (this.constructor === PaymentProvider) {
      throw new Error("Abstract class 'PaymentProvider' cannot be instantiated directly.");
    }
    this.name = name;
  }

  /**
   * Create payment request for an order
   * @param {Object} order - Order object
   * @param {Object} options - Extra options (urls, ip, etc.)
   * @returns {Promise<Object>} Payment details (checkoutUrl, qrCode, transactionId, etc.)
   */
  async createPayment(order, options = {}) {
    throw new Error("Method 'createPayment()' must be implemented.");
  }

  /**
   * Server-to-server transaction verification
   * @param {string} transactionId - Unique payment transaction ID
   * @returns {Promise<Object>} Verification result with isPaid, status, rawData
   */
  async verifyPayment(transactionId) {
    throw new Error("Method 'verifyPayment()' must be implemented.");
  }

  /**
   * Webhook/Callback handler
   * @param {Object} payload - Webhook payload from provider
   * @returns {Promise<Object>} Processed result with valid signature, status, tran_id
   */
  async handleCallback(payload) {
    throw new Error("Method 'handleCallback()' must be implemented.");
  }

  /**
   * Refund payment
   * @param {string} transactionId - Unique payment transaction ID
   * @param {number} amount - Optional partial refund amount
   * @returns {Promise<Object>} Refund response
   */
  async refundPayment(transactionId, amount) {
    throw new Error("Method 'refundPayment()' must be implemented.");
  }
}
