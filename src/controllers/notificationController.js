import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';

export const getUserNotifications = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json({ success: true, data: { notifications: data } });
    }

    const notifs = db.notifications
      .filter(n => n.user_id === userId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    return res.status(200).json({ success: true, data: { notifications: notifs } });
  } catch (error) {
    next(error);
  }
};

export const markAsRead = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      await supabase.from('notifications').update({ is_read: true }).eq('id', id).eq('user_id', userId);
    } else {
      const notif = db.notifications.find(n => n.id === id && n.user_id === userId);
      if (notif) notif.is_read = true;
    }

    return res.status(200).json({ success: true, message: 'Notification marked as read' });
  } catch (error) {
    next(error);
  }
};
