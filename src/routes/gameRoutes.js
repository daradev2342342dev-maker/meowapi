import { Router } from 'express';
import {
  getGames,
  getGameBySlug,
  checkPlayerId,
  getProviderProfile,
  getProviderProducts,
  getProviderCategories,
  getProviderCheckOrder,
  adminCreateGame,
  adminUpdateGame,
  adminDeleteGame
} from '../controllers/gameController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';

import { topupFox } from '../providers/game/topupFox.js';
const router = Router();
export const providerAdmin = [authenticateToken, requireRole('admin', 'super_admin')];

// Public ID Check & Verification (Supports /check-id, /check_id)
router.all('/check-id', checkPlayerId);
router.all('/check_id', checkPlayerId);
router.all('/check', checkPlayerId);

// All spending goes through the verified store payment flow.
router.all(['/profile','/provider/profile','/provider/balance'], providerAdmin, getProviderProfile);
router.all(['/categories','/provider/games'], providerAdmin, getProviderCategories);
router.all(['/products','/provider/products'], providerAdmin, getProviderProducts);
router.all(['/check_order','/check-order','/provider/check_order'], providerAdmin, getProviderCheckOrder);
for (const method of ['orders','deposits']) {
  router.get('/provider/' + method, providerAdmin, async (req,res,next) => {
    try { res.json({success:true,data:await topupFox[method]()}); } catch (error) { next(error); }
  });
}

router.get('/admin/all', providerAdmin, getGames);

// Public Games List & Details
router.get('/', getGames);
router.get('/:slug', getGameBySlug);

// Admin
router.post('/', authenticateToken, requireRole('admin', 'super_admin'), adminCreateGame);
router.put('/:id', authenticateToken, requireRole('admin', 'super_admin'), adminUpdateGame);
router.delete('/:id', authenticateToken, requireRole('admin', 'super_admin'), adminDeleteGame);

export default router;
