import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';

export const couponService = {
  /**
   * Validate coupon code against order subtotal and customer
   */
  async validateCoupon(code, subtotal, customerEmail = null) {
    if (!code) return { valid: false, message: 'Coupon code required' };
    const cleanCode = code.trim().toUpperCase();

    let coupon = null;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data } = await supabase
        .from('coupons')
        .select('*')
        .eq('code', cleanCode)
        .eq('active', true)
        .single();
      coupon = data;
    } else {
      coupon = db.coupons.find(c => c.code === cleanCode && c.active);
    }

    if (!coupon) {
      return { valid: false, message: 'Invalid or inactive coupon code' };
    }

    // Check expiration
    if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
      return { valid: false, message: 'Coupon has expired' };
    }

    // Check minimum spend
    if (coupon.minimum_amount && subtotal < Number(coupon.minimum_amount)) {
      return {
        valid: false,
        message: `Order must be at least $${Number(coupon.minimum_amount).toFixed(2)} to use this coupon`
      };
    }

    // Check total usage limit
    if (coupon.usage_limit && (coupon.usage_count || 0) >= coupon.usage_limit) {
      return { valid: false, message: 'Coupon usage limit has been reached' };
    }

    // Calculate discount
    let discount = 0;
    if (coupon.discount_type === 'percentage') {
      discount = (subtotal * Number(coupon.discount_value)) / 100;
    } else {
      discount = Number(coupon.discount_value);
    }

    // Cap maximum discount
    if (coupon.maximum_discount && discount > Number(coupon.maximum_discount)) {
      discount = Number(coupon.maximum_discount);
    }

    // Never exceed subtotal
    discount = Math.min(discount, subtotal);
    discount = Math.round(discount * 100) / 100;

    return {
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        discountType: coupon.discount_type,
        discountValue: Number(coupon.discount_value),
        calculatedDiscount: discount
      },
      discount: discount
    };
  }
};
