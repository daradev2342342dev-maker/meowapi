import { productionStorefront } from '../config/origins.js';
import { isDashboardRole, googleOnly, allowSession, verifiedGoogleEmail, linkStoreAdmin } from '../services/googleAdmin.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { config } from '../config/app.js';
import { auditService } from '../services/auditService.js';
import { emailService } from '../services/emailService.js';
import { telegramService } from '../services/telegramService.js';
import { securityService } from '../services/securityService.js';

const generateToken = (user, googleId) => {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
      googleId,
      token_version: user.token_version || 1
    },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
};

export const describeAuth = (req, res) => res.json({
  success: true,
  message: 'Send credentials as JSON in a POST request. Use the returned token for protected routes.',
  data: {
    customerGoogleLogin: { method: 'POST', path: '/api/auth/google', body: {accessToken:'<Supabase Google access token>',adminOnly:false} },
    adminLogin: { method: 'POST', path: '/api/auth/google', body: {accessToken:'<Supabase Google access token>',adminOnly:true} },
    login: { method: 'POST', path: '/api/auth/login', alias: '/api/auth', body: { email: '<email>', password: '<password>' } },
    register: { method: 'POST', path: '/api/auth/register', body: { username: '<username>', email: '<email>', password: '<password>' } },
    profile: { method: 'GET', path: '/api/auth/me', authorization: 'Bearer <token>' }
  }
});

export const register = async (req, res, next) => {
  try {
    const { username, email, password, fullName, phone } = req.body;
    const cleanEmail = email.toLowerCase().trim();

    // Check if user exists
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data: existing, error: lookupError } = await supabase.from('profiles')
        .select('id').eq('email',cleanEmail).maybeSingle();
      if (lookupError) throw lookupError;

      if (existing) {
        return res.status(400).json({
          success: false,
          message: 'An account with this email or username already exists.',
          data: null,
          error: 'USER_EXISTS'
        });
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(password, salt);

      const newProfile = {
        username,
        email: cleanEmail,
        password_hash: passwordHash,
        full_name: fullName || username,
        phone: phone || null,
        role: 'customer',
        wallet_balance: 0.00,
        is_active: true,
        email_verified: false,
        created_at: new Date().toISOString()
      };

      const { data: created, error } = await supabase
        .from('profiles')
        .insert(newProfile)
        .select()
        .single();

      if (error?.code === '23505') return res.status(409).json({ success: false, message: 'Username or email already in use' });
      if (error) throw error;

      const token = generateToken(created);
      delete created.password_hash;
      delete created.two_factor_secret;
      delete created.temp_2fa_secret;

      try {
        emailService.sendWelcomeEmail(created).catch(() => {});
      } catch (e) {}

      return res.status(201).json({
        success: true,
        message: 'Registration successful',
        data: { user: created, token },
        error: null
      });
    }

    // Fallback store
    const existing = db.profiles.find(p => p.email === cleanEmail || p.username === username);
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'An account with this email or username already exists.',
        data: null,
        error: 'USER_EXISTS'
      });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const newProfile = {
      id: `usr-${Date.now()}`,
      username,
      email: cleanEmail,
      password_hash: passwordHash,
      full_name: fullName || username,
      phone: phone || null,
      role: 'customer',
      wallet_balance: 0.00,
      is_active: true,
      email_verified: false,
      saved_accounts: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    db.profiles.push(newProfile);
    const token = generateToken(newProfile);
    const userCopy = { ...newProfile };
    delete userCopy.password_hash;
    delete userCopy.two_factor_secret;
    delete userCopy.temp_2fa_secret;

    try {
      emailService.sendWelcomeEmail(userCopy).catch(() => {});
    } catch (e) {}

    return res.status(201).json({
      success: true,
      message: 'Registration successful',
      data: { user: userCopy, token },
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { email, username, password } = req.body;
    const identifier = (email || username || '').toLowerCase().trim();
    const clientIp = (req.ip || req.connection.remoteAddress || '127.0.0.1').replace(/^.*:/, '');

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email or username and password.',
        data: null,
        error: 'MISSING_CREDENTIALS'
      });
    }

    // 1. Account Lockout & Brute-Force Check
    const lockStatus = securityService.isLocked(identifier, clientIp);
    if (lockStatus.locked) {
      securityService.logSecurityEvent('LOGIN_BLOCKED_LOCKOUT', 'warning', `Rejected login for locked account: ${identifier}`, {
        identifier,
        ip: clientIp,
        remainingSeconds: lockStatus.remainingSeconds
      });
      return res.status(429).json({
        success: false,
        message: lockStatus.reason || 'Account temporarily locked due to too many failed attempts.',
        error: 'ACCOUNT_LOCKED',
        remainingSeconds: lockStatus.remainingSeconds || 900
      });
    }

    let user = null;
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const field = identifier.includes('@') ? 'email' : 'username';
      const { data, error } = await supabase.from('profiles').select('*')
        .ilike(field, identifier.replace(/[\\%_]/g, ch => '\\' + ch)).maybeSingle();
      if (error) throw error;
      user = data;
    } else {
      user = db.profiles.find(p => p.email?.toLowerCase() === identifier || p.username?.toLowerCase() === identifier);
    }

    if (!user) {
      securityService.recordFailedAttempt(identifier, clientIp);
      securityService.logSecurityEvent('LOGIN_FAILED', 'warning', `Failed login attempt for non-existent or invalid user: ${identifier}`, {
        identifier,
        ip: clientIp
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password credentials.',
        data: null,
        error: 'INVALID_CREDENTIALS'
      });
    }

    if (user.is_active === false) {
      return res.status(403).json({
        success: false,
        message: 'Account has been disabled. Please contact support.',
        data: null,
        error: 'ACCOUNT_DISABLED'
      });
    }

    if (googleOnly() && isDashboardRole(user.role)) {
      return res.status(403).json({success:false, error:'GOOGLE_REQUIRED', message:'Use Google to sign in at /admin/login.'});
    }
    let isMatch = false;
    if (user.password_hash) {
      isMatch = await bcrypt.compare(password, user.password_hash);
    }

    if (!isMatch) {
      securityService.recordFailedAttempt(identifier, clientIp);
      securityService.logSecurityEvent('LOGIN_FAILED', 'warning', `Failed password attempt for user: ${identifier}`, {
        identifier,
        ip: clientIp
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password credentials.',
        data: null,
        error: 'INVALID_CREDENTIALS'
      });
    }

    // 2. Two-Factor Authentication Check
    if (user.two_factor_enabled && user.two_factor_secret) {
      const tempToken = jwt.sign(
        { id: user.id, requires2fa: true, role: user.role },
        config.jwt.secret,
        { expiresIn: '5m' }
      );
      securityService.logSecurityEvent('2FA_PROMPT', 'info', `2FA verification challenged for ${identifier}`, {
        identifier,
        ip: clientIp
      });
      return res.status(200).json({
        success: true,
        message: 'Two-factor authentication code required',
        data: {
          requires2fa: true,
          tempToken
        }
      });
    }

    securityService.recordSuccessfulLogin(identifier, clientIp);
    const token = generateToken(user);
    const userCopy = { ...user };
    delete userCopy.password_hash;
    delete userCopy.two_factor_secret;

    if (user.role === 'admin' || user.role === 'super_admin') {
      auditService.logAction({
        adminId: user.id,
        adminUsername: user.username,
        action: 'login',
        entity: 'auth',
        entityId: user.id,
        ip: clientIp,
        userAgent: req.headers['user-agent']
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      data: { user: userCopy, token },
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const describeGoogleLogin = (req, res) => {
  const customer = productionStorefront + '/customer-login';
  const admin = productionStorefront + '/admin/login';
  res.vary('Accept').set('Cache-Control', 'no-store');
  if (req.accepts(['json', 'html']) === 'html') {
    return res.redirect(302, req.query.adminOnly === 'true' ? admin : customer);
  }
  return res.json({
    success: true,
    message: 'Start Google sign-in on the storefront. Exchange the Supabase session token using POST.',
    data: {
      customer, admin,
      method: 'POST', path: '/api/auth/google',
      body: { accessToken: '<Supabase access token>', adminOnly: false }
    }
  });
};

export const googleLogin = async (req, res, next) => {
  try {
    if (!isUsingLiveSupabase() || !req.body.accessToken) {
      return res.status(401).json({ success: false, message: 'Sign in with Supabase Google OAuth first.' });
    }
    const supabase = getSupabase();
    const { data: { user: identity }, error: authError } = await supabase.auth.getUser(req.body.accessToken);
    const email = !authError && verifiedGoogleEmail(identity, jwt.decode(req.body.accessToken));
    if (!email) {
      return res.status(401).json({ success: false, message: 'Google authentication failed.' });
    }
    const { data: existing, error } = await supabase.from('profiles').select('*').eq('auth_user_id',identity.id).maybeSingle();
    if (error) throw error;
    let user = existing || await linkStoreAdmin(supabase, identity, email);
    if ((req.body.adminOnly && !isDashboardRole(user?.role)) ||
        (isDashboardRole(user?.role) && user.email?.toLowerCase() !== email) ||
        (!user && (email === config.adminGoogleEmail || config.additionalAdminEmails.includes(email)))) {
      return res.status(403).json({success:false, message:'This Google account is not authorized for the admin dashboard.'});
    }
    if (!user) {
      const result = await supabase.from('profiles').insert({
        auth_user_id: identity.id, email, wallet_balance: 0,
        username: 'user_' + identity.id.replaceAll('-', '').slice(0, 12), full_name: identity.user_metadata?.full_name,
        role: 'customer', email_verified: true
      }).select().single();
      if (result.error?.code === '23505') return res.status(409).json({success:false, message:'Sign in with your existing email and password.'});
      if (result.error) throw result.error;
      user = result.data;
    }
    if (!user.is_active) return res.status(403).json({success:false, message:'Account disabled.'});
    if (user.two_factor_enabled) {
      const tempToken = jwt.sign({ id:user.id, requires2fa:true, googleId:identity.id,
        token_version:user.token_version }, config.jwt.secret, {expiresIn:'5m'});
      return res.json({success:true, data:{requires2fa:true,tempToken}});
    }

    const token = generateToken(user, identity.id);
    const userCopy = { ...user };
    delete userCopy.password_hash;
    delete userCopy.two_factor_secret;
    delete userCopy.temp_2fa_secret;

    return res.status(200).json({
      success: true,
      message: 'Google login successful',
      data: { user: userCopy, token },
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const getMe = async (req, res) => {
  const user = { ...req.user };
  delete user.password_hash;
    delete user.two_factor_secret;
    delete user.temp_2fa_secret;
  return res.status(200).json({
    success: true,
    message: 'User profile fetched',
    data: { user },
    error: null
  });
};

export const updateProfile = async (req, res, next) => {
  try {
    const { full_name, phone, avatar_url, saved_accounts } = req.body;
    const updates = {};
    if (full_name !== undefined) updates.full_name = full_name;
    if (phone !== undefined) updates.phone = phone;
    if (avatar_url !== undefined) updates.avatar_url = avatar_url;
    if (saved_accounts !== undefined) updates.saved_accounts = saved_accounts;
    updates.updated_at = new Date().toISOString();

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', req.user.id)
        .select()
        .single();
      if (error) throw error;
      delete data.password_hash;
      delete data.two_factor_secret;
      delete data.temp_2fa_secret;
      return res.status(200).json({ success: true, message: 'Profile updated', data: { user: data } });
    }

    const user = db.profiles.find(p => p.id === req.user.id);
    Object.assign(user, updates);
    const copy = { ...user };
    delete copy.password_hash;
    delete copy.two_factor_secret;
    delete copy.temp_2fa_secret;
    return res.status(200).json({ success: true, message: 'Profile updated', data: { user: copy } });
  } catch (error) {
    next(error);
  }
};

export const forgotPassword = async (req, res) => {
  if (isUsingLiveSupabase()) return res.status(503).json({ success: false, message: 'Password recovery is unavailable. Contact support.', data: null, error: 'RECOVERY_UNAVAILABLE' });
  return res.status(200).json({
    success: true,
    message: 'If that email address is in our database, we will send a password reset code shortly.',
    data: null,
    error: null
  });
};

export const resetPassword = async (req, res) => {
  if (isUsingLiveSupabase()) return res.status(503).json({ success: false, message: 'Password recovery is unavailable. Contact support.', data: null, error: 'RECOVERY_UNAVAILABLE' });
  return res.status(200).json({
    success: true,
    message: 'Password reset completed successfully. You may now login.',
    data: null,
    error: null
  });
};

/**
 * Get Public Telegram Bot Configuration (for Login Widget rendering)
 */
export const getTelegramPublicConfig = async (req, res, next) => {
  try {
    const settings = await telegramService.getSettings();
    return res.status(200).json({
      success: true,
      data: {
        botUsername: settings.botUsername,
        loginEnabled: settings.loginEnabled,
        isConfigured: settings.isConfigured
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Telegram Login Widget Verification (Admin Only)
 */
export const telegramLogin = async (req, res, next) => {
  try {
    const authData = req.body;
    if (!authData || !authData.id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid Telegram authentication payload.',
        error: 'MISSING_DATA'
      });
    }

    const verifyResult = await telegramService.verifyWidgetAuth(authData);
    if (!verifyResult.isValid) {
      return res.status(403).json({
        success: false,
        message: verifyResult.message || 'Telegram authentication verification failed or user is not an administrator.',
        error: verifyResult.reason || 'UNAUTHORIZED_ADMIN'
      });
    }

    const adminUser = verifyResult.adminUser;
    const token = generateToken(adminUser);
    const userCopy = { ...adminUser };
    delete userCopy.password_hash;
    delete userCopy.two_factor_secret;
    delete userCopy.temp_2fa_secret;

    // Audit log
    try {
      auditService.logAction({
        adminId: adminUser.id,
        adminUsername: adminUser.username,
        action: 'telegram_widget_login',
        entity: 'auth',
        entityId: adminUser.id,
        ip: req.ip,
        userAgent: req.headers['user-agent']
      });
    } catch (e) {}

    return res.status(200).json({
      success: true,
      message: `Welcome back Administrator @${adminUser.username || authData.username || 'Admin'}`,
      data: {
        user: userCopy,
        token
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Request a 6-Digit Telegram Admin Login OTP PIN
 */
export const telegramSendOtp = async (req, res, next) => {
  try {
    const { identifier } = req.body;
    if (!identifier) {
      return res.status(400).json({
        success: false,
        message: 'Please provide your Admin Telegram username, Email, or Admin ID.',
        error: 'MISSING_IDENTIFIER'
      });
    }

    const result = await telegramService.sendLoginOtp(identifier);
    if (!result.success) {
      return res.status(403).json({
        success: false,
        message: result.message || 'Unauthorized admin account.',
        error: result.error || 'UNAUTHORIZED'
      });
    }

    return res.status(200).json({
      success: true,
      message: result.message,
      data: {
        sessionId: result.sessionId,
        expiresIn: result.expiresIn,
        botUsername: result.botUsername,
        sentToTelegram: result.sentToTelegram,
        debugOtp: result.debugOtp
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Verify the 6-Digit Telegram OTP PIN
 */
export const telegramVerifyOtp = async (req, res, next) => {
  try {
    const { sessionId, otp } = req.body;
    if (!sessionId || !otp) {
      return res.status(400).json({
        success: false,
        message: 'Session ID and 6-Digit Security PIN are required.',
        error: 'MISSING_OTP'
      });
    }

    const result = await telegramService.verifyLoginOtp(sessionId, otp);
    if (!result.success) {
      return res.status(401).json({
        success: false,
        message: result.message || 'Invalid or expired OTP code.',
        error: result.error || 'INVALID_OTP'
      });
    }

    const adminUser = result.user;
    const token = generateToken(adminUser);
    const userCopy = { ...adminUser };
    delete userCopy.password_hash;
    delete userCopy.two_factor_secret;
    delete userCopy.temp_2fa_secret;

    // Audit log
    try {
      auditService.logAction({
        adminId: adminUser.id,
        adminUsername: adminUser.username,
        action: 'telegram_otp_login',
        entity: 'auth',
        entityId: adminUser.id,
        ip: req.ip,
        userAgent: req.headers['user-agent']
      });
    } catch (e) {}

    return res.status(200).json({
      success: true,
      message: `Admin verification successful! Welcome back ${adminUser.full_name || adminUser.username}`,
      data: {
        user: userCopy,
        token
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Create Telegram Deep Link & Session for Bot / QR Code Login
 */
export const telegramCreateSession = async (req, res, next) => {
  try {
    const session = await telegramService.createBotSession();
    return res.status(200).json({
      success: true,
      data: session
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Check Telegram Bot Login Session Status
 */
export const telegramCheckSession = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const result = telegramService.checkBotSession(sessionId);
    return res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Direct Instant Admin Quick-Auth for Authorized Telegram Accounts (Development & Pre-authorized Admins)
 */
export const telegramDirectAuth = async (req, res, next) => {
  try {
    if (isUsingLiveSupabase()) return res.status(403).json({success:false, message:'Use verified Telegram login.'});
    const { telegramUsername, telegramId } = req.body;
    const target = telegramUsername || telegramId || 'admin';
    const check = await telegramService.isAuthorizedAdmin({ username: target, id: target });

    if (!check.isAdmin) {
      return res.status(403).json({
        success: false,
        message: `Telegram user @${target} is not authorized for Admin access.`,
        error: 'UNAUTHORIZED_ADMIN'
      });
    }

    const adminUser = check.adminProfile;
    const token = generateToken(adminUser);
    const userCopy = { ...adminUser };
    delete userCopy.password_hash;
    delete userCopy.two_factor_secret;
    delete userCopy.temp_2fa_secret;

    try {
      telegramService.sendAdminNotification(
        '⚡ Telegram Admin Login Authorized',
        `Admin <b>@${adminUser.username || adminUser.telegram_username}</b> authenticated into the Admin Control Panel.`
      );
    } catch (e) {}

    return res.status(200).json({
      success: true,
      message: `Telegram Administrator authenticated as @${adminUser.username}`,
      data: {
        user: userCopy,
        token
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * 2FA Setup: Generate TOTP Secret and QR URL
 */
export const setup2FA = async (req, res, next) => {
  try {
    const user = req.user;
    const { secret, otpauthUrl, manualCode } = securityService.generate2FASecret(user.email);
    user.temp_2fa_secret = secret;

    return res.status(200).json({
      success: true,
      message: '2FA setup secret generated successfully',
      data: {
        secret,
        otpauthUrl,
        manualCode,
        email: user.email
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 2FA Enable: Verify Code and Activate 2FA on Account
 */
export const enable2FA = async (req, res, next) => {
  try {
    const { code, secret } = req.body;
    const user = req.user;
    const activeSecret = user.temp_2fa_secret || secret;

    if (!activeSecret || !code) {
      return res.status(400).json({
        success: false,
        message: 'Both secret and verification code are required.',
        error: 'MISSING_DATA'
      });
    }

    const isValid = securityService.verifyTOTP(activeSecret, code);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: 'Invalid 2FA verification code. Please check your authenticator app and try again.',
        error: 'INVALID_2FA_CODE'
      });
    }

    user.two_factor_enabled = true;
    user.two_factor_secret = activeSecret;
    delete user.temp_2fa_secret;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { error } = await supabase.from('profiles').update({
        two_factor_enabled: true,
        two_factor_secret: activeSecret
      }).eq('id', user.id);
      if (error) throw error;
    }

    securityService.logSecurityEvent('2FA_ACTIVATED', 'info', `Two-factor authentication enabled for ${user.email}`, {
      userId: user.id,
      email: user.email
    });

    return res.status(200).json({
      success: true,
      message: 'Two-Factor Authentication is now active and protecting your account.'
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 2FA Disable: Turn off 2FA
 */
export const disable2FA = async (req, res, next) => {
  try {
    const { password } = req.body;
    const user = req.user;

    if (user.password_hash && password) {
      const isMatch = await bcrypt.compare(password, user.password_hash);
      if (!isMatch) {
        return res.status(401).json({
          success: false,
          message: 'Password confirmation failed.',
          error: 'INVALID_PASSWORD'
        });
      }
    }

    user.two_factor_enabled = false;
    delete user.two_factor_secret;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { error } = await supabase.from('profiles').update({
        two_factor_enabled: false,
        two_factor_secret: null
      }).eq('id', user.id);
      if (error) throw error;
    }

    securityService.logSecurityEvent('2FA_DISABLED', 'warning', `Two-factor authentication disabled for ${user.email}`, {
      userId: user.id
    });

    return res.status(200).json({
      success: true,
      message: 'Two-Factor Authentication has been disabled.'
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 2FA Validate: Challenge during login
 */
export const validate2FA = async (req, res, next) => {
  try {
    const { tempToken, code } = req.body;
    if (!tempToken || !code) {
      return res.status(400).json({
        success: false,
        message: 'Both temporary session token and 6-digit code are required.',
        error: 'MISSING_DATA'
      });
    }

    let decoded = null;
    try {
      decoded = jwt.verify(tempToken, config.jwt.secret);
    } catch (e) {
      return res.status(401).json({
        success: false,
        message: '2FA verification window expired. Please log in again.',
        error: 'SESSION_EXPIRED'
      });
    }

    if (!decoded.requires2fa) {
      return res.status(400).json({
        success: false,
        message: 'Invalid session token for 2FA validation.',
        error: 'INVALID_TOKEN'
      });
    }

    let user = null;
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data } = await supabase.from('profiles').select('*').eq('id', decoded.id).single();
      user = data;
    } else {
      user = db.profiles.find(p => p.id === decoded.id);
    }

    if (!user || !user.is_active || !user.two_factor_secret) {
      return res.status(404).json({
        success: false,
        message: 'User account not found or 2FA not configured.',
        error: 'USER_NOT_FOUND'
      });
    }

    if (!allowSession(user, decoded)) return res.status(403).json({success:false, message:'Google sign-in required.'});
    const isValid = securityService.verifyTOTP(user.two_factor_secret, code);
    if (!isValid) {
      const clientIp = (req.ip || req.connection.remoteAddress || '127.0.0.1').replace(/^.*:/, '');
      securityService.recordFailedAttempt(user.email, clientIp);
      securityService.logSecurityEvent('2FA_FAILED', 'warning', `Invalid 2FA code entered for ${user.email}`, {
        email: user.email,
        ip: clientIp
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid two-factor authentication code.',
        error: 'INVALID_2FA_CODE'
      });
    }

    const clientIp = (req.ip || req.connection.remoteAddress || '127.0.0.1').replace(/^.*:/, '');
    securityService.recordSuccessfulLogin(user.email, clientIp);
    const token = generateToken(user, decoded.googleId);
    const userCopy = { ...user };
    delete userCopy.password_hash;
    delete userCopy.two_factor_secret;

    securityService.logSecurityEvent('2FA_SUCCESS', 'info', `Successful 2FA login for ${user.email}`, {
      email: user.email,
      ip: clientIp
    });

    return res.status(200).json({
      success: true,
      message: 'Two-factor authentication verified successfully',
      data: {
        user: userCopy,
        token
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Invalidate All Active Sessions
 */
export const logoutAll = async (req, res, next) => {
  try {
    if (req.token) {
      securityService.revokeToken(req.token);
    }
    if (req.user?.id) {
      await securityService.revokeAllUserSessions(req.user.id);
    }
    return res.status(200).json({
      success: true,
      message: 'Successfully logged out from all devices and revoked all active sessions.'
    });
  } catch (err) {
    next(err);
  }
};


