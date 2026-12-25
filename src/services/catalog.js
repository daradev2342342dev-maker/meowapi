// Keep public listings and checkout consistent. Live stock is checked on order creation.
export function isStorePackage(pkg) {
  if (!pkg || pkg.deleted_at || (pkg.status && pkg.status !== 'active') || !(Number(pkg.price) > 0)) return false;
  return ['digital_code', 'voucher'].includes(pkg.stock_type) || /^[a-z0-9_-]+$/.test(pkg.provider_product_code || '');
}
