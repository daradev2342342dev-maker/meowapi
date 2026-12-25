export const rosLegacy = {

  name: 'ROS LEGACY', slug: 'ros-legacy', category: 'Battle Royale',
  platform: 'Mobile', publisher: '', country_flag: '🌐', server_region: 'Global',
  logo: '/assets/games/ros-legacy.webp', banner: '/assets/banner-meowstore.jpg',
  description: 'Top up ROS LEGACY diamonds with your Player ID and Server ID.',
  account_fields: [
    { name: 'player_id', label: 'PLAYER ID', placeholder: 'Enter Player ID', required: true },
    { name: 'server_id', label: 'SERVER ID', placeholder: 'Server ID', required: true }
  ],
  status: 'active', sort_order: 17, featured: false, popular: false
};

// TopupFox catalog snapshot. Use the admin sync default of 15% for initial prices.
const costs = [
  [200, 3.42], [300, 5.15], [400, 6.83], [500, 8.55],
  [1000, 17.15], [1500, 25.68], [2000, 34.24], [3000, 51.37],
  [4000, 68.48], [5000, 85.61], [10000, 171.23], [15000, 256.84]
];

export const rosPackages = costs.map(([amount, cost], index) => ({
  name: amount + ' Diamonds',
  sku: 'ROS-LEGACY-' + amount,
  provider_product_code: 'ros_legacy_' + amount + '_diamonds',
  section: 'GENERAL', diamond_count: amount, image_url: '/assets/pink-diamond.png',
  price: Number((cost * 1.15).toFixed(2)), currency: 'USD',
  stock_type: 'unlimited', stock_quantity: 9999, auto_delivery: true,
  status: 'active', sort_order: index + 1
}));
