import rateLimit from 'express-rate-limit';

export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 3000, // limit each IP to 3000 requests per window for active polling
  skip: (req) => (
    req.path.includes('/payments/verify') || 
    req.path.includes('/orders/detail') || 
    req.path.includes('/health') ||
    req.path.includes('/check-id') ||
    req.path.includes('/check_id')
  ),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests from this IP, please try again after a moment.',
    data: null,
    error: 'RATE_LIMIT_EXCEEDED'
  }
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30, // 30 login/register attempts per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts, please try again later.',
    data: null,
    error: 'AUTH_RATE_LIMIT_EXCEEDED'
  }
});

export const paymentLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60, // 60 payment checks/creates per 5 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many payment requests, please try again in a few moments.',
    data: null,
    error: 'PAYMENT_RATE_LIMIT_EXCEEDED'
  }
});
