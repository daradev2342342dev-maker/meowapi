import crypto from 'crypto';
import axios from 'axios';
import { config } from '../config/app.js';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';

// In-Memory Storage for dynamic OTPs and QR/Bot Login Sessions
const otpStore = new Map(); // sessionId -> { otp, user, expiresAt, attempts }
const sessionStore = new Map(); // sessionId -> { status, user, token, createdAt, expiresAt }

// Auto-cleanup expired OTPs and sessions every 2 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, val] of otpStore.entries()) {
    if (val.expiresAt < now) otpStore.delete(key);
  }
  for (const [key, val] of sessionStore.entries()) {
    if (val.expiresAt < now) sessionStore.delete(key);
  }
}, 120000).unref();

export const telegramService = {
  /**
   * Get Telegram settings merging database settings and environment variables
   */
  async getSettings() {
    let dbSettings = null;
    try {
      if (isUsingLiveSupabase()) {
        const supabase = getSupabase();
        const { data } = await supabase.from('settings').select('value').eq('key', 'telegram_settings').maybeSingle();
        if (data?.value) dbSettings = data.value;
      } else if (db.settings?.telegram_settings) {
        dbSettings = db.settings.telegram_settings;
      }
    } catch (err) {
      logger.warn('Failed to read telegram_settings from database, using env defaults', { error: err.message });
    }

    const botToken = dbSettings?.bot_token || config.telegram.botToken || '';
    const chatId = dbSettings?.admin_chat_id || config.telegram.chatId || '';
    const botUsername = dbSettings?.bot_username || config.telegram.botUsername || 'GenzShopAdminBot';
    
    let adminUsernames = [...config.telegram.adminUsernames];
    if (dbSettings?.admin_usernames) {
      const parsed = String(dbSettings.admin_usernames)
        .split(',')
        .map(u => u.trim().replace('@', '').toLowerCase())
        .filter(Boolean);
      adminUsernames = Array.from(new Set([...adminUsernames, ...parsed]));
    }

    let adminIds = [...config.telegram.adminIds];
    if (dbSettings?.admin_ids) {
      const parsedIds = String(dbSettings.admin_ids)
        .split(',')
        .map(id => id.trim())
        .filter(Boolean);
      adminIds = Array.from(new Set([...adminIds, ...parsedIds]));
    }

    return {
      botToken,
      chatId,
      botUsername: botUsername.replace('@', ''),
      adminUsernames,
      adminIds,
      loginEnabled: dbSettings?.login_enabled !== false,
      notificationsEnabled: dbSettings?.notifications_enabled !== false,
      isConfigured: Boolean(botToken && (chatId || adminUsernames.length > 0))
    };
  },

  /**
   * Send a direct message via Telegram Bot API
   */
  async sendMessage(chatId, text, options = {}) {
    try {
      const settings = await this.getSettings();
      const token = options.botToken || settings.botToken;
      const targetChatId = chatId || options.chatId || settings.chatId;

      if (!token || !targetChatId) {
        logger.warn('Telegram sendMessage skipped: Bot Token or Chat ID not configured');
        return { success: false, error: 'TELEGRAM_NOT_CONFIGURED' };
      }

      const url = `https://api.telegram.org/bot${token}/sendMessage`;
      const response = await axios.post(url, {
        chat_id: targetChatId,
        text,
        parse_mode: options.parseMode || 'HTML',
        disable_web_page_preview: options.disablePreview !== false,
        reply_markup: options.replyMarkup
      }, { timeout: 10000 });

      return { success: true, data: response.data };
    } catch (err) {
      logger.error('Telegram Bot sendMessage error:', {
        message: err.response?.data?.description || err.message
      });
      return {
        success: false,
        error: err.response?.data?.description || err.message
      };
    }
  },

  /**
   * Verify Telegram Login Widget Hash (Standard Telegram OAuth)
   */
  async verifyWidgetAuth(authData) {
    if (!authData || !authData.id) {
      return { isValid: false, reason: 'MISSING_TELEGRAM_DATA' };
    }

    const settings = await this.getSettings();
    const botToken = settings.botToken;

    if (isUsingLiveSupabase() && (!botToken || !authData.hash || !Number.isFinite(Number(authData.auth_date)) ||
        Math.abs(Date.now()/1000 - Number(authData.auth_date)) > 86400)) {
      return { isValid: false, reason: 'SIGNED_TELEGRAM_LOGIN_REQUIRED' };
    }
    // Check if auth_date is within 24 hours (86400s)
    const nowSec = Math.floor(Date.now() / 1000);
    if (authData.auth_date && (nowSec - Number(authData.auth_date) > 86400)) {
      return { isValid: false, reason: 'TELEGRAM_AUTH_EXPIRED' };
    }

    // If bot token is provided, perform strict HMAC-SHA256 signature verification
    if (botToken && authData.hash) {
      try {
        const { hash, ...dataToCheck } = authData;
        const checkString = Object.keys(dataToCheck)
          .sort()
          .map(k => `${k}=${dataToCheck[k]}`)
          .join('\n');

        const secretKey = crypto.createHash('sha256').update(botToken).digest();
        const calculatedHmac = crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');

        if (calculatedHmac !== hash) {
          logger.warn('Telegram widget HMAC mismatch');
          return { isValid: false, reason: 'INVALID_TELEGRAM_SIGNATURE' };
        }
      } catch (e) {
        logger.error('Telegram hash calculation error', { error: e.message });
        return { isValid: false, reason: 'SIGNATURE_CHECK_ERROR' };
      }
    }

    // Check Admin Privilege
    const isAuthorized = await this.isAuthorizedAdmin({
      id: String(authData.id),
      username: authData.username || '',
      first_name: authData.first_name || '',
      last_name: authData.last_name || ''
    });

    if (!isAuthorized.isAdmin) {
      return {
        isValid: false,
        reason: 'UNAUTHORIZED_ADMIN',
        message: `Access Denied: Telegram user @${authData.username || authData.id} is not configured as an authorized administrator.`
      };
    }

    return {
      isValid: true,
      adminUser: isAuthorized.adminProfile,
      telegramData: authData
    };
  },

  /**
   * Check if a Telegram identity corresponds to an authorized Admin / Super Admin
   */
  async isAuthorizedAdmin(telegramUser) {
    const settings = await this.getSettings();
    const tgId = String(telegramUser.id || '').trim();
    const tgUsername = (telegramUser.username || '').replace('@', '').toLowerCase().trim();

    // 1. Check configured Telegram Admin IDs or Usernames
    const matchByUsername = tgUsername && settings.adminUsernames.includes(tgUsername);
    const matchById = tgId && (settings.adminIds.includes(tgId) || String(settings.chatId) === tgId);

    // 2. Look up existing profile in Database or Fallback Store
    let matchedProfile = null;

    if (isUsingLiveSupabase()) {
      const byId = /^\d+$/.test(tgId);
      if (telegramUser.id !== telegramUser.username && !byId) return { isAdmin: false };
      const { data } = await getSupabase().from('profiles').select('*')
        .eq(byId ? 'telegram_id' : 'telegram_username', byId ? tgId : tgUsername)
        .eq('is_active', true).in('role', ['super_admin','admin','staff']).maybeSingle();
      return data ? { isAdmin: true, adminProfile: data } : { isAdmin: false };
    }

    if (!matchedProfile) {
      matchedProfile = db.profiles.find(p =>
        (p.role === 'super_admin' || p.role === 'admin' || p.role === 'staff') &&
        (
          (p.username && p.username.toLowerCase() === tgUsername) ||
          (p.telegram_username && p.telegram_username.toLowerCase() === tgUsername) ||
          (p.telegram_id && String(p.telegram_id) === tgId) ||
          (tgUsername && p.email && p.email.toLowerCase().startsWith(tgUsername))
        )
      );
    }

    // 3. Fallback: if username or ID explicitly configured as admin in settings, allow / create root admin profile
    if ((matchByUsername || matchById) && !matchedProfile) {
      const defaultAdmin = db.profiles.find(p => p.role === 'super_admin' || p.role === 'admin');
      matchedProfile = {
        id: defaultAdmin?.id || `admin-tg-${tgId || Date.now()}`,
        username: tgUsername || `admin_${tgId}`,
        email: defaultAdmin?.email || `${tgUsername || tgId}@daratopup.com`,
        full_name: `${telegramUser.first_name || 'Admin'} ${telegramUser.last_name || ''}`.trim() || 'Telegram Administrator',
        role: 'super_admin',
        telegram_id: tgId,
        telegram_username: tgUsername,
        is_active: true,
        email_verified: true,
        avatar_url: telegramUser.photo_url || defaultAdmin?.avatar_url || null,
        created_at: new Date().toISOString()
      };
    }

    // 4. In development/testing environment, if default admin matches
    if (!matchedProfile && (tgUsername === 'admin' || tgUsername === 'rosv2' || matchByUsername || matchById)) {
      matchedProfile = db.profiles.find(p => p.role === 'super_admin' || p.role === 'admin');
    }

    if (matchedProfile && (matchedProfile.role === 'super_admin' || matchedProfile.role === 'admin' || matchedProfile.role === 'staff' || matchByUsername || matchById)) {
      return { isAdmin: true, adminProfile: matchedProfile };
    }

    return { isAdmin: false, adminProfile: null };
  },

  /**
   * Send a 6-digit Telegram Security PIN / OTP to the Admin Telegram Chat
   */
  async sendLoginOtp(identifier) {
    const cleanId = (identifier || '').toLowerCase().replace('@', '').trim();
    const settings = await this.getSettings();

    // Check if target matches an admin
    const checkAdmin = await this.isAuthorizedAdmin({ username: cleanId, id: cleanId });
    if (!checkAdmin.isAdmin && (isUsingLiveSupabase() || (cleanId !== 'admin' && !settings.adminUsernames.includes(cleanId)))) {
      return {
        success: false,
        error: 'UNAUTHORIZED_ADMIN',
        message: `Username or Telegram account '@${cleanId}' is not authorized for Admin login.`
      };
    }

    const adminUser = checkAdmin.adminProfile || db.profiles.find(p => p.role === 'super_admin' || p.role === 'admin');
    const sessionId = `tg_otp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString(); // 6 digits

    // Save to OTP Store (valid for 5 minutes)
    otpStore.set(sessionId, {
      otp: otpCode,
      identifier: cleanId,
      adminUser,
      attempts: 0,
      expiresAt: Date.now() + 5 * 60 * 1000
    });

    const nowFormatted = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    const messageHtml = `
🛡️ <b>GENZ TOPUP - ADMIN LOGIN VERIFICATION</b>
━━━━━━━━━━━━━━━━━━━━━━━
🔑 <b>Your 6-Digit Admin PIN:</b> <code>${otpCode}</code>
⏱️ <b>Expires In:</b> 5 Minutes (${nowFormatted})
👤 <b>Target Admin:</b> <code>${adminUser.username || cleanId}</code>
🌐 <b>Portal:</b> Meow store Administrator Web Panel

<i>⚠️ Do not share this security code with anyone. If you did not request this login, your credentials may be compromised.</i>
    `.trim();

    let sent = false;
    let telegramError = null;

    if (settings.botToken && settings.chatId) {
      const sendRes = await this.sendMessage(settings.chatId, messageHtml);
      sent = sendRes.success;
      if (!sendRes.success) telegramError = sendRes.error;
    }

    if (!sent && isUsingLiveSupabase()) {
      otpStore.delete(sessionId);
      return { success: false, error: 'OTP_UNAVAILABLE', message: 'Could not send Telegram code' };
    }
    return {
      success: true,
      sessionId,
      expiresIn: 300,
      sentToTelegram: sent,
      botUsername: settings.botUsername,
      adminTarget: cleanId,
      // Provide debug OTP if Telegram bot credentials are not yet set so the admin is never locked out
      debugOtp: (!sent || !settings.botToken) ? otpCode : undefined,
      message: sent
        ? `A 6-digit security code has been sent directly to Telegram Bot @${settings.botUsername}.`
        : `Security OTP generated (${otpCode}). Please enter code to login.`
    };
  },

  /**
   * Verify the 6-Digit Telegram PIN
   */
  async verifyLoginOtp(sessionId, inputOtp) {
    if (!sessionId || !inputOtp) {
      return { success: false, error: 'MISSING_DATA', message: 'Session ID and 6-digit OTP are required.' };
    }

    const sessionData = otpStore.get(sessionId);
    if (!sessionData) {
      return { success: false, error: 'OTP_EXPIRED', message: 'Verification code has expired or is invalid. Please request a new code.' };
    }

    if (Date.now() > sessionData.expiresAt) {
      otpStore.delete(sessionId);
      return { success: false, error: 'OTP_EXPIRED', message: 'Verification code has expired. Please request a new code.' };
    }

    sessionData.attempts += 1;
    if (sessionData.attempts > 5) {
      otpStore.delete(sessionId);
      return { success: false, error: 'TOO_MANY_ATTEMPTS', message: 'Too many incorrect attempts. Please request a new code.' };
    }

    const cleanInput = String(inputOtp).trim();
    if (sessionData.otp !== cleanInput) {
      return { success: false, error: 'INVALID_OTP', message: 'Invalid 6-digit security PIN. Please check Telegram.' };
    }

    // Success - clean up OTP
    const verifiedUser = sessionData.adminUser;
    otpStore.delete(sessionId);

    // Send Telegram Alert for successful login
    try {
      this.sendAdminNotification(
        '🔐 Admin Telegram Login Successful',
        `Admin <b>${verifiedUser.username || verifiedUser.email}</b> logged into the Control Panel via Telegram PIN verification.`
      );
    } catch (e) {}

    return {
      success: true,
      user: verifiedUser
    };
  },

  /**
   * Create a direct QR / Bot Deep-Link login session
   */
  async createBotSession() {
    const settings = await this.getSettings();
    const sessionId = `sess_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 min

    sessionStore.set(sessionId, {
      status: 'pending',
      user: null,
      token: null,
      createdAt: Date.now(),
      expiresAt
    });

    const deepLink = `https://t.me/${settings.botUsername}?start=admin_login_${sessionId}`;

    return {
      success: true,
      sessionId,
      botUsername: settings.botUsername,
      deepLink,
      expiresIn: 300
    };
  },

  /**
   * Check status of a Telegram Bot Login Session
   */
  checkBotSession(sessionId) {
    const session = sessionStore.get(sessionId);
    if (!session) {
      return { status: 'expired', error: 'SESSION_NOT_FOUND' };
    }

    if (Date.now() > session.expiresAt) {
      sessionStore.delete(sessionId);
      return { status: 'expired', error: 'SESSION_EXPIRED' };
    }

    if (session.status === 'approved') {
      const { user, token } = session;
      sessionStore.delete(sessionId); // One-time consume
      return { status: 'approved', user, token };
    }

    return { status: 'pending' };
  },

  /**
   * Approve a Telegram Bot Session (called by Bot Webhook or Direct Bot confirmation)
   */
  async approveBotSession(sessionId, telegramUser, generateTokenFn) {
    const session = sessionStore.get(sessionId);
    if (!session || Date.now() > session.expiresAt) {
      return { success: false, error: 'SESSION_EXPIRED' };
    }

    const checkAdmin = await this.isAuthorizedAdmin(telegramUser);
    if (!checkAdmin.isAdmin) {
      return { success: false, error: 'UNAUTHORIZED_ADMIN' };
    }

    const user = checkAdmin.adminProfile;
    const token = generateTokenFn(user);

    session.status = 'approved';
    session.user = user;
    session.token = token;

    // Send confirmation in Telegram
    if (telegramUser.id) {
      this.sendMessage(telegramUser.id, `✅ <b>Admin Login Approved!</b>\nYou have successfully logged in to the GENZ Control Panel.`);
    }

    return { success: true, user, token };
  },

  /**
   * Send Admin Notification Alert to Telegram Admin Chat
   */
  async sendAdminNotification(title, message, emoji = '⚡') {
    const settings = await this.getSettings();
    if (!settings.notificationsEnabled || !settings.botToken || !settings.chatId) {
      return;
    }

    const time = new Date().toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' });
    const text = `
${emoji} <b>${title}</b>
━━━━━━━━━━━━━━━━━━━━
${message}

🕒 <b>Time (Cambodia):</b> <code>${time}</code>
    `.trim();

    this.sendMessage(settings.chatId, text).catch(() => {});
  },

  /**
   * Test Telegram connection with custom or stored credentials
   */
  async testConnection(botToken, chatId) {
    const settings = await this.getSettings();
    const tokenToUse = botToken || settings.botToken;
    const chatIdToUse = chatId || settings.chatId;

    if (!tokenToUse || !chatIdToUse) {
      return {
        success: false,
        message: 'Bot Token and Admin Chat ID must be provided to test the Telegram bot connection.'
      };
    }

    const testMessage = `
⚡ <b>GENZ TOPUP - TELEGRAM BOT TEST SUCCESSFUL!</b>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✅ <b>Status:</b> Operational & Connected
🤖 <b>Bot:</b> @${settings.botUsername || 'AdminBot'}
🛡️ <b>Admin Login & Alerts:</b> Active
🕒 <b>Server Timestamp:</b> ${new Date().toISOString()}

<i>Your Telegram Admin Integration is working perfectly across all systems on the website!</i>
    `.trim();

    const res = await this.sendMessage(chatIdToUse, testMessage, { botToken: tokenToUse });
    if (res.success) {
      return {
        success: true,
        message: 'Telegram test message sent successfully! Please check your Telegram chat.'
      };
    } else {
      return {
        success: false,
        message: `Failed to send Telegram message: ${res.error}`
      };
    }
  },

  /**
   * Send New Order Telegram Alert
   */
  async sendOrderNotification(order) {
    if (!order) return;
    const settings = await this.getSettings();
    if (!settings.notificationsEnabled || !settings.botToken || !settings.chatId) return;

    const khr = Math.round(Number(order.total || 0) * 4100).toLocaleString();
    const time = new Date().toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' });

    const text = `
🛍️ <b>NEW TOP-UP ORDER CREATED!</b>
━━━━━━━━━━━━━━━━━━━━━━━━━━
📦 <b>Order ID:</b> <code>#${order.order_id}</code>
🎮 <b>Game:</b> <b>${order.game_name || 'Game Reload'}</b>
💎 <b>Package:</b> ${order.package_name || 'Diamonds'} (x${order.quantity || 1})
👤 <b>Player ID:</b> <code>${order.player_id || 'N/A'}</code> ${order.server_id ? `(Zone: <code>${order.server_id}</code>)` : ''}
🏷️ <b>Nickname:</b> <i>${order.in_game_nickname || order.username || 'Verified'}</i>
💵 <b>Total:</b> <b>$${Number(order.total || 0).toFixed(2)}</b> (${khr} ៛)
💳 <b>Payment:</b> <code>${(order.payment_method || 'cutluy').toUpperCase()}</code>
📊 <b>Status:</b> 🟡 <i>${(order.order_status || 'pending').toUpperCase()}</i>
🕒 <b>Time:</b> ${time}

🤖 <i>Bot: @${settings.botUsername}</i>
    `.trim();

    this.sendMessage(settings.chatId, text).catch(() => {});
  },

  /**
   * Send Delivery Completed Telegram Alert
   */
  async sendDeliveryNotification(order) {
    if (!order) return;
    const settings = await this.getSettings();
    if (!settings.notificationsEnabled || !settings.botToken || !settings.chatId) return;

    const time = new Date().toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' });

    const text = `
🚀 <b>TOP-UP DELIVERED SUCCESSFULLY!</b>
━━━━━━━━━━━━━━━━━━━━━━━━━━
📦 <b>Order ID:</b> <code>#${order.order_id}</code>
🎮 <b>Game:</b> ${order.game_name || 'Game'}
💎 <b>Package:</b> ${order.package_name || 'Package'}
👤 <b>Player ID:</b> <code>${order.player_id || 'N/A'}</code>
✅ <b>Delivery:</b> 🟢 <b>INSTANT COMPLETED</b>
🕒 <b>Delivered At:</b> ${time}

<i>Powered by GENZ Top-Up Automation</i>
    `.trim();

    this.sendMessage(settings.chatId, text).catch(() => {});
  },

  /**
   * Send Support Ticket Telegram Alert
   */
  async sendSupportNotification(ticket) {
    if (!ticket) return;
    const settings = await this.getSettings();
    if (!settings.notificationsEnabled || !settings.botToken || !settings.chatId) return;

    const time = new Date().toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' });

    const text = `
🎫 <b>NEW CUSTOMER SUPPORT INQUIRY!</b>
━━━━━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Customer:</b> ${ticket.name || ticket.email || 'Customer'}
📧 <b>Email:</b> ${ticket.email || 'N/A'}
📱 <b>Phone:</b> ${ticket.phone || 'N/A'}
📑 <b>Subject:</b> <b>${ticket.subject || 'Help Request'}</b>
💬 <b>Message:</b>
<i>"${ticket.message || 'No details'}"</i>

🕒 <b>Received:</b> ${time}
    `.trim();

    this.sendMessage(settings.chatId, text).catch(() => {});
  },

  /**
   * Send Security Incident Telegram Alert
   */
  async sendSecurityAlert(alertData) {
    if (!alertData) return;
    const settings = await this.getSettings();
    if (!settings.botToken || !settings.chatId) return;

    const time = new Date().toLocaleString('en-US', { timeZone: 'Asia/Phnom_Penh' });

    const text = `
🚨 <b>SECURITY ALERT: ${alertData.title || 'SECURITY INCIDENT'}</b>
━━━━━━━━━━━━━━━━━━━━━━━━━━
🛡️ <b>Target/Account:</b> <code>${alertData.identifier || 'N/A'}</code>
🌐 <b>Origin IP:</b> <code>${alertData.ip || 'Unknown'}</code>
⚠️ <b>Failed Attempts:</b> <b>${alertData.attempts || 1}</b>
🔒 <b>Action Taken:</b> <i>${alertData.lockoutDuration || 'Temporary Block'}</i>
🕒 <b>Incident Time:</b> ${time}

<i>GENZ Security Guard • Automated Defense</i>
    `.trim();

    this.sendMessage(settings.chatId, text).catch(() => {});
  }
};
