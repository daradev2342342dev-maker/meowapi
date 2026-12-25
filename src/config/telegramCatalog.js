export const telegramGame = {
  name: 'Telegram', slug: 'telegram', category: 'Social',
  platform: 'Mobile', publisher: 'Telegram', country_flag: '🌐', server_region: 'Global',
  logo: '/assets/games/telegram.webp', banner: '/assets/banner-meowstore.jpg',
  description: 'Send Stars or Telegram Premium to a Telegram username.',
  account_fields: [
    { name: 'player_id', label: 'TELEGRAM USERNAME', placeholder: '@username', required: true }
  ],
  status: 'active', sort_order: 18, featured: false, popular: false
};

// One direct-delivery item per denomination, using the admin sync default of 15%.
const stars = [
  ['50', 0.82], ['75', 1.23], ['100', 1.64], ['150', 2.45],
  ['250', 4.09], ['350', 5.72], ['500', 8.17], ['750', 12.26],
  ['1000', 16.33], ['1500', 24.49], ['2500', 40.83], ['5000', 81.64],
  ['10000', 163.29], ['25k', 408.59], ['35k', 572.03], ['50k', 817.17],
  ['100k', 1634.35], ['150k', 2451.52], ['500k', 8171.73], ['1m', 16343.46]
];
const premium = [[3, 13.05], [6, 17.4], [12, 31.56]];

export const telegramPackages = [
  ...stars.map(([amount, cost]) => [amount.toUpperCase() + ' Stars', amount + '_stars', cost]),
  ...premium.map(([months, cost]) => ['Premium ' + months + ' Months', 'premium_' + months + '_months', cost])
].map(([name, code, cost], index) => ({
  name, sku: 'TG-' + code.toUpperCase().replaceAll('_', '-'),
  provider_product_code: 'telegram_' + code,
  section: 'GENERAL', image_url: telegramGame.logo,
  price: Number((cost * 1.15).toFixed(2)), currency: 'USD',
  stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true,
  status: 'active', sort_order: index + 1
}));
