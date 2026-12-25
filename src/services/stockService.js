import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';

export const stockService = {
  /**
   * Check stock availability for a package
   */
  async checkStock(packageId, quantity = 1) {
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data: pkg } = await supabase
        .from('packages')
        .select('*')
        .eq('id', packageId)
        .single();

      if (!pkg) throw new Error('Package not found');
      if (pkg.stock_type === 'unlimited') return { available: true, stockType: 'unlimited' };

      if (['digital_code','voucher'].includes(pkg.stock_type)) {
        const { count } = await supabase
          .from('stock_items')
          .select('*', { count: 'exact', head: true })
          .eq('package_id', packageId)
          .eq('status', 'available');

        return {
          available: (count || 0) >= quantity,
          availableCount: count || 0,
          stockType: 'digital_code'
        };
      }

      return {
        available: pkg.stock_quantity >= quantity,
        availableCount: pkg.stock_quantity,
        stockType: pkg.stock_type
      };
    }

    // Fallback store
    const pkg = db.packages.find(p => p.id === packageId);
    if (!pkg) throw new Error('Package not found');
    if (pkg.stock_type === 'unlimited') return { available: true, stockType: 'unlimited' };

    if (['digital_code','voucher'].includes(pkg.stock_type)) {
      const availableCodes = db.stock_items.filter(
        s => s.package_id === packageId && s.status === 'available'
      );
      return {
        available: availableCodes.length >= quantity,
        availableCount: availableCodes.length,
        stockType: 'digital_code'
      };
    }

    return {
      available: (pkg.stock_quantity || 0) >= quantity,
      availableCount: pkg.stock_quantity,
      stockType: pkg.stock_type
    };
  },

  /**
   * Allocate and reserve stock for an order
   */
  async allocateStock(packageId, orderId, quantity = 1) {
    logger.info('Allocating stock for order', { packageId, orderId, quantity });

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data: pkg } = await supabase.from('packages').select('*').eq('id', packageId).single();
      
      if (['digital_code','voucher'].includes(pkg.stock_type)) {
        const { data, error } = await supabase.rpc('allocate_store_codes', {
          pkg: packageId, ref: orderId, qty: quantity
        });
        if (error) throw error;
        return data;
      }

      if (pkg.stock_type === 'quantity') {
        await supabase
          .from('packages')
          .update({ stock_quantity: Math.max(0, pkg.stock_quantity - quantity) })
          .eq('id', packageId);
      }

      return [];
    }

    // Fallback store
    const pkg = db.packages.find(p => p.id === packageId);
    if (!pkg) throw new Error('Package not found');

    if (['digital_code','voucher'].includes(pkg.stock_type)) {
      const availableCodes = db.stock_items.filter(
        s => s.package_id === packageId && s.status === 'available'
      );

      if (availableCodes.length < quantity) {
        throw new Error('Insufficient digital code stock available');
      }

      const allocated = availableCodes.slice(0, quantity);
      allocated.forEach(item => {
        item.status = 'sold';
        item.sold_order_id = orderId;
        item.sold_at = new Date().toISOString();
      });

      return allocated.map(i => i.code);
    }

    if (pkg.stock_type === 'quantity') {
      pkg.stock_quantity = Math.max(0, (pkg.stock_quantity || 0) - quantity);
    }

    return [];
  }
};
