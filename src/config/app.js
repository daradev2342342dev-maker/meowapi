import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from root or backend
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5002', 10),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  additionalAdminEmails: (process.env.ADDITIONAL_ADMIN_GOOGLE_EMAILS || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean),
  adminGoogleEmail: process.env.ADMIN_GOOGLE_EMAIL?.trim().toLowerCase() || '',
  jwt: {
    secret: process.env.JWT_SECRET || randomUUID(),
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  },
  supabase: {
    url: process.env.SUPABASE_URL || '',
    jwksUrl: process.env.SUPABASE_JWKS_URL || '',
    anonKey: process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '',
    serviceRoleKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  },
  abaPayWay: {
    env: process.env.ABA_PAYWAY_ENV || 'sandbox',
    apiUrl: process.env.ABA_PAYWAY_API_URL || (
      process.env.ABA_PAYWAY_ENV === 'production'
        ? 'https://checkout.payway.com.kh/api/merchant-portal/'
        : 'https://checkout-sandbox.payway.com.kh/api/merchant-portal/'
    ),
    merchantId: process.env.ABA_PAYWAY_MERCHANT_ID || '',
    apiKey: process.env.ABA_PAYWAY_API_KEY || '',
    secretKey: process.env.ABA_PAYWAY_SECRET || '',
    publicKey: process.env.ABA_PAYWAY_PUBLIC_KEY || '',
    returnUrl: process.env.ABA_PAYWAY_RETURN_URL || 'http://localhost:5173/payment/result',
    cancelUrl: process.env.ABA_PAYWAY_CANCEL_URL || 'http://localhost:5173/payment/result?status=cancelled',
    callbackUrl: process.env.ABA_PAYWAY_CALLBACK_URL || 'http://localhost:5000/api/payments/aba/callback'
  },
  cutluy: {
    apiKey: process.env.CUTLUY_API_KEY || '',
    webhookSecret: process.env.CUTLUY_WEBHOOK_SECRET || '',
    apiUrl: process.env.CUTLUY_API_URL || 'https://cutluy.com/v1'
  },
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    botUsername: process.env.TELEGRAM_BOT_USERNAME || 'sabitopro_bot',
    chatId: process.env.TELEGRAM_CHAT_ID || '',
    adminUsernames: (process.env.TELEGRAM_ADMIN_USERNAMES || 'admin,rosv2').split(',').map(s => s.trim().replace('@', '').toLowerCase()).filter(Boolean),
    adminIds: (process.env.TELEGRAM_ADMIN_IDS || '').split(',').map(s => s.trim()).filter(Boolean)
  }
};

