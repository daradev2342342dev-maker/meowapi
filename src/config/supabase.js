import { randomUUID } from 'node:crypto';
import { hokPackages } from './honorOfKings.js';
import { telegramGame, telegramPackages } from './telegramCatalog.js';
import { rosLegacy, rosPackages } from './rosLegacy.js';
import { createClient } from '@supabase/supabase-js';
import { config } from './app.js';
import { logger } from '../utils/logger.js';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';

let supabaseClient = null;
let isLiveSupabase = false;

if (config.supabase.url) {
  const { url, serviceRoleKey } = config.supabase;
  if (!serviceRoleKey || serviceRoleKey.startsWith('sb_publishable_')) {
    throw new Error('A backend Supabase secret key is required for the configured project');
  }
  supabaseClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  isLiveSupabase = true;
  logger.info('Supabase client configured', { url });
}

// In-Memory Fallback Store pre-seeded for immediate out-of-the-box local execution
const hashAdminPassword = bcrypt.hashSync(process.env.LOCAL_ADMIN_PASSWORD || randomUUID(), 10);

const fallbackStore = {
  profiles: [
    {
      id: 'a0000000-0000-0000-0000-000000000001',
      username: 'admin',
      email: 'admin@daratopup.com',
      password_hash: hashAdminPassword,
      full_name: 'System Administrator',
      phone: '+85512345678',
      role: 'super_admin',
      is_active: true,
      email_verified: true,
      wallet_balance: 1000.00,
      saved_accounts: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    },
    {
      id: '8968490933',
      username: '8968490933',
      telegram_id: '8968490933',
      telegram_username: 'admin_8968490933',
      email: '8968490933@daratopup.com',
      password_hash: hashAdminPassword,
      full_name: 'Telegram Administrator (8968490933)',
      phone: '+85512345678',
      role: 'super_admin',
      is_active: true,
      email_verified: true,
      wallet_balance: 5000.00,
      saved_accounts: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    },
    {
      id: 'a0000000-0000-0000-0000-000000000003',
      username: 'mdara9695',
      email: 'mdara9695@gmail.com',
      password_hash: hashAdminPassword,
      full_name: 'mdara9695@gmail.com',
      phone: '+85512345678',
      role: 'super_admin',
      is_active: true,
      email_verified: true,
      wallet_balance: 10000.00,
      saved_accounts: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }
  ],
  games: [
    {
      id: 'g0000001-0000-0000-0000-000000000001',
      name: 'Mobile Legends',
      slug: 'mobile-legends',
      country_flag: '🇰🇭',
      server_region: 'Cambodia',
      event_tag: 'ALLSTAR',
      description: 'Top up MLBB Diamonds instantly! 100% legal, fast delivery within seconds directly to your MLBB account.',
      logo: '/assets/games/mobile-legends-pink.webp',
      banner: '/assets/banner-krissy-krisse.jpg',
      category: 'MOBA',
      platform: 'Mobile',
      publisher: 'Moonton',
      account_fields: [
        { name: 'player_id', label: 'USER ID', placeholder: 'Enter User ID', required: true },
        { name: 'server_id', label: 'ZONE ID', placeholder: 'Enter Zone ID', required: true }
      ],
      status: 'active',
      sort_order: 1,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000002-0000-0000-0000-000000000002',
      name: 'Mobile Legends PH',
      slug: 'mobile-legends-ph',
      country_flag: '🇵🇭',
      server_region: 'Philippines',
      event_tag: 'ALLSTAR',
      description: 'Instant Mobile Legends Diamonds for Philippines servers with automatic reload.',
      logo: '/assets/games/mobile-legends-ph.png',
      banner: '/assets/mlbb-hero-banner.jpg',
      category: 'MOBA',
      platform: 'Mobile',
      publisher: 'Moonton',
      account_fields: [
        { name: 'player_id', label: 'USER ID', placeholder: 'Enter User ID', required: true },
        { name: 'server_id', label: 'ZONE ID', placeholder: 'Enter Zone ID', required: true }
      ],
      status: 'active',
      sort_order: 2,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000003-0000-0000-0000-000000000003',
      name: 'Free Fire KH/SG',
      slug: 'free-fire-kh',
      country_flag: '🇰🇭',
      server_region: 'Cambodia',
      event_tag: 'GARENA',
      description: 'Instant Garena Free Fire Diamond reload! Fast, cheapest prices with automatic delivery.',
      logo: '/assets/games/free-fire-kh-sg.webp',
      banner: '/assets/ff-details-banner.jpg',
      category: 'Battle Royale',
      platform: 'Mobile',
      publisher: 'Garena',
      account_fields: [
        { name: 'player_id', label: 'USER ID', placeholder: 'Enter User ID', required: true }
      ],
      status: 'active',
      sort_order: 3,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000004-0000-0000-0000-000000000004',
      name: 'Pubg Mobile',
      slug: 'pubg-mobile',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'FOR EVERY #1',
      description: 'Purchase PUBG Mobile UC (Unknown Cash) at official discounted rates.',
      logo: '/assets/games/pubg-mobile.png',
      banner: '/assets/banner-ff-genztopup.jpg',
      category: 'Battle Royale',
      platform: 'Mobile',
      publisher: 'Level Infinite',
      account_fields: [
        { name: 'player_id', label: 'CHARACTER ID', placeholder: 'Enter Character ID', required: true }
      ],
      status: 'active',
      sort_order: 4,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000005-0000-0000-0000-000000000005',
      name: 'Roblox',
      slug: 'roblox',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'ROBUX',
      description: 'Buy Roblox Robux codes & vouchers. Redeem immediately on your Roblox account.',
      logo: '/assets/games/roblox-send.webp',
      banner: '/assets/genztopup-hero.jpg',
      category: 'Adventure / Sandbox',
      platform: 'Cross-Platform',
      publisher: 'Roblox Corporation',
      account_fields: [
        { name: 'player_id', label: 'ROBLOX USERNAME', placeholder: 'Enter Roblox Username', required: true }
      ],
      status: 'active',
      sort_order: 5,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000006-0000-0000-0000-000000000006',
      name: 'Magic Chest GoGo',
      slug: 'magic-chest-gogo',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'S4',
      description: 'Reload Magic Chest GoGo Diamonds and Passes instantly.',
      logo: '/assets/games/magic-chest-gogo-s8.webp',
      banner: '/assets/mlbb-details-banner.jpg',
      category: 'Strategy / MOBA',
      platform: 'Mobile',
      publisher: 'Moonton',
      account_fields: [
        { name: 'player_id', label: 'USER ID', placeholder: 'Enter User ID', required: true }
      ],
      status: 'active',
      sort_order: 6,
      featured: false,
      popular: true,
      created_at: new Date().toISOString()
    },
    { ...telegramGame, id: 'g-telegram', created_at: new Date().toISOString() },
    { ...rosLegacy, id: 'g-ros-legacy', created_at: new Date().toISOString() },
    // ---- Extended catalog: 10 games ----
    {
      id: 'g0000007-0000-0000-0000-000000000007',
      name: 'Free Fire Global',
      slug: 'free-fire-global',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'GARENA',
      description: 'Top up Free Fire Diamonds on global servers with instant automated delivery.',
      logo: '/assets/games/free-fire-global.svg',
      banner: '/assets/banners/free-fire-global.svg',
      category: 'Battle Royale',
      platform: 'Mobile',
      publisher: 'Garena',
      account_fields: [
        { name: 'player_id', label: 'PLAYER ID', placeholder: 'Enter Player ID', required: true }
      ],
      status: 'active',
      sort_order: 7,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000008-0000-0000-0000-000000000008',
      name: 'Valorant',
      slug: 'valorant',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'VP',
      description: 'Buy Valorant Points (VP) instantly for any Riot account region.',
      logo: '/assets/games/valorant.svg',
      banner: '/assets/banners/valorant.svg',
      category: 'Tactical Shooter',
      platform: 'PC',
      publisher: 'Riot Games',
      account_fields: [
        { name: 'player_id', label: 'RIOT ID', placeholder: 'e.g. PlayerName#TAG', required: true }
      ],
      status: 'active',
      sort_order: 8,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000009-0000-0000-0000-000000000009',
      name: 'Call of Duty Mobile',
      slug: 'call-of-duty-mobile',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'CP',
      description: 'Reload Call of Duty Mobile CP for battle pass, crates and bundles.',
      logo: '/assets/games/call-of-duty-mobile.svg',
      banner: '/assets/banners/call-of-duty-mobile.svg',
      category: 'Tactical Shooter',
      platform: 'Mobile',
      publisher: 'Activision',
      account_fields: [
        { name: 'player_id', label: 'PLAYER UID', placeholder: 'Enter COD Mobile UID', required: true }
      ],
      status: 'active',
      sort_order: 9,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000010-0000-0000-0000-000000000010',
      name: 'Genshin Impact',
      slug: 'genshin-impact',
      country_flag: '🌐',
      server_region: 'Global / Asia',
      event_tag: 'GENESIS',
      description: 'Recharge Genesis Crystals and Welkin Moon for Genshin Impact.',
      logo: '/assets/games/genshin-impact.svg',
      banner: '/assets/banners/genshin-impact.svg',
      category: 'Action RPG',
      platform: 'Mobile / PC / PS',
      publisher: 'HoYoverse',
      account_fields: [
        { name: 'player_id', label: 'UID', placeholder: 'Enter Genshin UID', required: true },
        { name: 'server_id', label: 'SERVER', placeholder: 'Asia / America / Europe', required: true }
      ],
      status: 'active',
      sort_order: 10,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000011-0000-0000-0000-000000000011',
      name: 'Honkai: Star Rail',
      slug: 'honkai-star-rail',
      country_flag: '🌐',
      server_region: 'Global / Asia',
      event_tag: 'STELLAR',
      description: 'Top up Oneiric Shards and Express Supply Pass for Honkai: Star Rail.',
      logo: '/assets/games/honkai-star-rail.svg',
      banner: '/assets/banners/honkai-star-rail.svg',
      category: 'Action RPG',
      platform: 'Mobile / PC / PS',
      publisher: 'HoYoverse',
      account_fields: [
        { name: 'player_id', label: 'UID', placeholder: 'Enter Star Rail UID', required: true },
        { name: 'server_id', label: 'SERVER', placeholder: 'Asia / America / Europe', required: true }
      ],
      status: 'active',
      sort_order: 11,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000012-0000-0000-0000-000000000012',
      name: 'Clash of Clans',
      slug: 'clash-of-clans',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'GEMS',
      description: 'Buy Clash of Clans Gems and Gold Pass with instant delivery.',
      logo: '/assets/games/clash-of-clans.svg',
      banner: '/assets/banners/clash-of-clans.svg',
      category: 'Strategy',
      platform: 'Mobile',
      publisher: 'Supercell',
      account_fields: [
        { name: 'player_id', label: 'PLAYER TAG', placeholder: 'e.g. #8YQ2L9JR', required: true }
      ],
      status: 'active',
      sort_order: 12,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000013-0000-0000-0000-000000000013',
      name: 'Clash Royale',
      slug: 'clash-royale',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'PASS',
      description: 'Get Clash Royale Gems, Pass Royale and chest offers in seconds.',
      logo: '/assets/games/clash-royale.svg',
      banner: '/assets/banners/clash-royale.svg',
      category: 'Strategy',
      platform: 'Mobile',
      publisher: 'Supercell',
      account_fields: [
        { name: 'player_id', label: 'PLAYER TAG', placeholder: 'e.g. #9PQL2V0R', required: true }
      ],
      status: 'active',
      sort_order: 13,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000014-0000-0000-0000-000000000014',
      name: 'Honor of Kings',
      slug: 'honor-of-kings',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'HOK',
      description: 'Recharge Honor of Kings Tokens and weekly cards instantly.',
      logo: '/assets/games/honor-of-kings.webp',
      banner: '/assets/banners/honor-of-kings-meow.webp',
      category: 'MOBA',
      platform: 'Mobile',
      publisher: 'Level Infinite',
      account_fields: [
        { name: 'player_id', label: 'PLAYER ID', placeholder: 'Enter Honor of Kings ID', required: true }
      ],
      status: 'active',
      sort_order: 14,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000015-0000-0000-0000-000000000015',
      name: 'TikTok Coins',
      slug: 'tiktok-coins',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'COINS',
      description: 'Buy TikTok Coins for gifts and live support — fast and secure.',
      logo: '/assets/games/tiktok-coins.svg',
      banner: '/assets/banners/tiktok-coins.svg',
      category: 'Social',
      platform: 'Mobile',
      publisher: 'TikTok',
      account_fields: [
        { name: 'player_id', label: 'TIKTOK USERNAME', placeholder: 'e.g. @username', required: true }
      ],
      status: 'active',
      sort_order: 15,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    },
    {
      id: 'g0000016-0000-0000-0000-000000000016',
      name: 'Steam Wallet',
      slug: 'steam-wallet',
      country_flag: '🌐',
      server_region: 'Global',
      event_tag: 'GIFT CARD',
      description: 'Buy Steam Wallet gift codes and redeem them on your Steam account.',
      logo: '/assets/games/steam-wallet.svg',
      banner: '/assets/banners/steam-wallet.svg',
      category: 'Gift Cards',
      platform: 'PC',
      publisher: 'Valve',
      account_fields: [
        { name: 'player_id', label: 'STEAM EMAIL (optional)', placeholder: 'Where to send the code', required: false }
      ],
      status: 'active',
      sort_order: 16,
      featured: true,
      popular: true,
      created_at: new Date().toISOString()
    }
  ],
  packages: [
    // Mobile Legends BEST SELLING
    {
      id: 'p0000001-0000-0000-0000-000000000001',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: 'Elite Weekly',
      sku: 'MLBB-EW',
      description: 'Elite Weekly Pass with instant rewards',
      price: 0.99,
      compare_price: 1.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'កម្រៃសេវាទាប',
      sort_order: 1
    },
    {
      id: 'p0000001-0000-0000-0000-000000000002',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: 'Epic Monthly',
      sku: 'MLBB-EM',
      description: 'Epic Monthly Subscription',
      price: 4.29,
      compare_price: 5.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: '30 ថ្ងៃពេញលេញ',
      sort_order: 2
    },
    {
      id: 'p0000001-0000-0000-0000-000000000003',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: 'TwilightPass',
      sku: 'MLBB-TP',
      provider_product_code: 'mlbb_twilight',
      description: 'Exclusive Twilight Pass',
      price: 9.50,
      compare_price: 10.99,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'ONLY 1 TIME',
      sort_order: 3
    },
    {
      id: 'p0000001-0000-0000-0000-000000000004',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: 'Weekly Pass x 2',
      sku: 'MLBB-WP2',
      provider_product_code: 'mlbb_weekly2',
      description: '2x Weekly Diamond Pass',
      price: 3.20,
      compare_price: 3.90,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: '440 គ្រាប់',
      sort_order: 4
    },
    {
      id: 'p0000001-0000-0000-0000-000000000005',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: 'Weekly Pass x 4',
      sku: 'MLBB-WP4',
      provider_product_code: 'mlbb_weekly4',
      description: '4x Weekly Diamond Pass',
      price: 6.45,
      compare_price: 7.80,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: '880 គ្រាប់',
      sort_order: 5
    },
    {
      id: 'p0000001-0000-0000-0000-000000000006',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: 'Weekly Pass x3',
      sku: 'MLBB-WP3',
      provider_product_code: 'mlbb_weekly3',
      description: '3x Weekly Diamond Pass',
      price: 4.80,
      compare_price: 5.80,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: '660 គ្រាប់',
      sort_order: 6
    },
    {
      id: 'p0000001-0000-0000-0000-000000000007',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: 'Weekly Pass x5',
      sku: 'MLBB-WP5',
      provider_product_code: 'mlbb_weekly5',
      description: '5x Weekly Diamond Pass',
      price: 7.99,
      compare_price: 9.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: '1100 គ្រាប់',
      sort_order: 7
    },
    {
      id: 'p0000001-0000-0000-0000-000000000008',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: 'WeeklyPass',
      sku: 'MLBB-WP1',
      provider_product_code: 'mlbb_weekly',
      description: '1x Weekly Diamond Pass',
      price: 1.59,
      compare_price: 1.99,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: '220 គ្រាប់',
      sort_order: 8
    },
    {
      id: 'p0000001-0000-0000-0000-000000000009',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: '55 Diamonds',
      sku: 'MLBB-55',
      provider_product_code: 'mlbb_55',
      description: '55 Diamonds',
      price: 0.85,
      compare_price: 1.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'កម្រៃសេវាទាប',
      sort_order: 9
    },
    {
      id: 'p0000001-0000-0000-0000-000000000010',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: '172 DM + Weekly',
      sku: 'MLBB-172-W',
      description: '172 Diamonds + Weekly Pass combo',
      price: 4.29,
      compare_price: 5.20,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'FULL TICKETS',
      sort_order: 10
    },
    {
      id: 'p0000001-0000-0000-0000-000000000011',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: '275 Daimonds',
      sku: 'MLBB-275',
      provider_product_code: 'mlbb_275',
      description: '275 Diamonds',
      price: 3.85,
      compare_price: 4.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'FULL TICKETS',
      sort_order: 11
    },
    {
      id: 'p0000001-0000-0000-0000-000000000012',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: '343 Diamonds',
      sku: 'MLBB-343',
      provider_product_code: 'mlbb_343',
      description: '343 Diamonds (Starlight ready)',
      price: 4.85,
      compare_price: 5.80,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'FOR BUY STARLIGHT',
      sort_order: 12
    },
    {
      id: 'p0000001-0000-0000-0000-000000000013',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: '565 Diamond',
      sku: 'MLBB-565',
      provider_product_code: 'mlbb_565',
      description: '565 Diamonds',
      price: 7.75,
      compare_price: 9.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'FULL TICKETS',
      sort_order: 13
    },
    {
      id: 'p0000001-0000-0000-0000-000000000014',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'BEST SELLING',
      name: '1136 Daimonds',
      sku: 'MLBB-1136',
      description: '1136 Diamonds',
      price: 15.90,
      compare_price: 18.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'HOT',
      sort_order: 14
    },
    // Mobile Legends GENERAL (Exact screenshot items)
    {
      id: 'p0000001-0000-0000-0000-000000000015',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '86 Diamonds',
      sku: 'MLBB-GEN-86',
      provider_product_code: 'mlbb_86',
      description: '86 Diamonds direct reload',
      price: 1.29,
      compare_price: 1.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 15
    },
    {
      id: 'p0000001-0000-0000-0000-000000000016',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '110 Diamonds',
      sku: 'MLBB-GEN-110',
      description: '110 Diamonds',
      price: 1.85,
      compare_price: 2.20,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 16
    },
    {
      id: 'p0000001-0000-0000-0000-000000000017',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '172 Diamonds',
      sku: 'MLBB-GEN-172',
      provider_product_code: 'mlbb_172',
      description: '172 Diamonds',
      price: 2.55,
      compare_price: 3.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 17
    },
    {
      id: 'p0000001-0000-0000-0000-000000000018',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '429 Diamonds',
      sku: 'MLBB-GEN-429',
      provider_product_code: 'mlbb_429',
      description: '429 Diamonds',
      price: 6.15,
      compare_price: 7.20,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'BEST SELLING',
      sort_order: 18
    },
    {
      id: 'p0000001-0000-0000-0000-000000000019',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '514 Diamonds',
      sku: 'MLBB-GEN-514',
      provider_product_code: 'mlbb_514',
      description: '514 Diamonds',
      price: 7.29,
      compare_price: 8.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'កម្រៃសេវាទាប',
      sort_order: 19
    },
    {
      id: 'p0000001-0000-0000-0000-000000000020',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '600 Diamonds',
      sku: 'MLBB-GEN-600',
      provider_product_code: 'mlbb_600',
      description: '600 Diamonds',
      price: 8.65,
      compare_price: 10.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 20
    },
    {
      id: 'p0000001-0000-0000-0000-000000000021',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '706 Diamonds',
      sku: 'MLBB-GEN-706',
      provider_product_code: 'mlbb_706',
      description: '706 Diamonds',
      price: 9.79,
      compare_price: 11.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 21
    },
    {
      id: 'p0000001-0000-0000-0000-000000000022',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '878 Diamonds',
      sku: 'MLBB-GEN-878',
      provider_product_code: 'mlbb_878',
      description: '878 Diamonds',
      price: 12.35,
      compare_price: 14.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 22
    },
    {
      id: 'p0000001-0000-0000-0000-000000000023',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '963 Daimonds',
      sku: 'MLBB-GEN-963',
      provider_product_code: 'mlbb_963',
      description: '963 Diamonds',
      price: 13.55,
      compare_price: 15.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 23
    },
    {
      id: 'p0000001-0000-0000-0000-000000000024',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '1050 Diamonds',
      sku: 'MLBB-GEN-1050',
      description: '1050 Diamonds',
      price: 14.65,
      compare_price: 17.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 24
    },
    {
      id: 'p0000001-0000-0000-0000-000000000025',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '1222 Diamonds',
      sku: 'MLBB-GEN-1222',
      description: '1222 Diamonds',
      price: 17.20,
      compare_price: 20.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 25
    },
    {
      id: 'p0000001-0000-0000-0000-000000000026',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '1412 Diamonds',
      sku: 'MLBB-GEN-1412',
      provider_product_code: 'mlbb_1412',
      description: '1412 Diamonds',
      price: 19.85,
      compare_price: 23.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 26
    },
    {
      id: 'p0000001-0000-0000-0000-000000000027',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '1584 Diamonds',
      sku: 'MLBB-GEN-1584',
      provider_product_code: 'mlbb_1584',
      description: '1584 Diamonds',
      price: 22.20,
      compare_price: 25.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 27
    },
    {
      id: 'p0000001-0000-0000-0000-000000000028',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '1755 Diamonds',
      sku: 'MLBB-GEN-1755',
      provider_product_code: 'mlbb_1755',
      description: '1755 Diamonds',
      price: 24.80,
      compare_price: 28.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 28
    },
    {
      id: 'p0000001-0000-0000-0000-000000000029',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '2195 Diamonds',
      sku: 'MLBB-GEN-2195',
      provider_product_code: 'mlbb_2195',
      description: '2195 Diamonds',
      price: 30.50,
      compare_price: 35.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 29
    },
    {
      id: 'p0000001-0000-0000-0000-000000000030',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '2539 Diamonds',
      sku: 'MLBB-GEN-2539',
      description: '2539 Diamonds',
      price: 34.90,
      compare_price: 40.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 30
    },
    {
      id: 'p0000001-0000-0000-0000-000000000031',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '2901 Diamonds',
      sku: 'MLBB-GEN-2901',
      provider_product_code: 'mlbb_2901',
      description: '2901 Diamonds',
      price: 40.99,
      compare_price: 48.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 31
    },
    {
      id: 'p0000001-0000-0000-0000-000000000032',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '3688 Diamonds',
      sku: 'MLBB-GEN-3688',
      provider_product_code: 'mlbb_3688',
      description: '3688 Diamonds',
      price: 49.99,
      compare_price: 58.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 32
    },
    {
      id: 'p0000001-0000-0000-0000-000000000033',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '4394 Diamonds',
      sku: 'MLBB-GEN-4394',
      provider_product_code: 'mlbb_4394',
      description: '4394 Diamonds',
      price: 61.99,
      compare_price: 72.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 33
    },
    {
      id: 'p0000001-0000-0000-0000-000000000034',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '5100 Daimonds',
      sku: 'MLBB-GEN-5100',
      description: '5100 Diamonds',
      price: 72.95,
      compare_price: 85.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 34
    },
    {
      id: 'p0000001-0000-0000-0000-000000000035',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '5532 Diamonds',
      sku: 'MLBB-GEN-5532',
      provider_product_code: 'mlbb_5532',
      description: '5532 Diamonds',
      price: 76.50,
      compare_price: 89.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 35
    },
    {
      id: 'p0000001-0000-0000-0000-000000000036',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '6238 Diamonds',
      sku: 'MLBB-GEN-6238',
      provider_product_code: 'mlbb_6238',
      description: '6238 Diamonds',
      price: 86.50,
      compare_price: 100.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 36
    },
    {
      id: 'p0000001-0000-0000-0000-000000000037',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '6944 Diamonds',
      sku: 'MLBB-GEN-6944',
      provider_product_code: 'mlbb_6944',
      description: '6944 Diamonds',
      price: 97.50,
      compare_price: 112.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 37
    },
    {
      id: 'p0000001-0000-0000-0000-000000000038',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '7727 Diamonds',
      sku: 'MLBB-GEN-7727',
      provider_product_code: 'mlbb_7727',
      description: '7727 Diamonds',
      price: 107.50,
      compare_price: 125.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 38
    },
    {
      id: 'p0000001-0000-0000-0000-000000000039',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '8433 Diamonds',
      sku: 'MLBB-GEN-8433',
      provider_product_code: 'mlbb_8433',
      description: '8433 Diamonds',
      price: 116.80,
      compare_price: 135.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 39
    },
    {
      id: 'p0000001-0000-0000-0000-000000000040',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '9288 Diamonds',
      sku: 'MLBB-GEN-9288',
      provider_product_code: 'mlbb_9288',
      description: '9288 Diamonds',
      price: 125.00,
      compare_price: 145.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 40
    },
    {
      id: 'p0000001-0000-0000-0000-000000000041',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '10080 Diamonds',
      sku: 'MLBB-GEN-10080',
      description: '10080 Diamonds',
      price: 137.50,
      compare_price: 160.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 41
    },
    {
      id: 'p0000001-0000-0000-0000-000000000042',
      game_id: 'g0000001-0000-0000-0000-000000000001',
      section: 'GENERAL',
      name: '10700 Diamonds',
      sku: 'MLBB-GEN-10700',
      provider_product_code: 'mlbb_10700',
      description: '10700 Diamonds',
      price: 150.50,
      compare_price: 175.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 42
    },

    // Free Fire KH/SG Packages (Screenshot 5)
    // BEST SELLING
    {
      id: 'p0000003-0000-0000-0000-000000000001',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'BEST SELLING',
      name: 'Monthly',
      sku: 'FF-MONTHLY',
      provider_product_code: 'free-fire-kh-instant_monthly',
      description: 'Monthly Pass VIP',
      price: 7.79,
      compare_price: 9.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'HOT',
      sort_order: 1
    },
    {
      id: 'p0000003-0000-0000-0000-000000000002',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'BEST SELLING',
      name: 'Weekly Lite',
      sku: 'FF-W-LITE',
      provider_product_code: 'free-fire-kh-instant_weeklylite',
      description: 'Weekly Lite Membership',
      price: 0.45,
      compare_price: 0.60,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 2
    },
    {
      id: 'p0000003-0000-0000-0000-000000000003',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'BEST SELLING',
      name: 'Weekly Pass',
      sku: 'FF-W-PASS',
      provider_product_code: 'free-fire-kh-instant_weekly',
      description: 'Weekly Diamond Membership',
      price: 1.69,
      compare_price: 2.10,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'BEST SELLING',
      sort_order: 3
    },
    {
      id: 'p0000003-0000-0000-0000-000000000004',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'BEST SELLING',
      name: '3in1',
      sku: 'FF-3IN1',
      description: '3in1 Combo Pack',
      price: 9.95,
      compare_price: 12.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: 'COMBO',
      sort_order: 4
    },
    // Free Fire GENERAL
    {
      id: 'p0000003-0000-0000-0000-000000000005',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'GENERAL',
      name: '25 Daimond',
      sku: 'FF-25',
      provider_product_code: 'free-fire-kh-instant_25',
      description: '25 Diamonds',
      price: 0.30,
      compare_price: 0.40,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 5
    },
    {
      id: 'p0000003-0000-0000-0000-000000000006',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'GENERAL',
      name: '100 Daimond',
      sku: 'FF-100',
      provider_product_code: 'free-fire-kh-instant_100',
      description: '100 Diamonds',
      price: 0.99,
      compare_price: 1.20,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 6
    },
    {
      id: 'p0000003-0000-0000-0000-000000000007',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'GENERAL',
      name: '310 Daimond',
      sku: 'FF-310',
      provider_product_code: 'free-fire-kh-instant_310',
      description: '310 Diamonds',
      price: 2.85,
      compare_price: 3.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 7
    },
    {
      id: 'p0000003-0000-0000-0000-000000000008',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'GENERAL',
      name: '520 Daimond',
      sku: 'FF-520',
      provider_product_code: 'free-fire-kh-instant_520',
      description: '520 Diamonds',
      price: 4.85,
      compare_price: 5.80,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 8
    },
    {
      id: 'p0000003-0000-0000-0000-000000000009',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'GENERAL',
      name: '1060 Daimond',
      sku: 'FF-1060',
      provider_product_code: 'free-fire-kh-instant_1060',
      description: '1060 Diamonds',
      price: 9.30,
      compare_price: 11.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 9
    },
    {
      id: 'p0000003-0000-0000-0000-000000000010',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'GENERAL',
      name: '2180 Daimond',
      sku: 'FF-2180',
      provider_product_code: 'free-fire-kh-instant_2180',
      description: '2180 Diamonds',
      price: 18.90,
      compare_price: 22.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 10
    },
    {
      id: 'p0000003-0000-0000-0000-000000000011',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'GENERAL',
      name: '5600 Daimond',
      sku: 'FF-5600',
      provider_product_code: 'free-fire-kh-instant_5600',
      description: '5600 Diamonds',
      price: 47.99,
      compare_price: 55.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 11
    },
    {
      id: 'p0000003-0000-0000-0000-000000000012',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'GENERAL',
      name: '11500 Daimond',
      sku: 'FF-11500',
      provider_product_code: 'free-fire-kh-instant_11500',
      description: '11500 Diamonds',
      price: 94.99,
      compare_price: 110.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 12
    },
    // Free Fire RECOMMEND
    {
      id: 'p0000003-0000-0000-0000-000000000013',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'RECOMMEND',
      name: 'Level Up (Lv15)',
      sku: 'FF-LV15',
      provider_product_code: 'free-fire-kh-instant_level_up_package_level_15',
      description: 'Level Up Pass Lv15',
      price: 0.79,
      compare_price: 1.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 13
    },
    {
      id: 'p0000003-0000-0000-0000-000000000014',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'RECOMMEND',
      name: 'Level Up (Lv25)',
      sku: 'FF-LV25',
      provider_product_code: 'free-fire-kh-instant_level_up_package_level_25',
      description: 'Level Up Pass Lv25',
      price: 0.79,
      compare_price: 1.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 14
    },
    {
      id: 'p0000003-0000-0000-0000-000000000015',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'RECOMMEND',
      name: 'Level Up (Lv30)',
      sku: 'FF-LV30',
      provider_product_code: 'free-fire-kh-instant_level_up_package_level_30',
      description: 'Level Up Pass Lv30',
      price: 1.19,
      compare_price: 1.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 15
    },
    {
      id: 'p0000003-0000-0000-0000-000000000016',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'RECOMMEND',
      name: 'Level Up(Lv10)',
      sku: 'FF-LV10',
      provider_product_code: 'free-fire-kh-instant_level_up_package_level_10',
      description: 'Level Up Pass Lv10',
      price: 0.79,
      compare_price: 1.00,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: '★ LV10',
      sort_order: 16
    },
    {
      id: 'p0000003-0000-0000-0000-000000000017',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'RECOMMEND',
      name: 'Level Up(Lv20)',
      sku: 'FF-LV20',
      provider_product_code: 'free-fire-kh-instant_level_up_package_level_20',
      description: 'Level Up Pass Lv20',
      price: 0.85,
      compare_price: 1.10,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 17
    },
    {
      id: 'p0000003-0000-0000-0000-000000000018',
      game_id: 'g0000003-0000-0000-0000-000000000003',
      section: 'RECOMMEND',
      name: '150 Diamond',
      sku: 'FF-150',
      description: '150 Diamonds',
      price: 1.20,
      compare_price: 1.50,
      currency: 'USD',
      stock_type: 'unlimited',
      stock_quantity: 9999,
      auto_delivery: true,
      badge: null,
      sort_order: 18
    },

    // Roblox packages
    {
      id: 'p0000005-0000-0000-0000-000000000001',
      game_id: 'g0000005-0000-0000-0000-000000000005',
      section: 'BEST SELLING',
      name: '800 Robux Voucher Code',
      sku: 'RBLX-800',
      description: 'Digital redeem code for 800 Robux',
      price: 9.99,
      compare_price: 11.99,
      currency: 'USD',
      stock_type: 'digital_code',
      stock_quantity: 10,
      auto_delivery: true,
      badge: 'VOUCHER',
      image_url: '/assets/games/roblox.png',
      sort_order: 1
    },
    {
      id: 'p0000005-0000-0000-0000-000000000002',
      game_id: 'g0000005-0000-0000-0000-000000000005',
      section: 'GENERAL',
      name: '2000 Robux Voucher Code',
      sku: 'RBLX-2000',
      description: 'Digital redeem code for 2000 Robux',
      price: 24.50,
      compare_price: 28.00,
      currency: 'USD',
      stock_type: 'digital_code',
      stock_quantity: 5,
      auto_delivery: true,
      badge: 'BEST VALUE',
      image_url: '/assets/games/roblox.png',
      sort_order: 2
    },
    ...telegramPackages.map(pkg => ({ ...pkg, id: pkg.sku, game_id: 'g-telegram', created_at: new Date().toISOString() })),
    ...rosPackages.map(pkg => ({ ...pkg, id: pkg.sku, game_id: 'g-ros-legacy', created_at: new Date().toISOString() })),
    // ---- Extended catalog packages ----
    // Free Fire Global
    {
      id: 'p0000007-0000-0000-0000-000000000001',
      game_id: 'g0000007-0000-0000-0000-000000000007',
      section: 'GENERAL',
      name: '100 Diamonds',
      sku: 'FFG-100',
      description: '100 Free Fire Diamonds',
      price: 0.99, compare_price: 1.20, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000007-0000-0000-0000-000000000002',
      game_id: 'g0000007-0000-0000-0000-000000000007',
      section: 'GENERAL',
      name: '310 Diamonds',
      sku: 'FFG-310',
      description: '310 Free Fire Diamonds',
      price: 2.85, compare_price: 3.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 2
    },
    {
      id: 'p0000007-0000-0000-0000-000000000003',
      game_id: 'g0000007-0000-0000-0000-000000000007',
      section: 'GENERAL',
      name: '520 Diamonds',
      sku: 'FFG-520',
      description: '520 Free Fire Diamonds',
      price: 4.85, compare_price: 5.80, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'POPULAR', sort_order: 3
    },
    {
      id: 'p0000007-0000-0000-0000-000000000004',
      game_id: 'g0000007-0000-0000-0000-000000000007',
      section: 'BEST SELLING',
      name: 'Weekly Membership',
      sku: 'FFG-WEEKLY',
      provider_product_code: 'ff_global_weekly_membership',
      description: 'Free Fire Weekly Membership',
      price: 1.69, compare_price: 2.10, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'BEST SELLING', sort_order: 4
    },
    // Valorant
    {
      id: 'p0000008-0000-0000-0000-000000000001',
      game_id: 'g0000008-0000-0000-0000-000000000008',
      section: 'GENERAL',
      name: '475 VP',
      sku: 'VAL-475',
      provider_product_code: 'valorant_kh_475_vp',
      description: '475 Valorant Points',
      price: 4.99, compare_price: 5.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000008-0000-0000-0000-000000000002',
      game_id: 'g0000008-0000-0000-0000-000000000008',
      section: 'GENERAL',
      name: '1000 VP',
      sku: 'VAL-1000',
      provider_product_code: 'valorant_kh_1000_vp',
      description: '1000 Valorant Points',
      price: 9.99, compare_price: 11.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'POPULAR', sort_order: 2
    },
    {
      id: 'p0000008-0000-0000-0000-000000000003',
      game_id: 'g0000008-0000-0000-0000-000000000008',
      section: 'GENERAL',
      name: '2050 VP',
      sku: 'VAL-2050',
      provider_product_code: 'valorant_kh_2050_vp',
      description: '2050 Valorant Points',
      price: 19.99, compare_price: 22.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 3
    },
    {
      id: 'p0000008-0000-0000-0000-000000000004',
      game_id: 'g0000008-0000-0000-0000-000000000008',
      section: 'BEST SELLING',
      name: '3650 VP',
      sku: 'VAL-3650',
      provider_product_code: 'valorant_kh_3650_vp',
      description: '3650 Valorant Points',
      price: 34.99, compare_price: 39.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'BEST VALUE', sort_order: 4
    },
    // Call of Duty Mobile
    {
      id: 'p0000009-0000-0000-0000-000000000001',
      game_id: 'g0000009-0000-0000-0000-000000000009',
      section: 'GENERAL',
      name: '80 CP',
      sku: 'CODM-80',
      description: '80 COD Points',
      price: 0.99, compare_price: 1.20, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000009-0000-0000-0000-000000000002',
      game_id: 'g0000009-0000-0000-0000-000000000009',
      section: 'GENERAL',
      name: '420 CP',
      sku: 'CODM-420',
      description: '420 COD Points',
      price: 4.99, compare_price: 5.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'POPULAR', sort_order: 2
    },
    {
      id: 'p0000009-0000-0000-0000-000000000003',
      game_id: 'g0000009-0000-0000-0000-000000000009',
      section: 'GENERAL',
      name: '880 CP',
      sku: 'CODM-880',
      description: '880 COD Points',
      price: 9.99, compare_price: 11.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 3
    },
    {
      id: 'p0000009-0000-0000-0000-000000000004',
      game_id: 'g0000009-0000-0000-0000-000000000009',
      section: 'BEST SELLING',
      name: '2400 CP',
      sku: 'CODM-2400',
      description: '2400 COD Points',
      price: 24.99, compare_price: 28.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'BEST VALUE', sort_order: 4
    },
    // Genshin Impact
    {
      id: 'p0000010-0000-0000-0000-000000000001',
      game_id: 'g0000010-0000-0000-0000-000000000010',
      section: 'GENERAL',
      name: '60 Genesis Crystals',
      sku: 'GI-60',
      provider_product_code: 'genshin_60',
      description: '60 Genesis Crystals',
      price: 0.99, compare_price: 1.20, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000010-0000-0000-0000-000000000002',
      game_id: 'g0000010-0000-0000-0000-000000000010',
      section: 'GENERAL',
      name: '300 + 30 Crystals',
      sku: 'GI-330',
      provider_product_code: 'genshin_330',
      description: '330 Genesis Crystals',
      price: 4.99, compare_price: 5.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'POPULAR', sort_order: 2
    },
    {
      id: 'p0000010-0000-0000-0000-000000000003',
      game_id: 'g0000010-0000-0000-0000-000000000010',
      section: 'GENERAL',
      name: '980 + 110 Crystals',
      sku: 'GI-1090',
      provider_product_code: 'genshin_1090',
      description: '1090 Genesis Crystals',
      price: 14.99, compare_price: 16.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 3
    },
    {
      id: 'p0000010-0000-0000-0000-000000000004',
      game_id: 'g0000010-0000-0000-0000-000000000010',
      section: 'BEST SELLING',
      name: 'Blessing of the Welkin Moon',
      sku: 'GI-WELKIN',
      provider_product_code: 'genshin_blessing',
      description: '30-day Welkin Moon pass',
      price: 4.99, compare_price: 5.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'BEST SELLING', sort_order: 4
    },
    // Honkai: Star Rail
    {
      id: 'p0000011-0000-0000-0000-000000000001',
      game_id: 'g0000011-0000-0000-0000-000000000011',
      section: 'GENERAL',
      name: '60 Oneiric Shards',
      sku: 'HSR-60',
      provider_product_code: 'honkai_star_rail_60',
      description: '60 Oneiric Shards',
      price: 0.99, compare_price: 1.20, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000011-0000-0000-0000-000000000002',
      game_id: 'g0000011-0000-0000-0000-000000000011',
      section: 'GENERAL',
      name: '330 Oneiric Shards',
      sku: 'HSR-330',
      provider_product_code: 'honkai_star_rail_330',
      description: '330 Oneiric Shards',
      price: 4.99, compare_price: 5.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'POPULAR', sort_order: 2
    },
    {
      id: 'p0000011-0000-0000-0000-000000000003',
      game_id: 'g0000011-0000-0000-0000-000000000011',
      section: 'GENERAL',
      name: '1090 Oneiric Shards',
      sku: 'HSR-1090',
      provider_product_code: 'honkai_star_rail_1090',
      description: '1090 Oneiric Shards',
      price: 14.99, compare_price: 16.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 3
    },
    {
      id: 'p0000011-0000-0000-0000-000000000004',
      game_id: 'g0000011-0000-0000-0000-000000000011',
      section: 'BEST SELLING',
      name: 'Express Supply Pass',
      sku: 'HSR-PASS',
      provider_product_code: 'honkai_star_rail_express',
      description: '30-day Express Supply Pass',
      price: 4.99, compare_price: 5.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'BEST SELLING', sort_order: 4
    },
    // Clash of Clans
    {
      id: 'p0000012-0000-0000-0000-000000000001',
      game_id: 'g0000012-0000-0000-0000-000000000012',
      section: 'GENERAL',
      name: '500 Gems',
      sku: 'COC-500',
      description: '500 Clash of Clans Gems',
      price: 4.99, compare_price: 5.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000012-0000-0000-0000-000000000002',
      game_id: 'g0000012-0000-0000-0000-000000000012',
      section: 'GENERAL',
      name: '1200 Gems',
      sku: 'COC-1200',
      description: '1200 Clash of Clans Gems',
      price: 9.99, compare_price: 11.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'POPULAR', sort_order: 2
    },
    {
      id: 'p0000012-0000-0000-0000-000000000003',
      game_id: 'g0000012-0000-0000-0000-000000000012',
      section: 'GENERAL',
      name: '2500 Gems',
      sku: 'COC-2500',
      description: '2500 Clash of Clans Gems',
      price: 19.99, compare_price: 22.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 3
    },
    {
      id: 'p0000012-0000-0000-0000-000000000004',
      game_id: 'g0000012-0000-0000-0000-000000000012',
      section: 'BEST SELLING',
      name: 'Gold Pass',
      sku: 'COC-GOLDPASS',
      description: 'Season Gold Pass',
      price: 6.99, compare_price: 7.99, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'BEST SELLING', sort_order: 4
    },
    // Clash Royale
    {
      id: 'p0000013-0000-0000-0000-000000000001',
      game_id: 'g0000013-0000-0000-0000-000000000013',
      section: 'GENERAL',
      name: '500 Gems',
      sku: 'CR-500',
      description: '500 Clash Royale Gems',
      price: 4.99, compare_price: 5.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000013-0000-0000-0000-000000000002',
      game_id: 'g0000013-0000-0000-0000-000000000013',
      section: 'GENERAL',
      name: '1200 Gems',
      sku: 'CR-1200',
      description: '1200 Clash Royale Gems',
      price: 9.99, compare_price: 11.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'POPULAR', sort_order: 2
    },
    {
      id: 'p0000013-0000-0000-0000-000000000003',
      game_id: 'g0000013-0000-0000-0000-000000000013',
      section: 'GENERAL',
      name: '2500 Gems',
      sku: 'CR-2500',
      description: '2500 Clash Royale Gems',
      price: 19.99, compare_price: 22.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 3
    },
    {
      id: 'p0000013-0000-0000-0000-000000000004',
      game_id: 'g0000013-0000-0000-0000-000000000013',
      section: 'BEST SELLING',
      name: 'Pass Royale',
      sku: 'CR-PASS',
      description: 'Season Pass Royale',
      price: 5.99, compare_price: 6.99, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'BEST SELLING', sort_order: 4
    },
    ...hokPackages.map(pkg => ({
      ...pkg, id: pkg.sku, game_id: 'g0000014-0000-0000-0000-000000000014', created_at: new Date().toISOString()
    })),
    // TikTok Coins
    {
      id: 'p0000015-0000-0000-0000-000000000001',
      game_id: 'g0000015-0000-0000-0000-000000000015',
      section: 'GENERAL',
      name: '100 Coins',
      sku: 'TT-100',
      description: '100 TikTok Coins',
      price: 1.29, compare_price: 1.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000015-0000-0000-0000-000000000002',
      game_id: 'g0000015-0000-0000-0000-000000000015',
      section: 'GENERAL',
      name: '500 Coins',
      sku: 'TT-500',
      description: '500 TikTok Coins',
      price: 5.99, compare_price: 6.99, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'POPULAR', sort_order: 2
    },
    {
      id: 'p0000015-0000-0000-0000-000000000003',
      game_id: 'g0000015-0000-0000-0000-000000000015',
      section: 'GENERAL',
      name: '1000 Coins',
      sku: 'TT-1000',
      description: '1000 TikTok Coins',
      price: 11.99, compare_price: 13.50, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: null, sort_order: 3
    },
    {
      id: 'p0000015-0000-0000-0000-000000000004',
      game_id: 'g0000015-0000-0000-0000-000000000015',
      section: 'BEST SELLING',
      name: '5000 Coins',
      sku: 'TT-5000',
      description: '5000 TikTok Coins',
      price: 55.99, compare_price: 62.00, currency: 'USD',
      stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true, badge: 'BEST VALUE', sort_order: 4
    },
    // Steam Wallet (digital gift codes)
    {
      id: 'p0000016-0000-0000-0000-000000000001',
      game_id: 'g0000016-0000-0000-0000-000000000016',
      section: 'GENERAL',
      name: '$5 Steam Wallet',
      sku: 'STEAM-5',
      description: 'Steam Wallet gift code worth $5',
      price: 5.29, compare_price: 5.50, currency: 'USD',
      stock_type: 'digital_code', stock_quantity: 5, auto_delivery: true, badge: null, sort_order: 1
    },
    {
      id: 'p0000016-0000-0000-0000-000000000002',
      game_id: 'g0000016-0000-0000-0000-000000000016',
      section: 'GENERAL',
      name: '$10 Steam Wallet',
      sku: 'STEAM-10',
      description: 'Steam Wallet gift code worth $10',
      price: 10.49, compare_price: 11.00, currency: 'USD',
      stock_type: 'digital_code', stock_quantity: 5, auto_delivery: true, badge: 'POPULAR', sort_order: 2
    },
    {
      id: 'p0000016-0000-0000-0000-000000000003',
      game_id: 'g0000016-0000-0000-0000-000000000016',
      section: 'BEST SELLING',
      name: '$20 Steam Wallet',
      sku: 'STEAM-20',
      description: 'Steam Wallet gift code worth $20',
      price: 20.79, compare_price: 22.00, currency: 'USD',
      stock_type: 'digital_code', stock_quantity: 5, auto_delivery: true, badge: 'BEST VALUE', sort_order: 3
    }
  ],
  stock_items: [
    {
      id: 's0000001-0000-0000-0000-000000000001',
      package_id: 'p0000004-0000-0000-0000-000000000001',
      code: 'RBLX-800-A93K-4819-PL91',
      status: 'available',
      sold_order_id: null,
      created_at: new Date().toISOString()
    },
    {
      id: 's0000001-0000-0000-0000-000000000002',
      package_id: 'p0000004-0000-0000-0000-000000000001',
      code: 'RBLX-800-B21X-9948-MV77',
      status: 'available',
      sold_order_id: null,
      created_at: new Date().toISOString()
    },
    {
      id: 's0000001-0000-0000-0000-000000000003',
      package_id: 'p0000004-0000-0000-0000-000000000001',
      code: 'RBLX-800-C44Z-1029-KL88',
      status: 'available',
      sold_order_id: null,
      created_at: new Date().toISOString()
    },
    // Steam Wallet digital codes
    { id: 's0000016-0000-0000-0000-000000000001', package_id: 'p0000016-0000-0000-0000-000000000001', code: 'STEAM5-A1B2-C3D4', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000002', package_id: 'p0000016-0000-0000-0000-000000000001', code: 'STEAM5-E5F6-G7H8', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000003', package_id: 'p0000016-0000-0000-0000-000000000001', code: 'STEAM5-J9K1-L2M3', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000004', package_id: 'p0000016-0000-0000-0000-000000000001', code: 'STEAM5-N4P5-Q6R7', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000005', package_id: 'p0000016-0000-0000-0000-000000000001', code: 'STEAM5-S8T9-U1V2', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000006', package_id: 'p0000016-0000-0000-0000-000000000002', code: 'STEAM10-W3X4-Y5Z6', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000007', package_id: 'p0000016-0000-0000-0000-000000000002', code: 'STEAM10-A7B8-C9D1', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000008', package_id: 'p0000016-0000-0000-0000-000000000002', code: 'STEAM10-E2F3-G4H5', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000009', package_id: 'p0000016-0000-0000-0000-000000000002', code: 'STEAM10-J6K7-L8M9', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000010', package_id: 'p0000016-0000-0000-0000-000000000002', code: 'STEAM10-N1P2-Q3R4', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000011', package_id: 'p0000016-0000-0000-0000-000000000003', code: 'STEAM20-S5T6-U7V8', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000012', package_id: 'p0000016-0000-0000-0000-000000000003', code: 'STEAM20-W9X1-Y2Z3', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000013', package_id: 'p0000016-0000-0000-0000-000000000003', code: 'STEAM20-A4B5-C6D7', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000014', package_id: 'p0000016-0000-0000-0000-000000000003', code: 'STEAM20-E8F9-G1H2', status: 'available', sold_order_id: null, created_at: new Date().toISOString() },
    { id: 's0000016-0000-0000-0000-000000000015', package_id: 'p0000016-0000-0000-0000-000000000003', code: 'STEAM20-J3K4-L5M6', status: 'available', sold_order_id: null, created_at: new Date().toISOString() }
  ],
  coupons: [
    {
      id: 'c0000001-0000-0000-0000-000000000001',
      code: 'DARATOPUP',
      description: 'Exclusive launch discount of $1.00 on orders over $5.00',
      discount_type: 'fixed',
      discount_value: 1.00,
      minimum_amount: 5.00,
      maximum_discount: 1.00,
      usage_limit: 500,
      per_user_limit: 2,
      usage_count: 0,
      active: true,
      expires_at: '2028-12-31T23:59:59Z'
    },
    {
      id: 'c0000001-0000-0000-0000-000000000002',
      code: 'WELCOME10',
      description: '10% discount on first orders above $3.00',
      discount_type: 'percentage',
      discount_value: 10.00,
      minimum_amount: 3.00,
      maximum_discount: 3.00,
      usage_limit: 1000,
      per_user_limit: 1,
      usage_count: 0,
      active: true,
      expires_at: '2028-12-31T23:59:59Z'
    }
  ],
  orders: [],
  payments: [],
  notifications: [],
  support_tickets: [],
  activity_logs: [],
  settings: {
    site_settings: {
      site_name: 'MEOW STORE',
      tagline: 'Fast, Secure & Automated Game Top-Ups in Cambodia',
      logo_url: '/assets/genz-logo.png',
      support_email: 'support@genzshop.com',
      support_phone: '+855 12 345 678',
      telegram_link: 'https://t.me/genzshop_official',
      facebook_link: 'https://facebook.com/genzshop',
      currency: 'USD',
      khmer_riel_rate: 4100,
      maintenance_mode: false,
      registration_enabled: true,
      google_login_enabled: true,
      aba_payway_enabled: false,
      khqr_enabled: true,
      auto_delivery_enabled: true,
      working_hours: '24/7 Automated Top-Up System'
    },
    payment_settings: {
      active_methods: ['cutluy'],
      aba_sandbox: true,
      fee_percentage: 0,
      min_topup: 0.50,
      max_topup: 500.00
    },
    telegram_settings: {
      bot_token: process.env.TELEGRAM_BOT_TOKEN || '',
      bot_username: process.env.TELEGRAM_BOT_USERNAME || 'sabitopro_bot',
      admin_chat_id: process.env.TELEGRAM_CHAT_ID || '',
      admin_usernames: process.env.TELEGRAM_ADMIN_USERNAMES || 'admin, rosv2',
      admin_ids: process.env.TELEGRAM_ADMIN_IDS || '',
      login_enabled: true,
      notifications_enabled: true
    }
  }
};

export const getSupabase = () => supabaseClient;
export const isUsingLiveSupabase = () => isLiveSupabase;
export const db = fallbackStore;

// --- Fallback store persistence -------------------------------------------
// Admin-created games/packages/images (and orders/users) live in memory only,
// so a backend restart used to wipe them. Persist the store to disk so local
// data survives restarts. Disabled automatically when live Supabase is used.
const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'fallback-db.json');

const loadPersistedStore = () => {
  try {
    if (!fs.existsSync(DB_FILE)) return;
    const saved = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (!saved || typeof saved !== 'object') return;

    for (const key of Object.keys(saved)) {
      const savedValue = saved[key];
      const seedValue = fallbackStore[key];

      if (Array.isArray(savedValue) && Array.isArray(seedValue)) {
        // Keep saved data, then append any newly seeded items that are missing.
        const savedIds = new Set(savedValue.map((item) => item && item.id).filter(Boolean));
        fallbackStore[key] = [
          ...savedValue,
          ...seedValue.filter((item) => !item || !item.id || !savedIds.has(item.id))
        ];
      } else if (
        savedValue && typeof savedValue === 'object' && !Array.isArray(savedValue) &&
        seedValue && typeof seedValue === 'object' && !Array.isArray(seedValue)
      ) {
        fallbackStore[key] = { ...seedValue, ...savedValue };
      } else {
        fallbackStore[key] = savedValue;
      }
    }

    logger.info('Loaded persisted fallback store from disk', { file: DB_FILE });
  } catch (err) {
    logger.warn('Could not load persisted fallback store', { error: err.message });
  }
};

let persistTimer = null;

const writeStoreNow = () => {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(fallbackStore), 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch (err) {
    logger.warn('Could not persist fallback store', { error: err.message });
  }
};

export const persistFallbackStore = () => {
  if (isLiveSupabase) return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    writeStoreNow();
  }, 150);
  if (persistTimer.unref) persistTimer.unref();
};

if (!isLiveSupabase) {
  const seedPackages = new Map(fallbackStore.packages.map(p => [p.id, p]));
  loadPersistedStore();
  for (const pkg of fallbackStore.packages) {
    const seed = seedPackages.get(pkg.id);
    if (!pkg.provider_product_code && seed?.provider_product_code && pkg.sku === seed.sku &&
        pkg.game_id === seed.game_id && pkg.name === seed.name && pkg.stock_type === seed.stock_type) {
      pkg.provider_product_code = seed.provider_product_code;
    }
  }
  // Make sure pending writes land on disk when the process stops.
  process.on('exit', () => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
      writeStoreNow();
    }
  });
  process.on('SIGINT', () => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
      writeStoreNow();
    }
    process.exit(0);
  });
}
