import { randomUUID } from 'node:crypto';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';

export const auditService = {
  /**
   * Record admin action
   */
  async logAction(entry) {
    const logItem = {
      id: randomUUID(),
      admin_id: entry.adminId || null,
      admin_username: entry.adminUsername || 'admin',
      action: entry.action,
      entity: entry.entity,
      entity_id: String(entry.entityId || ''),
      old_value: entry.oldValue || null,
      new_value: entry.newValue || null,
      ip_address: entry.ip || '127.0.0.1',
      user_agent: entry.userAgent || 'system',
      created_at: new Date().toISOString()
    };

    logger.info('Audit log created', {
      action: logItem.action,
      entity: logItem.entity,
      entityId: logItem.entity_id
    });

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      await supabase.from('activity_logs').insert(logItem);
    } else {
      db.activity_logs.unshift(logItem);
    }
  }
};
