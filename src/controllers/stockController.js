import { randomUUID } from 'node:crypto';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { auditService } from '../services/auditService.js';

export const adminGetStock = async (req, res, next) => {
  try {
    const { packageId, status } = req.query;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      let query = supabase.from('stock_items').select('*, packages(name, sku)');
      if (packageId) query = query.eq('package_id', packageId);
      if (status) query = query.eq('status', status);
      const { data, error } = await query.order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json({ success: true, data: { stockItems: data } });
    }

    let items = [...db.stock_items];
    if (packageId) items = items.filter(s => s.package_id === packageId);
    if (status) items = items.filter(s => s.status === status);

    const enriched = items.map(item => {
      const pkg = db.packages.find(p => p.id === item.package_id);
      return {
        ...item,
        package_name: pkg ? pkg.name : 'Unknown',
        package_sku: pkg ? pkg.sku : 'N/A'
      };
    });

    return res.status(200).json({ success: true, data: { stockItems: enriched } });
  } catch (error) {
    next(error);
  }
};

export const adminAddStock = async (req, res, next) => {
  try {
    const { package_id, codes, single_code } = req.body;
    if (!package_id) {
      return res.status(400).json({ success: false, message: 'package_id is required' });
    }

    // Support single code or batch textarea of codes separated by newlines
    let codeList = [];
    if (codes && typeof codes === 'string') {
      codeList = codes
        .split('\n')
        .map(c => c.trim())
        .filter(c => c.length > 0);
    } else if (single_code) {
      codeList = [single_code.trim()];
    }

    if (codeList.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid codes provided' });
    }

    const newItems = codeList.map(code => ({
      id: randomUUID(),
      package_id,
      code,
      status: 'available',
      sold_order_id: null,
      created_at: new Date().toISOString()
    }));

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('stock_items').insert(newItems).select();
      if (error) throw error;
      return res.status(201).json({ success: true, message: `Added ${newItems.length} code(s)`, data: { count: newItems.length } });
    }

    db.stock_items.push(...newItems);
    
    // Update package quantity count
    const pkg = db.packages.find(p => p.id === package_id);
    if (pkg && pkg.stock_type === 'digital_code') {
      const count = db.stock_items.filter(s => s.package_id === package_id && s.status === 'available').length;
      pkg.stock_quantity = count;
    }

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'add_stock_codes',
      entity: 'stock_item',
      entityId: package_id,
      newValue: { count: newItems.length }
    });

    return res.status(201).json({ success: true, message: `Added ${newItems.length} code(s)`, data: { count: newItems.length } });
  } catch (error) {
    next(error);
  }
};

export const adminDeleteStock = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      await supabase.from('stock_items').delete().eq('id', id);
    } else {
      const idx = db.stock_items.findIndex(s => s.id === id);
      if (idx >= 0) db.stock_items.splice(idx, 1);
    }

    return res.status(200).json({ success: true, message: 'Stock item deleted' });
  } catch (error) {
    next(error);
  }
};
