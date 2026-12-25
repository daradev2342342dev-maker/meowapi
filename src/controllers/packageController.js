import { isStorePackage } from '../services/catalog.js';
import { randomUUID } from 'node:crypto';
import { db, getSupabase, isUsingLiveSupabase, persistFallbackStore } from '../config/supabase.js';
import { auditService } from '../services/auditService.js';
import { topupFox } from '../providers/game/topupFox.js';
import { packageSchema } from '../validators/schemas.js';

export const getPackagesByGame = async (req, res, next) => {
  try {
    const { gameId } = req.params;
    const includeAll = ['admin', 'super_admin'].includes(req.user?.role) &&
      (req.query.all === 'true' || req.query.admin === 'true');

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      let query = supabase
        .from('packages')
        .select('*')
        .eq('game_id', gameId)
        .is('deleted_at', null);

      if (!includeAll) {
        query = query.eq('status', 'active');
      }

      query = query.order('sort_order', { ascending: true });

      const { data, error } = await query;
      if (error) throw error;
      return res.status(200).json({ success: true, data: { packages: includeAll ? data : data.filter(isStorePackage) } });
    }

    let packages = db.packages
      .filter(p => p.game_id === gameId && !p.deleted_at);

    if (!includeAll) {
      packages = packages.filter(isStorePackage);
    }

    packages.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));

    return res.status(200).json({ success: true, data: { packages } });
  } catch (error) {
    next(error);
  }
};

function invalid(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

async function packageGame(gameId) {
  if (!gameId) invalid('Select a game first.');
  if (!isUsingLiveSupabase()) return db.games.find(g => g.id === gameId && !g.deleted_at);
  const { data, error } = await getSupabase().from('games').select('id,slug')
    .eq('id',gameId).is('deleted_at',null).maybeSingle();
  if (error) throw error;
  return data;
}

async function validateProducts(gameId, rows, normalizeLegacy = false) {
  const game = await packageGame(gameId);
  if (!game) invalid('Game not found.', 404);
  const direct = rows.filter(p => p.status === 'active' && !['digital_code','voucher'].includes(p.stock_type));
  if (!direct.length) return;
  if (direct.some(p => !p.provider_product_code)) {
    invalid('Select a TopupFox product or save this package as inactive.');
  }
  const { products } = await topupFox.getProducts(game.slug);
  for (const row of direct) {
    // Only convert a legacy Robux denomination when that exact quantity is available.
    const legacy = game.slug === 'roblox' && /^ROBLOX_(\d+)$/.exec(row.provider_product_code);
    if (normalizeLegacy && legacy) {
      const code = 'roblox_send_' + legacy[1];
      if (!products.some(p => p.product_code === code)) {
        invalid(legacy[1] + ' Robux is unavailable on Roblox Send. Select an available amount or keep this package inactive.');
      }
      row.provider_product_code = code;
    }
    const match = products.find(p => p.product_code === row.provider_product_code);
    if (!match || !/^[a-z0-9_-]+$/.test(row.provider_product_code)) invalid('Unavailable product for this game: ' + row.provider_product_code + '. Choose a current TopupFox product.');
  }
}

function sellingPrice(value) {
  const price = Number(value);
  if (!['number','string'].includes(typeof value) || !Number.isFinite(price) || price < 0.01 ||
      Number(price.toFixed(2)) !== price) invalid('Enter a positive selling price with up to two decimal places.');
  return price;
}

function packageFields(item) {
  const result = packageSchema.safeParse({
    ...item,
    name: String(item.name || '').trim(),
    sku: String(item.sku || '').trim(),
    provider_product_code: String(item.provider_product_code || '').trim() || null,
    section: item.section || 'BEST SELLING',
    price: sellingPrice(item.price),
    compare_price: item.compare_price ? Number(item.compare_price) : null
  });
  if (!result.success) {
    const issue = result.error.issues[0];
    invalid(issue.path.join('.') + ': ' + issue.message);
  }
  const row = result.data;
  if (row.image_url && !/^(?:https?:\/\/|\/(?:assets|uploads)\/)/i.test(row.image_url)) {
    invalid('Choose a store image or enter an HTTP or HTTPS image URL.');
  }
  return row;
}

function packageError(error, res, next) {
  if (error.code === '23505') return res.status(409).json({success:false,message:'Package already exists. Check the SKU and product code.'});
  return next(error);
}

async function createPackages(req, res, next, batch) {
  try {
    const game_id = req.body?.game_id;
    const items = batch ? req.body?.packages : [req.body];
    if (!game_id || !Array.isArray(items) || !items.length) invalid('Select a game and at least one package.');
    const rows = items.map((item, index) => {
      if (!item || typeof item !== 'object') invalid('Invalid package.');
      const fields = packageFields({ ...item, game_id, sku: item.sku || 'SKU-' + randomUUID(),
        sort_order: item.sort_order ?? index + 1 });
      return { ...fields, id:randomUUID(), created_at:new Date().toISOString() };
    });
    const skus = new Set(rows.map(p => p.sku));
    if (skus.size !== rows.length) invalid('Duplicate SKU in import.',409);
    await validateProducts(game_id, rows, true);
    if (batch && req.body.fromProvider) {
      const codes = rows.map(p => p.provider_product_code);
      if (new Set(codes).size !== codes.length) invalid('Repeated provider item in import.',409);
      let existing;
      if (isUsingLiveSupabase()) {
        const {data,error} = await getSupabase().from('packages').select('provider_product_code')
          .eq('game_id',game_id).is('deleted_at',null);
        if (error) throw error;
        existing = data;
      } else existing = db.packages.filter(p => p.game_id === game_id && !p.deleted_at);
      if (existing.some(p => codes.includes(p.provider_product_code))) {
        invalid('A selected product already exists. Refresh packages before importing.',409);
      }
    }
    let created = rows;
    if (isUsingLiveSupabase()) {
      // One insert keeps a failed import from leaving a partial catalog.
      const {data,error} = await getSupabase().from('packages').insert(rows).select();
      if (error) throw error;
      created = data;
    } else {
      if (db.packages.some(p => skus.has(p.sku))) invalid('SKU already exists.',409);
      db.packages.push(...rows);
      persistFallbackStore();
    }
    await auditService.logAction({
      adminId:req.user.id, adminUsername:req.user.username,
      action:batch ? 'batch_create_packages' : 'create_package', entity:'package',
      entityId:batch ? game_id : created[0].id, newValue:batch ? {count:created.length} : created[0]
    });
    return res.status(201).json({success:true, message:batch ? 'Packages imported' : 'Package created',
      data:batch ? {packages:created} : {package:created[0]}});
  } catch (error) {
    return packageError(error,res,next);
  }
}

export const adminCreatePackage = (req,res,next) => createPackages(req,res,next,false);
export const adminBatchCreatePackages = (req,res,next) => createPackages(req,res,next,true);

export const adminSyncProviderPackages = async (req, res, next) => {
  try {
    const { game_id, provider_game_code, game_code } = req.body || {};
    
    const override = provider_game_code || game_code;
    if (!override && !game_id) return res.status(400).json({success:false, message:'Provide game_id or game_code.'});
    const game = override ? null : await packageGame(game_id);
    if (!override && !game) invalid('Game not found.',404);
    const gameCode = topupFox.mapSlugToGameCode(override || game.slug);
    const result = await topupFox.getProducts(gameCode);

    if (!result.success || !Array.isArray(result.products)) {
      return res.status(400).json({
        success: false,
        message: result.message || 'Failed to fetch provider products'
      });
    }

    return res.status(200).json({
      success: true,
      message: `Found ${result.products.length} products from upstream provider`,
      data: {
        game_code: gameCode,
        products: result.products
      }
    });
  } catch (error) {
    next(error);
  }
};

export const adminUpdatePackage = async (req, res, next) => {
  try {
    const { id } = req.params;
    let current;
    if (isUsingLiveSupabase()) {
      const {data,error} = await getSupabase().from('packages').select('*').eq('id',id).is('deleted_at',null).maybeSingle();
      if (error) throw error;
      current = data;
    } else current = db.packages.find(p => p.id === id && !p.deleted_at);
    if (!current) invalid('Package not found.',404);
    // Price changes must not rewrite delivery settings or depend on provider uptime.
    const priceOnly = Object.keys(req.body).length === 1 && Object.hasOwn(req.body, 'price');
    const updates = priceOnly ? { price: sellingPrice(req.body.price) } : packageFields({...current, ...req.body});
    if (!priceOnly) {
      const deliveryChanged = ['game_id','provider_product_code','stock_type','status'].some(key =>
        (current[key] ?? null) !== (updates[key] ?? null));
      if (deliveryChanged || /^ROBLOX_\d+$/.test(updates.provider_product_code)) {
        await validateProducts(updates.game_id, [updates], true);
      }
    }
    updates.updated_at = new Date().toISOString();

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('packages').update(updates).eq('id', id).is('deleted_at',null).select().single();
      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Package updated', data: { package: data } });
    }

    const pkg = db.packages.find(p => p.id === id);
    if (!pkg) return res.status(404).json({ success: false, message: 'Package not found' });
    const oldCopy = { ...pkg };
    Object.assign(pkg, updates);
    persistFallbackStore();

    auditService.logAction({
      adminId: req.user?.id || 'admin',
      adminUsername: req.user?.username || 'admin',
      action: 'update_package',
      entity: 'package',
      entityId: id,
      oldValue: oldCopy,
      newValue: pkg
    });

    return res.status(200).json({ success: true, message: 'Package updated', data: { package: pkg } });
  } catch (error) {
    return packageError(error,res,next);
  }
};

export const adminBulkStatusUpdate = async (req, res, next) => {
  try {
    const { ids, status } = req.body;
    if (!Array.isArray(ids) || !status) {
      return res.status(400).json({ success: false, message: 'ids array and status required' });
    }

    if (!['active','inactive'].includes(status)) invalid('Invalid status.');
    if (status === 'active') {
      let rows;
      if (isUsingLiveSupabase()) {
        const {data,error} = await getSupabase().from('packages').select('*').in('id',ids).is('deleted_at',null);
        if (error) throw error;
        rows = data;
      } else rows = db.packages.filter(p => ids.includes(p.id) && !p.deleted_at);
      for (const gameId of new Set(rows.map(p => p.game_id))) {
        await validateProducts(gameId, rows.filter(p => p.game_id === gameId).map(p => ({...p,status})));
      }
    }
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { error } = await supabase.from('packages').update({ status, updated_at: new Date().toISOString() }).in('id', ids);
      if (error) throw error;
    } else {
      db.packages.forEach(p => {
        if (ids.includes(p.id)) {
          p.status = status;
          p.updated_at = new Date().toISOString();
        }
      });
    }

    persistFallbackStore();
    return res.status(200).json({ success: true, message: `Updated status to ${status} for ${ids.length} packages` });
  } catch (error) {
    next(error);
  }
};

export const adminBulkPriceUpdate = async (req, res, next) => {
  try {
    const { ids, multiplier, fixedOffset } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'ids array is required' });
    }

    const mult = Number(multiplier ?? 1);
    const offset = Number(fixedOffset ?? 0);
    if (!Number.isFinite(mult) || mult <= 0 || !Number.isFinite(offset)) invalid('Invalid price adjustment.');

    let updatedCount = 0;
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data: pkgs, error } = await supabase.from('packages').select('id,price').in('id', ids).is('deleted_at',null);
      if (error) throw error;
      for (const p of (pkgs || [])) {
        const newPrice = Math.max(0.01, Number(((p.price * mult) + offset).toFixed(2)));
        const result = await supabase.from('packages').update({ price: newPrice, updated_at: new Date().toISOString() })
          .eq('id', p.id).eq('price',p.price).is('deleted_at',null).select('id').maybeSingle();
        if (result.error || !result.data) invalid('Price update stopped after ' + updatedCount + ' packages. Refresh before trying again.',409);
        updatedCount++;
      }
    } else {
      db.packages.forEach(p => {
        if (ids.includes(p.id)) {
          p.price = Math.max(0.01, Number(((p.price * mult) + offset).toFixed(2)));
          p.updated_at = new Date().toISOString();
          updatedCount++;
        }
      });
    }

    persistFallbackStore();
    return res.status(200).json({ success: true, message: `Updated prices for ${updatedCount} packages` });
  } catch (error) {
    next(error);
  }
};

export const adminDeletePackage = async (req, res, next) => {
  try {
    const { id } = req.params;
    const deletedAt = new Date().toISOString();

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const {error} = await supabase.from('packages').update({ deleted_at: deletedAt, status: 'inactive' })
        .eq('id', id).is('deleted_at',null).select('id').single();
      if (error) throw error;
    } else {
      const pkg = db.packages.find(p => p.id === id);
      if (pkg) {
        pkg.deleted_at = deletedAt;
        pkg.status = 'inactive';
        persistFallbackStore();
      }
    }

    auditService.logAction({
      adminId: req.user?.id || 'admin',
      adminUsername: req.user?.username || 'admin',
      action: 'soft_delete_package',
      entity: 'package',
      entityId: id
    });

    return res.status(200).json({ success: true, message: 'Package deleted successfully' });
  } catch (error) {
    next(error);
  }
};

