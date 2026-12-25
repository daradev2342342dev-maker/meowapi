import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { auditService } from '../services/auditService.js';

export const adminGetUsers = async (req, res, next) => {
  try {
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('profiles').select('id, username, email, full_name, role, is_active, wallet_balance, created_at');
      if (error) throw error;
      return res.status(200).json({ success: true, data: { users: data } });
    }

    const sanitized = db.profiles.map(p => {
      const copy = { ...p };
      delete copy.password_hash;
      return copy;
    });

    return res.status(200).json({ success: true, data: { users: sanitized } });
  } catch (error) {
    next(error);
  }
};

export const adminUpdateUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { role, is_active, wallet_balance } = req.body;
    const updates = {};
    if (role !== undefined) updates.role = role;
    if (is_active !== undefined) updates.is_active = is_active;
    if (wallet_balance !== undefined) updates.wallet_balance = wallet_balance;
    updates.updated_at = new Date().toISOString();

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('profiles').update(updates).eq('id', id).select().single();
      if (error) throw error;
      delete data.password_hash;
      delete data.two_factor_secret;
      return res.status(200).json({ success: true, message: 'User updated', data: { user: data } });
    }

    const user = db.profiles.find(p => p.id === id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    Object.assign(user, updates);

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'update_user_role_status',
      entity: 'profile',
      entityId: id,
      newValue: updates
    });

    const copy = { ...user };
    delete copy.password_hash;
    return res.status(200).json({ success: true, message: 'User updated', data: { user: copy } });
  } catch (error) {
    next(error);
  }
};
