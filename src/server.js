import { startDeliveryPolling } from './services/deliveryService.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config/app.js';
import { logger } from './utils/logger.js';
import { generalLimiter } from './middleware/rateLimiter.js';
import { errorHandler } from './middleware/errorHandler.js';

// Import Routes
import authRoutes from './routes/authRoutes.js';
import gameRoutes, { providerAdmin } from './routes/gameRoutes.js';
import packageRoutes from './routes/packageRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import path from 'path';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import paymentRoutes from './routes/paymentRoutes.js';
import { handleCutLuyWebhook } from './controllers/paymentController.js';
import couponRoutes from './routes/couponRoutes.js';
import stockRoutes from './routes/stockRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import supportRoutes from './routes/supportRoutes.js';
import userRoutes from './routes/userRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import walletRoutes from './routes/walletRoutes.js';
import securityRoutes from './routes/securityRoutes.js';
import { checkIPBlock, sanitizeInput, csrfGuard } from './middleware/security.js';
import { persistFallbackStore, getSupabase, isUsingLiveSupabase } from './config/supabase.js';

const app = express();

// Trust proxy for rate limiters behind reverse proxies
app.set('trust proxy', 1);

// IP Blacklist & Lockout Guard
app.use(checkIPBlock);

// Serve static uploads folder for uploaded images
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

// Security Headers: Helmet with CSP and HSTS
app.use(helmet({
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://telegram.org', 'https://*.telegram.org'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
      connectSrc: ["'self'", 'https:', 'http:', 'ws:', 'wss:'],
      frameSrc: ["'self'", 'https://*.payway.com.kh', 'https://*.aba.com.kh', 'https://telegram.org']
    }
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  }
}));


const allowedOrigins = [
  config.frontendUrl,
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173'
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
}));

app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    req.rawBody = Buffer.from(buf);
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(sanitizeInput);

if (config.env !== 'test') {
  app.use(morgan('combined', {
    skip: (req) => req.url === '/health'
  }));
}

app.use('/api', generalLimiter);
app.use('/api', csrfGuard);

// Persist the in-memory fallback store after successful mutations (admin
// game/package edits, orders, users) so data survives backend restarts.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      if (res.statusCode < 400) persistFallbackStore();
    });
  }
  next();
});


// Root & Health check endpoints
app.get(['/', '/api'], (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Welcome to DaraTopup Core Game & Payment Gateway API',
    status: 'ONLINE',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    endpoints: {
      health: '/health',
      auth: '/api/auth',
      games: '/api/games',
      packages: '/api/packages',
      check_player_id: '/api/games/check-id',
      create_order: '/api/orders',
      payments: '/api/payments',
      admin: '/api/admin'
    }
  });
});

app.get(['/health', '/api/health'], async (req, res) => {
  const live = isUsingLiveSupabase();
  if (live) {
    try {
      const { error } = await getSupabase().from('games').select('id', { head: true }).limit(1)
        .abortSignal(AbortSignal.timeout(5000));
      if (error) throw error;
    } catch {
      return res.status(503).json({ status: 'ERROR', database: 'unavailable' });
    }
  }
  res.status(200).json({
    status: 'OK',
    database: live ? 'supabase' : 'local',
    app: 'DaraTopup API',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

// Address-bar navigation cannot attach the store bearer token. Send only
// known view names and input fields to the authenticated admin application.
app.use(['/api/games/provider/:view', '/api/v1/game/provider/:view', '/api/packages/sync-provider'], (req, res, next) => {
  const view = req.params.view || 'sync';
  if (req.method !== 'GET' || req.path !== '/' || req.get('authorization') || !req.get('accept')?.includes('text/html') ||
      !['profile','balance','games','products','orders','deposits','check_order','sync'].includes(view)) return next();
  const target = new URL('/admin/topupfox', config.frontendUrl);
  target.searchParams.set('view', view);
  const input = view === 'check_order' ? req.query.id || req.query.reference : req.query.game_code;
  if (typeof input === 'string' && (/^[a-z0-9_-]{1,100}$/i.test(input) || (view !== 'check_order' && /^roblox send$/i.test(input)))) {
    target.searchParams.set(view === 'check_order' ? 'id' : 'game_code', input);
  }
  res.set('Cache-Control', 'no-store').redirect(302, target.href);
});

// Direct top-level check-id & check_id endpoints to guarantee instant matching
import { checkPlayerId, getProviderProfile, getProviderCategories, getProviderProducts, getProviderCheckOrder } from './controllers/gameController.js';
app.all(['/api/games/check-id', '/api/games/check_id', '/api/check-id', '/api/check_id', '/api/v1/game/check_id', '/api/v1/game/check-id', '/api/check'], checkPlayerId);
app.all(['/api/v1/game/profile', '/api/game/profile', '/api/profile'], providerAdmin, getProviderProfile);
app.all(['/api/v1/game/categories', '/api/game/categories'], providerAdmin, getProviderCategories);
app.all(['/api/v1/game/products', '/api/game/products'], providerAdmin, getProviderProducts);
app.all(['/api/v1/game/check_order', '/api/v1/game/check-order', '/api/v1/check_order', '/api/check_order', '/api/check-order'], providerAdmin, getProviderCheckOrder);


// CutLuy Webhook alias matching CutLuy docs (/webhooks/cutluy)
app.post('/webhooks/cutluy', handleCutLuyWebhook);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/games', gameRoutes);
app.use('/api/v1/game', gameRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/stock', stockRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin/security', securityRoutes);
app.use('/api/admin/ai', aiRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/wallet', walletRoutes);


// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint '${req.originalUrl}' not found`,
    data: null,
    error: 'ENDPOINT_NOT_FOUND'
  });
});

// Global Error Handler
app.use(errorHandler);

const PORT = config.port || 5002;
let server = null;

// Check if running as main module
const isMain = process.argv[1] && (
  process.argv[1].endsWith('server.js') || 
  process.argv[1].includes('src\\server.js') ||
  process.argv[1].includes('src/server.js')
);

// Global Process Error Handlers
process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception caught:', { error: err.message, stack: err.stack });
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Promise Rejection caught:', { reason });
});

if (isMain) {
  startDeliveryPolling();
  server = app.listen(PORT, process.env.BIND_HOST || undefined, () => {
    logger.info(`🚀 DaraTopup API server is listening on port ${PORT}`, {
      env: config.env,
      paymentGateway: 'cutluy'
    });
    if (process.env.CHECK_CUTLUY_ON_START === '1') {
      import('./providers/payments/cutluy.js')
        .then(({ cutLuyProvider }) => cutLuyProvider.request('/usage'))
        .then(usage => logger.info('CutLuy connectivity check', { quotaAvailable: Number(usage.remaining) > 0 }))
        .catch(() => logger.warn('CutLuy connectivity check failed'));
    }
  });
}

export default app;
