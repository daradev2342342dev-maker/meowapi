import { getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { securityService } from '../services/securityService.js';
import { logger } from '../utils/logger.js';

export const getSecurityOverview = async (req, res, next) => {
  try {
    const overview = securityService.getSecurityOverview();
    res.json({
      success: true,
      data: overview
    });
  } catch (error) {
    next(error);
  }
};

export const getSecurityLogs = async (req, res, next) => {
  try {
    const { limit = 100, severity, type } = req.query;
    let logs = [...securityService.securityLogs];

    if (severity) {
      logs = logs.filter(l => l.severity === severity);
    }
    if (type) {
      logs = logs.filter(l => l.type === type);
    }

    res.json({
      success: true,
      data: logs.slice(0, parseInt(limit, 10))
    });
  } catch (error) {
    next(error);
  }
};

export const getBlockedIPs = async (req, res, next) => {
  try {
    const blocked = securityService.getBlockedIPs();
    res.json({
      success: true,
      data: blocked
    });
  } catch (error) {
    next(error);
  }
};

export const blockIP = async (req, res, next) => {
  try {
    const { ip, reason, durationMinutes } = req.body;
    if (!ip) {
      return res.status(400).json({ success: false, message: 'IP address is required' });
    }

    const result = securityService.blockIP(ip, reason || 'Manually blocked by Administrator', durationMinutes ? parseInt(durationMinutes, 10) : null);
    res.json({
      success: true,
      message: `IP ${ip} has been blocked successfully`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

export const unblockIP = async (req, res, next) => {
  try {
    const { ip } = req.params;
    if (!ip) {
      return res.status(400).json({ success: false, message: 'IP parameter is required' });
    }

    const unblocked = securityService.unblockIP(ip);
    res.json({
      success: true,
      message: unblocked ? `IP ${ip} removed from blocklist` : `IP ${ip} was not in blocklist`
    });
  } catch (error) {
    next(error);
  }
};

export const revokeUserSessions = async (req, res, next) => {
  try {
    const { userId } = req.body;
    const targetUserId = userId || req.user.id;
    await securityService.revokeAllUserSessions(targetUserId);

    res.json({
      success: true,
      message: `All active sessions revoked for user: ${targetUserId}`
    });
  } catch (error) {
    next(error);
  }
};

export const triggerEncryptedBackup = async (req, res, next) => {
  try {
    const { passphrase } = req.body;
    if (!passphrase) return res.status(400).json({success:false, message:'A backup passphrase is required'});
    let source;
    if (isUsingLiveSupabase()) {
      source = {};
      await Promise.all(['profiles', 'games', 'packages', 'orders', 'coupons'].map(async table => {
        const rows = [];
        for (;;) {
          const {data,error} = await getSupabase().from(table).select('*').order('id').range(rows.length,rows.length+499);
          if (error) throw error;
          rows.push(...data);
          if (data.length < 500) break;
        }
        source[table] = rows;
      }));
    }
    const backup = securityService.createEncryptedBackup(passphrase, source);
    res.json({
      success: true,
      message: 'Encrypted database backup created successfully',
      data: backup
    });
  } catch (error) {
    next(error);
  }
};

export const updateSecuritySettings = async (req, res, next) => {
  try {
    const { maxFailedAttempts, lockoutDurationMinutes, enforceAdmin2FA, cspEnabled, hstsEnabled } = req.body;
    if (maxFailedAttempts !== undefined) securityService.settings.maxFailedAttempts = parseInt(maxFailedAttempts, 10);
    if (lockoutDurationMinutes !== undefined) securityService.settings.lockoutDurationMinutes = parseInt(lockoutDurationMinutes, 10);
    if (enforceAdmin2FA !== undefined) securityService.settings.enforceAdmin2FA = Boolean(enforceAdmin2FA);
    if (cspEnabled !== undefined) securityService.settings.cspEnabled = Boolean(cspEnabled);
    if (hstsEnabled !== undefined) securityService.settings.hstsEnabled = Boolean(hstsEnabled);

    securityService.logSecurityEvent('SETTINGS_UPDATED', 'info', 'Security settings modified by Administrator', {
      adminId: req.user?.id,
      settings: securityService.settings
    });

    res.json({
      success: true,
      message: 'Security settings updated successfully',
      data: securityService.settings
    });
  } catch (error) {
    next(error);
  }
};
