import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { paymentService } from '../services/paymentService.js';
import { logger } from '../utils/logger.js';

// In-memory wallet transactions storage for quick ledger access
if (!db.wallet_transactions) {
  db.wallet_transactions = [
    {
      id: 'tx-init-001',
      user_id: 'a0000000-0000-0000-0000-000000000001',
      username: 'admin',
      type: 'deposit',
      amount: 1000.00,
      currency: 'USD',
      method: 'Admin Initializer',
      reference_no: 'DEP-INIT-001',
      status: 'completed',
      balance_after: 1000.00,
      created_at: new Date().toISOString()
    }
  ];
}


export const walletController = {
  /**
   * GET /api/wallet/balance
   * Retrieve current user's wallet balance and recent ledger transactions
   */
  async getBalance(req, res) {
    try {
      const userId = req.user.id;
      let userProfile = null;

      if (isUsingLiveSupabase()) {
        try {
          const supabase = getSupabase();
          const { data } = await supabase
            .from('profiles')
            .select('id, username, full_name, email, wallet_balance, role')
            .eq('id', userId)
            .maybeSingle();
          if (data) userProfile = data;
        } catch (err) {
          logger.warn('Failed to fetch profile from supabase', { error: err.message });
        }
      }

      if (!userProfile && !isUsingLiveSupabase()) {
        userProfile = db.profiles.find(p => p.id === userId || p.email === req.user.email || p.username === req.user.username);
      }

      const balance = Number(userProfile?.wallet_balance || 0);

      // Get transactions
      let transactions = [];
      if (isUsingLiveSupabase()) {
        try {
          const supabase = getSupabase();
          const { data } = await supabase
            .from('wallet_transactions')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(20);
          if (Array.isArray(data)) transactions = data;
        } catch (e) {
          // fallback
        }
      }

      if (!isUsingLiveSupabase()) {
        transactions = (db.wallet_transactions || [])
          .filter(t => t.user_id === userId || (req.user.email && t.email === req.user.email))
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      }

      return res.status(200).json({
        success: true,
        data: {
          balance,
          formatted_balance: `$${balance.toFixed(2)}`,
          currency: 'USD',
          transactions
        }
      });
    } catch (err) {
      logger.error('Error fetching wallet balance', { error: err.message });
      return res.status(500).json({
        success: false,
        message: 'Failed to retrieve wallet balance'
      });
    }
  },

  /**
   * POST /api/wallet/deposit
   * Initiate a wallet top-up / deposit request with Dynamic KHQR
   */
  async createDeposit(req, res, next) {
    try {
      const data = await paymentService.createDeposit(req.user.id, req.body.amount);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  },

  async confirmDeposit(req, res, next) {
    try {
      const data = await paymentService.verifyStatus(req.body.deposit_id, req.user.id);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  },

  /**
   * POST /api/wallet/pay
   * Pay for an order directly with wallet balance
   */
  async payWithWallet(req, res, next) {
    try {
      const data = await paymentService.payWallet(req.body.order_id, req.user.id);
      res.json({ success: true, data });
    } catch (error) { next(error); }
  },

  /**
   * POST /api/admin/wallet/adjust
   * Admin can adjust (add/deduct) any user's balance
   */
  async adminAdjustBalance(req, res) {
    try {
      const { user_id, amount, type = 'add', reason = 'Admin Balance Adjustment' } = req.body;
      const adjustAmount = Number(amount);

      if (!adjustAmount || adjustAmount <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Valid amount is required'
        });
      }

      if (isUsingLiveSupabase()) {
        const { data, error } = await getSupabase().rpc('adjust_store_wallet', {
          owner_id: user_id, delta: type === 'add' ? adjustAmount : -adjustAmount, note: reason
        });
        if (error) return res.status(400).json({ success: false, message: 'Check the account, amount and available balance.' });
        return res.json({ success: true, message: 'Balance updated', data });
      }

      let profile = db.profiles.find(p => p.id === user_id || p.email === user_id || p.username === user_id);
      if (!profile) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      const currentBalance = Number(profile.wallet_balance || 0);
      const delta = type === 'add' ? adjustAmount : -adjustAmount;
      const newBalance = Math.max(0, currentBalance + delta);

      profile.wallet_balance = newBalance;

      const tx = {
        id: `tx-adm-${Date.now()}`,
        user_id: profile.id,
        username: profile.username || profile.email,
        email: profile.email,
        type: type === 'add' ? 'admin_credit' : 'admin_debit',
        amount: delta,
        currency: 'USD',
        method: 'Admin Adjustment',
        reference_no: `ADM-${Date.now()}`,
        reason,
        status: 'completed',
        balance_after: newBalance,
        created_at: new Date().toISOString()
      };

      if (!db.wallet_transactions) db.wallet_transactions = [];
      db.wallet_transactions.unshift(tx);

      return res.status(200).json({
        success: true,
        message: `Successfully updated user balance to $${newBalance.toFixed(2)}`,
        data: {
          user_id: profile.id,
          username: profile.username,
          new_balance: newBalance,
          formatted_balance: `$${newBalance.toFixed(2)}`,
          transaction: tx
        }
      });
    } catch (err) {
      logger.error('Error adjusting user balance', { error: err.message });
      return res.status(500).json({
        success: false,
        message: 'Failed to adjust user balance'
      });
    }
  }
};
