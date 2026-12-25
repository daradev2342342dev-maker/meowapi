import { Router } from 'express';
import {
  getSecurityOverview,
  getSecurityLogs,
  getBlockedIPs,
  blockIP,
  unblockIP,
  revokeUserSessions,
  triggerEncryptedBackup,
  updateSecuritySettings
} from '../controllers/securityController.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';

const router = Router();

// All security management endpoints require valid admin credentials
router.use(authenticateToken, requireAdmin);

router.get('/overview', getSecurityOverview);
router.get('/logs', getSecurityLogs);
router.get('/blocked-ips', getBlockedIPs);
router.post('/block-ip', blockIP);
router.delete('/blocked-ips/:ip', unblockIP);
router.post('/revoke-sessions', revokeUserSessions);
router.post('/backup', triggerEncryptedBackup);
router.put('/settings', updateSecuritySettings);

export default router;
