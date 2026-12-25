// TopupFox direct top-ups, with the default admin sync markup.
const tokens = [
  [16, 0.19], [80, 0.89], [240, 2.57], [400, 4.26], [560, 5.97],
  [830, 8.51], [1245, 12.85], [2508, 25.85], [4180, 42.65], [8360, 85.28]
];

export const hokPackages = [
  ...tokens.map(([amount, cost]) => [amount + ' Tokens', String(amount), cost]),
  ['Weekly Card', 'weekly_card', 0.98],
  ['Weekly Card Plus', 'weekly_card_plus', 2.95],
  ['Double Token Lucky Bag', 'double_token_lucky_bag', 0.35],
  ['Honor Point Value Pack', 'honor_point_value_pack', 0.35],
  ['Premium Purchase Rebate Pack', 'premium_purchase_rebate_pack', 1.21],
  ['Standard Purchase Rebate Pack', 'standard_purchase_rebate_pack', 0.35],
  ['Infernal Shadow Zilong', 'infernal_shadow_zilong', 0.48]
].map(([name, code, cost], index) => ({
  name, sku: 'HOK-' + code.toUpperCase().replaceAll('_', '-'),
  provider_product_code: 'hok_' + code,
  section: 'GENERAL', image_url: '/assets/games/honor-of-kings.webp',
  price: Number((cost * 1.15).toFixed(2)), currency: 'USD',
  stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true,
  status: 'active', sort_order: index + 1
}));
