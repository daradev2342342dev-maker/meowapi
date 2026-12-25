import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { cutLuyProvider, paymentError } from '../providers/payments/cutluy.js';

export async function khqrAvailable() {
  if (!cutLuyProvider.settings.apiKey) return false;
  let settings = db.settings.site_settings;
  if (isUsingLiveSupabase()) {
    const { data, error } = await getSupabase().from('settings').select('value')
      .eq('key', 'site_settings').maybeSingle();
    if (error) throw paymentError('Could not check KHQR availability', 503);
    settings = data?.value;
  }
  return settings?.khqr_enabled !== false;
}

export async function requireKhqr() {
  if (!await khqrAvailable()) throw paymentError('KHQR is temporarily closed. Please try again later.', 503);
}
