import { allowSession } from '../services/googleAdmin.js';
import jwt from 'jsonwebtoken';
import { config } from '../config/app.js';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { securityService } from '../services/securityService.js';

// Address-bar visits cannot send the JWT stored by the storefront.
function browserDestination(path) {
  const provider = path.match(/^\/api\/(?:(?:v1\/)?games?\/|v1\/)?(profile|categories|products|check[-_]order)$/);
  if (provider) {
    const view = provider[1] === 'categories' ? 'games' : provider[1].replace('-', '_');
    return '/admin/topupfox?view=' + view;
  }
  if (path === '/api/auth/me' || path === '/api/wallet/balance') return '/user/dashboard';
  if (path === '/api/orders/my-orders') return '/user/orders';
  if (path === '/api/notifications') return '/user/notifications';
  if (path === '/api/support/my-tickets') return '/contact';
  if (path.startsWith('/api/admin/security')) return '/admin/security';
  if (path === '/api/admin/activity-logs') return '/admin/audit';
  if (path === '/api/admin/settings') return '/admin/settings';
  if (path.startsWith('/api/payments/')) return '/admin/payments';
  if (/^\/api\/uploads?\//.test(path)) return '/admin/media';
  if (path === '/api/support/admin/all') return '/admin/tickets';
  if (path === '/api/v1/game/admin/all') return '/admin/games';
  const resource = path.match(/^\/api\/(users|games|orders|stock|coupons)\/admin\/all$/);
  return resource ? '/admin/' + resource[1] : '/admin';
}

export const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    if (req.method === 'GET' && !authHeader && req.get('accept')?.includes('text/html') &&
        req.accepts(['json', 'html']) === 'html') {
      const path = req.originalUrl.split('?')[0].replace(/\/+$/, '');
      const target = new URL(browserDestination(path), config.frontendUrl);
      return res.set('Cache-Control', 'no-store').redirect(302, target.href);
    }
    res.set('WWW-Authenticate', 'Bearer');
    return res.status(401).json({
      success: false,
      message: 'Sign in to Meow Store and send the store token in the Authorization header as Bearer <token>.',
      data: null,
      error: 'UNAUTHORIZED'
    });
  }

  // Check if token was explicitly revoked
  if (securityService.isTokenRevoked(token)) {
    return res.status(401).json({
      success: false,
      message: 'Session has been revoked. Please log in again.',
      data: null,
      error: 'SESSION_REVOKED'
    });
  }

  try {
    const decoded = jwt.verify(token, config.jwt.secret);
    
    if (decoded.requires2fa) return res.status(401).json({ success: false, message: 'Complete two-factor verification' });
    let user;
    if (isUsingLiveSupabase()) {
      const { data, error } = await getSupabase().from('profiles').select('*').eq('id', decoded.id).maybeSingle();
      if (error) return res.status(503).json({ success: false, message: 'Account lookup unavailable' });
      user = data;
    } else {
      user = db.profiles.find(p => p.id === decoded.id);
    }

    // Check token version (session invalidation)
    if (user && user.token_version && decoded.token_version && user.token_version > decoded.token_version) {
      return res.status(401).json({
        success: false,
        message: 'Session has expired due to account security reset. Please log in again.',
        data: null,
        error: 'SESSION_EXPIRED'
      });
    }

    if (!user || user.is_active === false) {
      return res.status(403).json({
        success: false,
        message: 'Account is inactive or does not exist.',
        data: null,
        error: 'FORBIDDEN'
      });
    }

    if (!allowSession(user, decoded)) {
      return res.status(401).json({success:false,error:'GOOGLE_REQUIRED',message:'Sign in with Google to access the dashboard.'});
    }
    req.user = user;
    req.token = token;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication token.',
      data: null,
      error: 'INVALID_TOKEN'
    });
  }
};

/**
 * Optional token: Populates req.user if token is valid, but allows unauthenticated guests
 */
export const optionalAuth = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token) {
    try {
      const decoded = jwt.verify(token, config.jwt.secret);
      if (decoded.requires2fa || securityService.isTokenRevoked(token)) return next();
      if (isUsingLiveSupabase()) {
        const supabase = getSupabase();
        const { data } = await supabase.from('profiles').select('*').eq('id', decoded.id).single();
        if (data && data.is_active && allowSession(data,decoded) && (decoded.token_version || 1) >= (data.token_version || 1)) req.user = data;
      } else {
        const user = db.profiles.find(p => p.id === decoded.id);
        if (user && user.is_active && allowSession(user,decoded)) req.user = user;
      }
    } catch (e) {
      // Ignore token decode error for optional auth
    }
  }
  next();
};

/**
 * Require administrator role
 */
export const requireAdmin = (req, res, next) => {
  if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'super_admin')) {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Administrator privileges required.',
      data: null,
      error: 'ADMIN_REQUIRED'
    });
  }
  next();
};

export const requireAuth = authenticateToken;

