import { securityService } from '../services/securityService.js';
import { logger } from '../utils/logger.js';

/**
 * IP Blocklist & Lockout Enforcement Middleware
 */
export const checkIPBlock = (req, res, next) => {
  const clientIp = (req.ip || req.connection.remoteAddress || '127.0.0.1').replace(/^.*:/, '');

  const blockStatus = securityService.isLocked('', clientIp);
  if (blockStatus.locked) {
    logger.warn('Blocked IP request rejected', { ip: clientIp, reason: blockStatus.reason });
    return res.status(403).json({
      success: false,
      message: blockStatus.reason || 'Access denied: Your IP address is temporarily blocked.',
      error: 'IP_BLOCKED',
      retryAfterSeconds: blockStatus.remainingSeconds || 900
    });
  }

  next();
};

/**
 * Deep Input Sanitization to Prevent XSS and Injection Attacks
 */
function cleanString(val) {
  if (typeof val !== 'string') return val;
  // Remove null bytes
  let cleaned = val.replace(/\0/g, '');
  // Sanitize potential raw script tags or javascript: protocol
  cleaned = cleaned.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  cleaned = cleaned.replace(/javascript:[^\s]*/gi, '');
  return cleaned;
}

function deepSanitize(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(item => deepSanitize(item));
  }
  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    // Strip keys with directory traversal patterns
    if (key.includes('..') || key.includes('/') || key.includes('\\')) {
      continue;
    }
    if (typeof value === 'string') {
      result[key] = cleanString(value);
    } else if (typeof value === 'object' && value !== null) {
      result[key] = deepSanitize(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export const sanitizeInput = (req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = deepSanitize(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = deepSanitize(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = deepSanitize(req.params);
  }
  next();
};

/**
 * Origin and CSRF Guard for State-Changing Requests
 */
export const csrfGuard = (req, res, next) => {
  // Safe HTTP methods
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  // Webhooks and API routes with Authorization Bearer header are protected by token
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return next();
  }

  // Check Origin or Referer for browser requests
  const origin = req.headers['origin'] || req.headers['referer'];
  if (!origin) {
    // Non-browser client or direct curl/tools - allowed
    return next();
  }

  const allowedOrigins = [
    process.env.FRONTEND_URL,
    'http://localhost:5173',
    'http://localhost:5002',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5002'
  ];

  const isAllowed = allowedOrigins.some(ao => ao && (origin === ao || origin.startsWith(ao + '/')));

  if (!isAllowed) {
    logger.warn('CSRF origin mismatch rejected', { origin, path: req.path });
    return res.status(403).json({
      success: false,
      message: 'Cross-site request blocked by security policy.',
      error: 'CSRF_REJECTED'
    });
  }

  next();
};
