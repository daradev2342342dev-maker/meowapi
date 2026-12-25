import { randomUUID } from 'node:crypto';
import { couponService } from '../services/couponService.js';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { auditService } from '../services/auditService.js';

export const validateCoupon = async (req, res, next) => {
  try {
    const { code, subtotal, email } = req.body;
    const result = await couponService.validateCoupon(code, Number(subtotal), email);

    if (!result.valid) {
      return res.status(400).json({
        success: false,
        message: result.message,
        data: null,
        error: 'INVALID_COUPON'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Coupon applied successfully',
      data: result,
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const adminGetCoupons = async (req, res, next) => {
  try {
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('coupons').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json({ success: true, data: { coupons: data } });
    }
    return res.status(200).json({ success: true, data: { coupons: db.coupons } });
  } catch (error) {
    next(error);
  }
};

export const adminCreateCoupon = async (req, res, next) => {
  try {
    const newCoupon = {
      id: randomUUID(),
      code: req.body.code.trim().toUpperCase(),
      description: req.body.description || '',
      discount_type: req.body.discount_type,
      discount_value: Number(req.body.discount_value),
      minimum_amount: Number(req.body.minimum_amount || 0),
      maximum_discount: req.body.maximum_discount ? Number(req.body.maximum_discount) : null,
      usage_limit: req.body.usage_limit ? parseInt(req.body.usage_limit, 10) : null,
      per_user_limit: parseInt(req.body.per_user_limit || 1, 10),
      usage_count: 0,
      active: req.body.active !== false,
      expires_at: req.body.expires_at || null,
      created_at: new Date().toISOString()
    };

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('coupons').insert(newCoupon).select().single();
      if (error) throw error;
      return res.status(201).json({ success: true, data: { coupon: data } });
    }

    db.coupons.push(newCoupon);
    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'create_coupon',
      entity: 'coupon',
      entityId: newCoupon.id,
      newValue: newCoupon
    });

    return res.status(201).json({ success: true, data: { coupon: newCoupon } });
  } catch (error) {
    next(error);
  }
};

export const adminDeleteCoupon = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      await supabase.from('coupons').delete().eq('id', id);
    } else {
      const idx = db.coupons.findIndex(c => c.id === id);
      if (idx >= 0) db.coupons.splice(idx, 1);
    }

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'delete_coupon',
      entity: 'coupon',
      entityId: id
    });

    return res.status(200).json({ success: true, message: 'Coupon removed' });
  } catch (error) {
    next(error);
  }
};
