import '../../config/app.js';
import { ResellerClient } from './reseller_client.mjs';

const games = new Map(Object.entries({
  'ros-legacy': 'ros_legacy',
  'mobile-legends': 'mlbb', 'free-fire-kh': 'free-fire-kh-instant',
  'free-fire-global': 'ff_global', 'pubg-mobile': 'pubg', 'magic-chest-gogo': 'magic_chess',
  'genshin-impact': 'genshin', 'honkai-star-rail': 'honkai_star_rail',
  'honor-of-kings': 'hok', 'valorant': 'valorant_kh'
}));
const client = new ResellerClient({
  uid: Number(process.env.TOPUPFOX_UID),
  apiKey: process.env.TOPUPFOX_API_KEY,
  apiSecret: process.env.TOPUPFOX_API_SECRET
});

function failure(message, statusCode = 503) {
  return Object.assign(new Error(message), { statusCode });
}
function code(value) {
  if (!['number','string'].includes(typeof value) || !/^[a-z0-9_-]{1,100}$/i.test(String(value || ''))) throw failure('Invalid TopupFox code', 400);
  return String(value);
}
async function call(fn, missing) {
  if (!topupFox.configured) throw failure('TopupFox is not configured.');
  try { return await fn(); }
  catch (e) {
    if (missing && e.status === 404) throw failure(missing, 404);
    throw failure(e.status === 429 ? 'TopupFox is busy. Please try again later.' : 'TopupFox request failed. Please contact support.', 502);
  }
}
function telegramRecipient(value) {
  const username = String(value || '').trim().replace(/^@/, '');
  if (!/^[a-zA-Z][a-zA-Z0-9_]{2,31}$/.test(username)) {
    throw failure('Enter a Telegram username, such as @username.', 400);
  }
  return username;
}

const fields = (id, zone) => ({ player_id: String(id).trim(), ...(zone ? {server_id: String(zone).trim()} : {}) });
const cache = new Map();

export const topupFox = {
  configured: Boolean(client.uid && client.apiKey && client.apiSecret),
  mapSlugToGameCode(slug) {
    const value = typeof slug === 'string' ? slug.trim() : slug;
    if (typeof value === 'string' && /^roblox(?:[ _-]?send)?$/i.test(value)) return 'roblox_send';
    return games.get(value) || code(value);
  },
  async getProfile() {
    const profile = await call(() => client.me());
    const raw = profile?.balance;
    const balance = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    if (!Number.isFinite(balance)) throw failure('Unable to check delivery availability.');
    return { success: true, uid: client.uid, balance };
  },
  async getCategories() {
    const list = await call(() => client.games());
    return { success: true, categories: list.map(({code,name,input_fields}) => ({code,name,input_fields})) };
  },
  deposits: () => call(() => client.deposits()),
  orders: () => call(() => client.orders()),
  checkOrder(id) {
    const key = code(id);
    return call(() => client.orderStatus(key), 'TopupFox order not found. Use a reseller order ID from Orders.');
  },
  async getProducts(slug) {
    const gameCode = this.mapSlugToGameCode(slug);
    const cached = cache.get(gameCode);
    if (cached?.expires > Date.now()) return cached.result;
    const game = await call(() => client.game(gameCode), 'TopupFox game not found. Check the game code.');
    const supported = gameCode === 'telegram'
      ? game.input_fields.length === 1 && game.input_fields[0] === 'username'
      : game.input_fields.includes('player_id') && game.input_fields.every(k => ['player_id','server_id'].includes(k));
    if (!game.is_active || game.code !== gameCode || !supported) {
      throw failure('This game does not support direct player ID top-ups.', 409);
    }
    const products = game.items.filter(i => i.is_active && i.stock_status === 'instock' && Number(i.price) > 0)
      .map(({code,name,price}) => ({product_code:code,name,price:Number(price)}));
    const result = {success:true, products, fields:game.input_fields, gameCode};
    cache.set(gameCode, {result, expires:Date.now()+60000});
    return result;
  },
  async checkId({gameCode, userId, zoneId}) {
    const game = this.mapSlugToGameCode(gameCode);
    // Telegram lookup accepts unknown recipients. Validate syntax only.
    if (game === 'telegram') {
      return { valid: true, username: '@' + telegramRecipient(userId), gameCode: game, formatOnly: true };
    }
    try {
      const result = await call(() => client.lookup(game, fields(userId, zoneId)));
      return { valid:result.valid === true, username:result.name || userId, gameCode:game,
        message:result.valid ? undefined : 'Player not found. Check your ID and server.' };
    } catch { return {valid:false, unavailable:true}; }
  },
  async requireFunds(slug, itemCode, catalog, admin = false) {
    const { products } = catalog ?? await this.getProducts(slug);
    const item = products.find(p => p.product_code === itemCode);
    if (!item || !Number.isFinite(item.price) || item.price <= 0) {
      throw failure('This package is unavailable. Select another package.', 409);
    }
    const { balance } = await this.getProfile();
    if (!Number.isFinite(balance)) throw failure('Unable to check delivery availability.');
    if (balance < item.price) {
      const error = failure(admin
        ? 'Check the TopupFox balance and fund the reseller account before retrying.'
        : 'This package is temporarily out of stock. Choose another package or check again later.', 409);
      error.code = 'TOPUPFOX_LOW_BALANCE';
      throw error;
    }
  },
  async verifyPackage(slug, itemCode, player, server, quantity) {
    if (!player || Number(quantity) !== 1) throw failure('Enter a player ID and select one top-up.', 400);
    if (!itemCode) throw failure('This package has no TopupFox item code.', 409);
    const catalog = await this.getProducts(slug);
    await this.requireFunds(slug, itemCode, catalog);
    if (catalog.fields.includes('server_id') && !String(server || '').trim()) throw failure('Server ID is required.', 400);
    const result = await this.checkId({gameCode:slug,userId:player,zoneId:server});
    if (!result.valid) throw failure(result.message || 'Player verification unavailable.', result.unavailable ? 503 : 400);
    return result.username;
  },
  async createOrder(order) {
    const gameCode = this.mapSlugToGameCode(order.game_slug);
    const itemCode = code(order.provider_product_code);
    return call(() => client.order({ gameCode, itemCode, reference:order.order_id,
      ...(gameCode === 'telegram' ? { username: telegramRecipient(order.player_id) } : fields(order.player_id, order.server_id)) }));
  }
};

