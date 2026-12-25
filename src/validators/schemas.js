import { z } from 'zod';

export const registerSchema = z.object({
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain alphanumeric and underscores'),
  email: z.string().email(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().optional(),
  phone: z.string().optional()
});

export const loginSchema = z.object({
  email: z.string().optional(),
  username: z.string().optional(),
  password: z.string().min(1, 'Password is required')
}).refine(data => Boolean(data.email || data.username), {
  message: 'Email or username is required'
});

export const createOrderSchema = z.object({
  expectedPrice: z.number().positive().optional(),
  packageId: z.string().min(1, 'Package ID is required'),
  quantity: z.number().int().min(1).default(1),
  playerId: z.string().min(1, 'Player ID or User ID is required'),
  serverId: z.string().optional().nullable(),
  username: z.string().optional().nullable(),
  customerName: z.string().optional().nullable(),
  customerEmail: z.string().email('Valid email is required').optional().default('genzoffical@gmail.com'),
  customerPhone: z.string().optional().nullable(),
  couponCode: z.string().optional().nullable(),
  paymentMethod: z.enum(['aba_payway', 'khqr', 'cutluy', 'aba', 'bakong', 'wallet']).default('cutluy')
});

export const validateCouponSchema = z.object({
  code: z.string().min(1, 'Coupon code is required'),
  subtotal: z.number().min(0, 'Subtotal is required'),
  email: z.string().email().optional().nullable()
});

export const gameSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2),
  description: z.string().optional().nullable(),
  logo: z.string().min(1, 'Logo is required'),
  banner: z.string().optional().nullable(),
  category: z.string().default('Mobile Games'),
  platform: z.string().default('Mobile'),
  publisher: z.string().optional().nullable(),
  account_fields: z.array(z.any()).default([]),
  status: z.enum(['active', 'inactive', 'maintenance']).default('active'),
  sort_order: z.number().int().default(0),
  featured: z.boolean().default(false),
  popular: z.boolean().default(false)
});

export const packageSchema = z.object({
  game_id: z.string().min(1),
  product_id: z.string().optional().nullable(),
  provider_product_code: z.string().optional().nullable(),
  section: z.string().optional().nullable(),
  name: z.string().min(1),
  sku: z.string().min(1),
  description: z.string().optional().nullable(),
  price: z.number().positive(),
  compare_price: z.number().positive().optional().nullable(),
  currency: z.string().default('USD'),
  stock_type: z.enum(['unlimited', 'quantity', 'digital_code', 'game_account', 'manual_delivery', 'voucher']).default('unlimited'),
  stock_quantity: z.number().int().default(9999),
  auto_delivery: z.boolean().default(true),
  badge: z.string().optional().nullable(),
  image_url: z.string().optional().nullable(),
  icon_type: z.string().optional().nullable(),
  diamond_count: z.number().optional().nullable(),
  bonus_count: z.number().optional().nullable(),
  status: z.enum(['active', 'inactive']).default('active'),
  sort_order: z.number().int().default(0)
});
