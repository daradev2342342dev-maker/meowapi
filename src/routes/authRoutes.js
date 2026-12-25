import { googleOnly } from '../services/googleAdmin.js';
import { Router } from 'express';
import {
  describeAuth,
  describeGoogleLogin,
  register,
  login,
  googleLogin,
  getMe,
  updateProfile,
  forgotPassword,
  resetPassword,
  getTelegramPublicConfig,
  telegramLogin,
  telegramSendOtp,
  telegramVerifyOtp,
  telegramCreateSession,
  telegramCheckSession,
  telegramDirectAuth,
  setup2FA,
  enable2FA,
  disable2FA,
  validate2FA,
  logoutAll
} from '../controllers/authController.js';
import { authenticateToken } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import { loginSchema, registerSchema } from '../validators/schemas.js';

const router = Router();

router.get('/', describeAuth);

// 2FA & Session Endpoints
router.post('/2fa/setup', authenticateToken, setup2FA);
router.post('/2fa/enable', authenticateToken, enable2FA);
router.post('/2fa/disable', authenticateToken, disable2FA);
router.post('/2fa/validate', authLimiter, validate2FA);
router.post('/logout-all', authenticateToken, logoutAll);


router.post('/register', authLimiter, validate(registerSchema), register);
router.post(['/', '/login'], authLimiter, validate(loginSchema), login);
router.get('/google', describeGoogleLogin);
router.post('/google', authLimiter, googleLogin);
router.get('/me', authenticateToken, getMe);
router.put('/profile', authenticateToken, updateProfile);
router.post('/forgot-password', authLimiter, forgotPassword);
router.post('/reset-password', authLimiter, resetPassword);

// Telegram Admin Authentication Routes
router.use('/telegram', (req,res,next) => {
  if (!googleOnly()) return next();
  if (req.path === '/config') return res.json({success:true,data:{loginEnabled:false,isConfigured:false}});
  return res.status(403).json({success:false,error:'GOOGLE_REQUIRED',message:'Administrator sign-in requires Google.'});
});
router.get('/telegram/config', getTelegramPublicConfig);
router.post('/telegram/login', authLimiter, telegramLogin);
router.post('/telegram/send-otp', authLimiter, telegramSendOtp);
router.post('/telegram/verify-otp', authLimiter, telegramVerifyOtp);
router.post('/telegram/create-session', authLimiter, telegramCreateSession);
router.get('/telegram/check-session/:sessionId', telegramCheckSession);
router.post('/telegram/direct-auth', authLimiter, telegramDirectAuth);

export default router;
