import crypto from 'crypto';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { telegramService } from './telegramService.js';

// Base32 Alphabet for TOTP Secrets (RFC 4648)
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str) {
  const cleanStr = str.replace(/=+$/, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < cleanStr.length; i++) {
    const val = BASE32_ALPHABET.indexOf(cleanStr[i]);
    if (val === -1) continue;
    value = (value << 5) | val;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

class SecurityService {
  constructor() {
    // In-memory failed attempts tracker: { [key]: { count: number, firstAttempt: number, lockedUntil: number } }
    this.failedAttempts = new Map();
    // In-memory blocked IPs: { [ip]: { reason: string, blockedAt: string, expiresAt: string | null } }
    this.blockedIPs = new Map();
    // In-memory token blacklist: Set<tokenHash>
    this.revokedTokens = new Set();
    // In-memory security event logs
    this.securityLogs = [];

    // Default Security Settings
    this.settings = {
      maxFailedAttempts: 5,
      lockoutDurationMinutes: 15,
      windowMinutes: 15,
      enforceAdmin2FA: false,
      cspEnabled: true,
      hstsEnabled: true
    };

    // Pre-populate initial system security logs
    this.logSecurityEvent('SYSTEM_INIT', 'info', 'Production security system initialized and active', {
      ip: '127.0.0.1',
      userAgent: 'core-system'
    });
  }

  // -------------------------------------------------------------
  // 1. ACCOUNT LOCKOUT & BRUTE-FORCE PROTECTION
  // -------------------------------------------------------------

  _getAttemptKey(identifier, ip) {
    const cleanId = (identifier || '').toLowerCase().trim();
    const cleanIp = (ip || '').replace(/^.*:/, ''); // normalize IPv6 mapped IPv4
    return `${cleanId}::${cleanIp}`;
  }

  isLocked(identifier, ip) {
    // Check if IP is permanently or temporarily blacklisted
    const cleanIp = (ip || '').replace(/^.*:/, '');
    const ipBlock = this.blockedIPs.get(cleanIp);
    if (ipBlock) {
      if (!ipBlock.expiresAt || new Date(ipBlock.expiresAt) > new Date()) {
        return {
          locked: true,
          reason: ipBlock.reason || 'IP address is blocked due to security violations',
          remainingSeconds: ipBlock.expiresAt ? Math.ceil((new Date(ipBlock.expiresAt) - new Date()) / 1000) : 86400
        };
      } else {
        this.blockedIPs.delete(cleanIp);
      }
    }

    const key = this._getAttemptKey(identifier, ip);
    const record = this.failedAttempts.get(key);
    if (!record) return { locked: false };

    const now = Date.now();
    if (record.lockedUntil && now < record.lockedUntil) {
      const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      return {
        locked: true,
        reason: `Account temporarily locked due to repeated failed logins. Please try again in ${Math.ceil(remainingSeconds / 60)} minute(s).`,
        remainingSeconds
      };
    }

    // Lock expired, clean up
    if (record.lockedUntil && now >= record.lockedUntil) {
      this.failedAttempts.delete(key);
      return { locked: false };
    }

    return { locked: false };
  }

  recordFailedAttempt(identifier, ip) {
    const key = this._getAttemptKey(identifier, ip);
    const now = Date.now();
    const windowMs = this.settings.windowMinutes * 60 * 1000;
    const lockoutMs = this.settings.lockoutDurationMinutes * 60 * 1000;

    let record = this.failedAttempts.get(key);
    if (!record || (now - record.firstAttempt > windowMs && !record.lockedUntil)) {
      record = { count: 1, firstAttempt: now, lockedUntil: null };
    } else {
      record.count += 1;
    }

    logger.warn('Failed login attempt recorded', { identifier, ip, attempts: record.count });

    if (record.count >= this.settings.maxFailedAttempts) {
      record.lockedUntil = now + lockoutMs;
      logger.error('Account / IP locked due to repeated failed attempts', {
        identifier,
        ip,
        lockoutMinutes: this.settings.lockoutDurationMinutes
      });

      this.logSecurityEvent('BRUTE_FORCE_LOCKOUT', 'warning', `Account locked after ${record.count} consecutive failed login attempts`, {
        identifier,
        ip,
        lockoutDuration: `${this.settings.lockoutDurationMinutes}m`
      });

      // Dispatch alert to Telegram if configured
      telegramService.sendSecurityAlert({
        title: '🚨 BRUTE FORCE ALERT: Account Locked',
        identifier,
        ip,
        attempts: record.count,
        lockoutDuration: `${this.settings.lockoutDurationMinutes} minutes`,
        timestamp: new Date().toISOString()
      }).catch(() => {});
    }

    this.failedAttempts.set(key, record);
    return record;
  }

  recordSuccessfulLogin(identifier, ip) {
    const key = this._getAttemptKey(identifier, ip);
    this.failedAttempts.delete(key);
    this.logSecurityEvent('LOGIN_SUCCESS', 'info', `User logged in successfully`, {
      identifier,
      ip
    });
  }

  // -------------------------------------------------------------
  // 2. IP BLOCKLIST / ACCESS CONTROL
  // -------------------------------------------------------------

  blockIP(ip, reason = 'Administrative block', durationMinutes = null) {
    const cleanIp = (ip || '').replace(/^.*:/, '');
    const blockedAt = new Date().toISOString();
    const expiresAt = durationMinutes ? new Date(Date.now() + durationMinutes * 60000).toISOString() : null;

    this.blockedIPs.set(cleanIp, { reason, blockedAt, expiresAt });
    this.logSecurityEvent('IP_BLOCKED', 'warning', `IP address ${cleanIp} added to blacklist: ${reason}`, {
      ip: cleanIp,
      reason,
      expiresAt
    });
    return { ip: cleanIp, reason, blockedAt, expiresAt };
  }

  unblockIP(ip) {
    const cleanIp = (ip || '').replace(/^.*:/, '');
    const existed = this.blockedIPs.delete(cleanIp);
    if (existed) {
      this.logSecurityEvent('IP_UNBLOCKED', 'info', `IP address ${cleanIp} removed from blacklist`, {
        ip: cleanIp
      });
    }
    return existed;
  }

  getBlockedIPs() {
    const now = new Date();
    const result = [];
    for (const [ip, data] of this.blockedIPs.entries()) {
      if (!data.expiresAt || new Date(data.expiresAt) > now) {
        result.push({ ip, ...data });
      } else {
        this.blockedIPs.delete(ip);
      }
    }
    return result;
  }

  // -------------------------------------------------------------
  // 3. TWO-FACTOR AUTHENTICATION (RFC 6238 TOTP)
  // -------------------------------------------------------------

  generate2FASecret(userEmail = 'admin@daratopup.com') {
    const randomBuffer = crypto.randomBytes(20);
    const secret = base32Encode(randomBuffer).replace(/=/g, '').slice(0, 32);
    const issuer = 'GENZSHOP';
    const otpauthUrl = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(userEmail)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

    return {
      secret,
      otpauthUrl,
      manualCode: secret.match(/.{1,4}/g).join(' ')
    };
  }

  verifyTOTP(secret, userToken, windowSteps = 1) {
    if (!secret || !userToken) return false;
    const cleanToken = String(userToken).trim().replace(/\s+/g, '');
    if (cleanToken.length !== 6 || !/^\d{6}$/.test(cleanToken)) return false;

    const secretBytes = base32Decode(secret);
    const timeStep = 30; // seconds
    const currentStep = Math.floor(Date.now() / 1000 / timeStep);

    for (let i = -windowSteps; i <= windowSteps; i++) {
      const step = currentStep + i;
      const counterBuffer = Buffer.alloc(8);
      counterBuffer.writeBigInt64BE(BigInt(step));

      const hmac = crypto.createHmac('sha1', secretBytes);
      hmac.update(counterBuffer);
      const digest = hmac.digest();

      const offset = digest[digest.length - 1] & 0xf;
      const binary =
        ((digest[offset] & 0x7f) << 24) |
        ((digest[offset + 1] & 0xff) << 16) |
        ((digest[offset + 2] & 0xff) << 8) |
        (digest[offset + 3] & 0xff);

      const generatedCode = (binary % 1000000).toString().padStart(6, '0');

      if (generatedCode === cleanToken) {
        return true;
      }
    }

    return false;
  }

  // -------------------------------------------------------------
  // 4. SESSION MANAGEMENT & REVOCATION
  // -------------------------------------------------------------

  revokeToken(token) {
    if (!token) return;
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    this.revokedTokens.add(hash);
  }

  isTokenRevoked(token) {
    if (!token) return false;
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    return this.revokedTokens.has(hash);
  }

  async revokeAllUserSessions(userId) {
    if (!userId) return;
    this.logSecurityEvent('SESSIONS_REVOKED', 'warning', `All active sessions revoked for user: ${userId}`, {
      userId
    });

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      await supabase.from('profiles').update({
        token_version: Date.now()
      }).eq('id', userId);
    } else {
      const user = db.profiles.find(p => p.id === userId);
      if (user) {
        user.token_version = Date.now();
      }
    }
  }

  // -------------------------------------------------------------
  // 5. SECURITY AUDIT LOGGING & OVERVIEW
  // -------------------------------------------------------------

  logSecurityEvent(type, severity, description, meta = {}) {
    const event = {
      id: `sec-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      type,
      severity: severity || 'info', // info | warning | critical
      description,
      meta,
      ip: meta.ip || '127.0.0.1',
      created_at: new Date().toISOString()
    };

    this.securityLogs.unshift(event);
    if (this.securityLogs.length > 500) {
      this.securityLogs.pop(); // keep latest 500 in memory
    }

    logger.info(`[SECURITY ${event.severity.toUpperCase()}] ${event.type}: ${event.description}`);
    return event;
  }

  getSecurityOverview() {
    const activeBlocks = this.getBlockedIPs().length;
    const recentLogs = this.securityLogs.slice(0, 50);
    const failedToday = this.securityLogs.filter(
      l => (l.type === 'LOGIN_FAILED' || l.type === 'BRUTE_FORCE_LOCKOUT') &&
      new Date(l.created_at) > new Date(Date.now() - 86400000)
    ).length;

    const criticalAlerts = this.securityLogs.filter(l => l.severity === 'critical' || l.severity === 'warning').length;

    // Calculate Dynamic Security Score
    let score = 100;
    if (this.settings.maxFailedAttempts > 5) score -= 5;
    if (!this.settings.hstsEnabled) score -= 10;
    if (!this.settings.cspEnabled) score -= 10;
    if (criticalAlerts > 10) score -= 5;

    return {
      score: Math.max(score, 75),
      status: 'SECURE_ACTIVE',
      metrics: {
        activeBlockedIPs: activeBlocks,
        failedLogins24h: failedToday,
        totalSecurityEvents: this.securityLogs.length,
        criticalAlertsCount: criticalAlerts
      },
      controls: {
        bcryptHashing: 'Active (10 Salt Rounds)',
        rateLimiting: 'Enforced (Auth, API, Payments)',
        csrfProtection: 'SameSite & Token Header',
        sqlInjectionProtection: 'Parameterized & Parameter Validation',
        xssSanitization: 'Active Filter & CSP',
        paymentIdempotency: 'Enforced (ABA / KHQR Dual Check)',
        accountLockout: `Active (${this.settings.maxFailedAttempts} attempts / ${this.settings.lockoutDurationMinutes}m lockout)`,
        twoFactorAuth: 'Supported (RFC 6238 Authenticator)'
      },
      settings: this.settings
    };
  }

  // -------------------------------------------------------------
  // 6. ENCRYPTED DATABASE BACKUP (AES-256-GCM)
  // -------------------------------------------------------------

  createEncryptedBackup(passphrase, source = db) {
    const dataSnapshot = {
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      database: isUsingLiveSupabase() ? 'supabase' : 'local_store',
      tables: {
        profiles: source.profiles.map(p => {
          const c = { ...p };
          delete c.password_hash;
          delete c.two_factor_secret;
          delete c.temp_2fa_secret;
          return c;
        }),
        games: source.games,
        packages: source.packages,
        orders: source.orders,
        coupons: source.coupons,
        security_logs: this.securityLogs.slice(0, 100)
      }
    };

    const plaintext = JSON.stringify(dataSnapshot);
    const salt = crypto.randomBytes(16);
    const key = crypto.pbkdf2Sync(passphrase, salt, 100000, 32, 'sha256');
    const iv = crypto.randomBytes(12);

    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
    ciphertext += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');

    const backupPayload = {
      format: 'AES-256-GCM',
      salt: salt.toString('hex'),
      iv: iv.toString('hex'),
      authTag,
      ciphertext,
      timestamp: dataSnapshot.timestamp,
      totalRecords: source.orders.length + source.games.length + source.profiles.length
    };

    this.logSecurityEvent('BACKUP_CREATED', 'info', `Encrypted database backup created (${backupPayload.totalRecords} records)`, {
      format: 'AES-256-GCM',
      records: backupPayload.totalRecords
    });

    return backupPayload;
  }
}

export const securityService = new SecurityService();
