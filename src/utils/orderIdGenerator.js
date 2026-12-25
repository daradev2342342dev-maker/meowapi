import crypto from 'crypto';

/**
 * Generate standard DaraTopup Order ID
 * Format: DAT-YYYYMMDD-RANDOM
 * Example: DAT-20260929-A8F2K
 */
export const generateOrderId = () => {
  const date = new Date();
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const random = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DAT-${yyyy}${mm}${dd}-${random}`;
};

/**
 * Generate standard payment transaction ID
 * Example: TXN-DAT-20260929-9B3D
 */
export const generateTransactionId = (prefix = 'TXN') => {
  const date = new Date();
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const random = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${yyyy}${mm}${dd}-${random}`;
};
