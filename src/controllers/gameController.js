import { isStorePackage } from '../services/catalog.js';
import { randomUUID } from 'node:crypto';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { auditService } from '../services/auditService.js';
import { topupFox } from '../providers/game/topupFox.js';
import { logger } from '../utils/logger.js';
import axios from 'axios';

export const getGames = async (req, res, next) => {
  try {
    const adminList = req.user && ['admin','super_admin'].includes(req.user.role);
    const { category, search, featured, popular, limit = adminList ? 1000 : 50, page = 1 } = req.query;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      let query = supabase.from('games').select('*,packages(price,status,deleted_at,provider_product_code,stock_type)', { count: 'exact' }).is('deleted_at', null);
      if (!adminList) query = query.eq('status','active');

      if (category && category !== 'all') {
        query = query.eq('category', category);
      }
      if (featured === 'true') {
        query = query.eq('featured', true);
      }
      if (popular === 'true') {
        query = query.eq('popular', true);
      }
      if (search) {
        query = query.ilike('name', `%${search}%`);
      }

      query = query.order('sort_order', { ascending: true });

      const from = (parseInt(page) - 1) * parseInt(limit);
      const to = from + parseInt(limit) - 1;
      query = query.range(from, to);

      const { data, error, count } = await query;
      if (error) throw error;

      return res.status(200).json({
        success: true,
        message: 'Games fetched',
        data: { games: data.map(({packages, ...game}) => {
          const prices = packages.filter(isStorePackage).map(p => p.price);
          return { ...game, package_count: prices.length, starting_price: prices.length ? Math.min(...prices) : 0 };
        }), total: count ?? data.length, page: parseInt(page), limit: parseInt(limit) },
        error: null
      });
    }

    // Fallback store
    let games = db.games.filter(g => !g.deleted_at && (adminList || g.status === 'active'));

    if (category && category !== 'all') {
      games = games.filter(g => g.category.toLowerCase() === category.toLowerCase());
    }
    if (featured === 'true') {
      games = games.filter(g => g.featured);
    }
    if (popular === 'true') {
      games = games.filter(g => g.popular);
    }
    if (search) {
      const q = search.toLowerCase();
      games = games.filter(g => g.name.toLowerCase().includes(q) || g.slug.toLowerCase().includes(q));
    }

    games.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));

    // Also attach starting price for game cards
    const enriched = games.map(g => {
      const pkgs = db.packages.filter(p => p.game_id === g.id && isStorePackage(p));
      const minPrice = pkgs.length > 0 ? Math.min(...pkgs.map(p => p.price)) : 0;
      return {
        ...g,
        starting_price: minPrice,
        package_count: pkgs.length
      };
    });

    return res.status(200).json({
      success: true,
      message: 'Games fetched',
      data: { games: enriched, total: enriched.length, page: 1, limit: 50 },
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const getGameBySlug = async (req, res, next) => {
  try {
    const { slug } = req.params;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data: game, error } = await supabase
        .from('games')
        .select('*')
        .eq('slug', slug)
        .eq('status', 'active')
        .is('deleted_at', null)
        .single();

      if (error || !game) {
        return res.status(404).json({ success: false, message: 'Game not found', data: null, error: 'NOT_FOUND' });
      }

      const { data: packages, error: packageError } = await supabase
        .from('packages')
        .select('*')
        .eq('game_id', game.id)
        .eq('status', 'active')
        .is('deleted_at', null)
        .order('sort_order', { ascending: true });
      if (packageError) throw packageError;

      return res.status(200).json({
        success: true,
        message: 'Game details fetched',
        data: { game, packages: (packages || []).filter(isStorePackage) },
        error: null
      });
    }

    const game = db.games.find(g => g.slug === slug && g.status === 'active' && !g.deleted_at);
    if (!game) {
      return res.status(404).json({ success: false, message: 'Game not found', data: null, error: 'NOT_FOUND' });
    }

    const packages = db.packages
      .filter(p => p.game_id === game.id && isStorePackage(p))
      .sort((a, b) => a.sort_order - b.sort_order);

    return res.status(200).json({
      success: true,
      message: 'Game details fetched',
      data: { game, packages },
      error: null
    });
  } catch (error) {
    next(error);
  }
};

export const adminCreateGame = async (req, res, next) => {
  try {
    const gameData = req.body;
    const newGame = {
      id: randomUUID(),
      name: gameData.name,
      slug: gameData.slug || gameData.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      country_flag: gameData.country_flag || '🇰🇭',
      server_region: gameData.server_region || 'Cambodia',
      event_tag: gameData.event_tag || '',
      description: gameData.description || '',
      logo: gameData.logo,
      banner: gameData.banner || null,
      category: gameData.category || 'Mobile Games',
      platform: gameData.platform || 'Mobile',
      publisher: gameData.publisher || null,
      account_fields: gameData.account_fields || [{ name: 'player_id', label: 'User ID', required: true }],
      status: gameData.status || 'active',
      sort_order: parseInt(gameData.sort_order || 0, 10),
      featured: Boolean(gameData.featured),
      popular: Boolean(gameData.popular),
      created_at: new Date().toISOString()
    };

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('games').insert(newGame).select().single();
      if (error) throw error;
      return res.status(201).json({ success: true, message: 'Game created', data: { game: data } });
    }

    db.games.push(newGame);
    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'create_game',
      entity: 'game',
      entityId: newGame.id,
      newValue: newGame
    });

    return res.status(201).json({ success: true, message: 'Game created', data: { game: newGame } });
  } catch (error) {
    next(error);
  }
};

export const adminUpdateGame = async (req, res, next) => {
  try {
    const { id } = req.params;
    const updates = req.body;
    updates.updated_at = new Date().toISOString();

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('games').update(updates).eq('id', id).select().single();
      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Game updated', data: { game: data } });
    }

    const game = db.games.find(g => g.id === id);
    if (!game) return res.status(404).json({ success: false, message: 'Game not found', data: null });
    const oldCopy = { ...game };
    Object.assign(game, updates);

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'update_game',
      entity: 'game',
      entityId: id,
      oldValue: oldCopy,
      newValue: game
    });

    return res.status(200).json({ success: true, message: 'Game updated', data: { game } });
  } catch (error) {
    next(error);
  }
};

export const adminDeleteGame = async (req, res, next) => {
  try {
    const { id } = req.params;
    const deletedAt = new Date().toISOString();

    // Soft delete to protect historical orders and payment records
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      await supabase.from('games').update({ deleted_at: deletedAt, status: 'inactive' }).eq('id', id);
    } else {
      const game = db.games.find(g => g.id === id);
      if (game) {
        game.deleted_at = deletedAt;
        game.status = 'inactive';
      }
    }

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'soft_delete_game',
      entity: 'game',
      entityId: id
    });

    return res.status(200).json({ success: true, message: 'Game deleted (archived) successfully' });
  } catch (error) {
    next(error);
  }
};

/**
 * Public Check Player ID / In-Game Nickname Verification Endpoint
 * Checks across all systems (TopupFox API for Free Fire, MLBB, PUBGM, etc.; Roblox API; Email validation)
 */
export const checkPlayerId = async (req, res, next) => {
  try {
    const body = req.body ?? {};
    const query = req.query ?? {};
    if (req.method === 'GET' && !Object.keys(body).length && !Object.keys(query).length) {
      return res.json({
        success: true,
        message: 'Provide a player ID or username to check an account. Mobile Legends also requires a zone ID.',
        data: {
          example: '/api/games/check-id?slug=mobile-legends&player_id=YOUR_ID&server_id=YOUR_ZONE',
          method: 'POST',
          path: '/api/games/check-id',
          body: { slug: 'mobile-legends', player_id: 'YOUR_ID', server_id: 'YOUR_ZONE' }
        }
      });
    }

    const field = (...names) => {
      for (const source of [body, query]) {
        for (const name of names) {
          const value = source[name];
          if (typeof value === 'string' && value.trim()) return value.trim();
          if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
        }
      }
      return '';
    };
    const slug = field('slug', 'game', 'gameCode', 'game_code');
    const playerId = field('player_id', 'playerId', 'user_id', 'userId', 'userid', 'game_user_id', 'gameUserId', 'id', 'username', 'account');
    const serverId = field('server_id', 'serverId', 'zoneId', 'zoneid', 'zone_id');

    if (!playerId) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: 'Provide player_id or username in the JSON body or query string.',
        data: null
      });
    }

    const s = slug.toLowerCase();

    if (['ros-legacy', 'ros_legacy'].includes(s) && !serverId) {
      return res.status(400).json({
        success: false, valid: false, message: 'Please enter your Server ID for ROS LEGACY.',
        data: { valid: false, playerId, serverId }
      });
    }

    // Zone ID validation for Mobile Legends
    if ((s.includes('mobile-legends') || s.includes('mlbb')) && !serverId) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: 'Please enter your Zone ID (Server ID) for Mobile Legends.',
        data: { valid: false, playerId, serverId }
      });
    }

    // 1. Check Roblox Usernames via official Roblox User API
    if (s.includes('roblox')) {
      try {
        const robloxRes = await axios.post(
          'https://users.roblox.com/v1/usernames/users',
          { usernames: [playerId], excludeBannedUsers: true },
          { timeout: 8000 }
        );
        const userData = robloxRes.data?.data?.[0];
        if (userData && userData.id) {
          return res.status(200).json({
            success: true,
            valid: true,
            message: 'Roblox account verified successfully',
            data: {
              valid: true,
              username: userData.displayName || userData.name,
              robloxId: userData.id,
              region: 'Global',
              gameTitle: 'Roblox',
              gameCode: 'roblox',
              playerId: userData.name
            }
          });
        } else {
          return res.status(200).json({
            success: false,
            valid: false,
            message: 'Roblox username not found. Please check spelling.',
            data: { valid: false }
          });
        }
      } catch (err) {
        logger.warn('Roblox API verification error', { error: err.message });
        return res.status(503).json({
          success: false, valid: false,
          message: 'Roblox verification is temporarily unavailable.',
          data: { valid: false }
        });
      }
    }


    // 3. Direct In-Game API Check via TopupFox Provider (Free Fire, MLBB, PUBG Mobile, HOK, Ragnarok Origin, Eggy Party, etc.)
    const providerResult = await topupFox.checkId({
      gameCode: slug,
      userId: playerId,
      zoneId: serverId
    });

    if (providerResult.valid) {
      return res.status(200).json({
        success: true,
        valid: true,
        message: providerResult.formatOnly ? 'Username format accepted. Confirm the recipient before paying.' : 'Player ID successfully verified',
        data: {
          valid: true,
          username: providerResult.username,
          formatOnly: Boolean(providerResult.formatOnly),
          region: providerResult.formatOnly ? null : providerResult.region || 'Asia / Global',
          gameTitle: providerResult.gameTitle,
          gameCode: providerResult.gameCode,
          playerId: playerId,
          serverId: serverId || null
        }
      });
    }

    // A provider failure cannot establish that a player exists.
    if (providerResult.unavailable) {
      return res.status(503).json({
        success: false, valid: false,
        message: 'Player verification is temporarily unavailable. Please try again later.',
        data: { valid: false }
      });
    }

    return res.status(200).json({
      success: false,
      valid: false,
      message: providerResult.message || 'Player ID not found. Please verify your ID and Zone number.',
      data: {
        valid: false,
        playerId,
        serverId
      }
    });
  } catch (error) {
    logger.error('checkPlayerId unexpected error', { error: error.message });
    next(error);
  }
};

// The reseller account and wholesale catalog are for administrators only.
export const getProviderProfile = async (req,res,next) => {
  try { res.json(await topupFox.getProfile()); } catch (error) { next(error); }
};
export const getProviderProducts = async (req,res,next) => {
  try { res.json(await topupFox.getProducts(req.query.game_code || req.query.game || req.body?.game_code)); }
  catch (error) { next(error); }
};
export const getProviderCategories = async (req,res,next) => {
  try { res.json(await topupFox.getCategories()); } catch (error) { next(error); }
};
export const getProviderCheckOrder = async (req,res,next) => {
  try {
    const order = await topupFox.checkOrder(req.query.id || req.query.reference || req.body?.reference);
    res.json({success:true, data:order});
  } catch (error) { next(error); }
};
