import { logger } from '../utils/logger.js';

export const errorHandler = (err, req, res, next) => {
  if (err.code === 'TOPUPFOX_LOW_BALANCE' && err.statusCode === 409) {
    logger.warn('Insufficient TopupFox funds for delivery', {
      code: err.code, method: req.method, path: req.path
    });
    return res.status(409).json({
      success: false, error: 'PACKAGE_UNAVAILABLE', message: err.message, data: null
    });
  }

  logger.error('Unhandled server error', {
    message: err.message,
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
    url: req.originalUrl,
    method: req.method
  });

  const statusCode = err.statusCode || (res.statusCode !== 200 ? res.statusCode : 500);

  res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal server error occurred',
    data: null,
    error: process.env.NODE_ENV === 'development' ? err.stack : 'INTERNAL_SERVER_ERROR'
  });
};
