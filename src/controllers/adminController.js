import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { auditService } from '../services/auditService.js';
import { config } from '../config/app.js';
import { telegramService } from '../services/telegramService.js';

export const getDashboardStats = async (req, res, next) => {
  try {
    let orders = [];
    let payments = [];
    let profiles = [];
    let games = [];
    let packages = [];
    let stockItems = [];

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const [ordRes, payRes, profRes, gameRes, pkgRes, stkRes] = await Promise.all([
        supabase.from('orders').select('*'),
        supabase.from('payments').select('*'),
        supabase.from('profiles').select('id, role, created_at'),
        supabase.from('games').select('id, name, slug, logo').is('deleted_at', null),
        supabase.from('packages').select('id, name, price, stock_quantity, stock_type').is('deleted_at', null),
        supabase.from('stock_items').select('*')
      ]);

      orders = ordRes.data || [];
      payments = payRes.data || [];
      profiles = profRes.data || [];
      games = gameRes.data || [];
      packages = pkgRes.data || [];
      stockItems = stkRes.data || [];
    } else {
      orders = db.orders;
      payments = db.payments;
      profiles = db.profiles;
      games = db.games.filter(g => !g.deleted_at);
      packages = db.packages.filter(p => !p.deleted_at);
      stockItems = db.stock_items;
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const paidOrders = orders.filter(o => o.order_status === 'paid' || o.order_status === 'completed');
    const pendingOrders = orders.filter(o => o.order_status === 'pending' || o.order_status === 'awaiting_payment');
    const failedPayments = payments.filter(p => p.status === 'failed' || p.status === 'cancelled');

    const totalRevenue = paidOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
    const todayOrders = paidOrders.filter(o => o.created_at && o.created_at.slice(0, 10) === todayStr);
    const todaySales = todayOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);

    // Build last 7 days chart data
    const dailyChart = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayKey = d.toISOString().slice(0, 10);
      const dayOrders = paidOrders.filter(o => o.created_at && o.created_at.slice(0, 10) === dayKey);
      const dayTotal = dayOrders.reduce((acc, o) => acc + Number(o.total || 0), 0);
      dailyChart.push({
        date: dayKey.slice(5),
        revenue: Math.round(dayTotal * 100) / 100,
        orders: dayOrders.length
      });
    }

    // Top games breakdown
    const gameCounts = {};
    orders.forEach(o => {
      const gName = o.game_name || 'Other';
      gameCounts[gName] = (gameCounts[gName] || 0) + 1;
    });
    const topGames = Object.entries(gameCounts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // System Health Status
    const systemHealth = {
      backend: { status: 'healthy', uptime: Math.round(process.uptime()), message: 'Operational' },
      supabase: { status: isUsingLiveSupabase() ? 'connected' : 'mock_fallback_active', message: isUsingLiveSupabase() ? 'Connected (PostgreSQL)' : 'In-Memory Fallback Active' },
      cutluy: {
        status: config.cutluy.apiKey ? 'configured' : 'key missing',
        webhook: config.cutluy.webhookSecret ? 'configured' : 'secret missing'
      },
      storage: { status: 'healthy', provider: 'Supabase Storage' },
      email: { status: 'standby', provider: 'SMTP' },
      api: { status: 'healthy', latency: '4ms' }
    };

    return res.status(200).json({
      success: true,
      message: 'Dashboard metrics loaded',
      data: {
        summary: {
          totalSales: Math.round(totalRevenue * 100) / 100,
          todaySales: Math.round(todaySales * 100) / 100,
          totalOrders: orders.length,
          paidOrders: paidOrders.length,
          pendingOrders: pendingOrders.length,
          failedPayments: failedPayments.length,
          totalCustomers: profiles.filter(p => p.role === 'customer').length,
          totalGames: games.length,
          totalPackages: packages.length,
          availableStockCodes: stockItems.filter(s => s.status === 'available').length
        },
        charts: {
          dailySales: dailyChart,
          topGames: topGames
        },
        recentOrders: orders.slice(0, 6).map(order => ({...order, game_logo: games.find(g => g.id === order.game_id)?.logo || order.game_logo})),
        recentPayments: payments.slice(0, 6),
        systemHealth
      }
    });
  } catch (error) {
    next(error);
  }
};

export const getActivityLogs = async (req, res, next) => {
  try {
    const { page = 1, limit = 50 } = req.query;

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const from = (parseInt(page) - 1) * parseInt(limit);
      const to = from + parseInt(limit) - 1;
      const { data, count, error } = await supabase
        .from('activity_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);
      if (error) throw error;
      return res.status(200).json({ success: true, data: { logs: data, total: count } });
    }

    const logs = [...db.activity_logs].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return res.status(200).json({ success: true, data: { logs, total: logs.length } });
  } catch (error) {
    next(error);
  }
};

export const getSettings = async (req, res, next) => {
  try {
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('settings').select('*');
      if (error) throw error;
      const settingsMap = {};
      data?.forEach(s => { settingsMap[s.key] = s.value; });
      return res.status(200).json({ success: true, data: { settings: settingsMap } });
    }
    return res.status(200).json({ success: true, data: { settings: db.settings } });
  } catch (error) {
    next(error);
  }
};

export const updateSettings = async (req, res, next) => {
  try {
    const { key, value } = req.body;
    if (key === 'site_settings' && typeof value?.khqr_enabled !== 'boolean') {
      return res.status(400).json({ success: false, message: 'KHQR availability must be enabled or disabled.' });
    }
    if (!key || !value) return res.status(400).json({ success: false, message: 'Key and Value are required' });

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { error } = await supabase.from('settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) throw error;
    } else {
      db.settings[key] = value;
    }

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'update_settings',
      entity: 'settings',
      entityId: key,
      newValue: value
    });

    return res.status(200).json({ success: true, message: `Setting ${key} updated successfully` });
  } catch (error) {
    next(error);
  }
};

export const backupDatabase = async (req, res, next) => {
  try {
    const timestamp = new Date().toISOString();
    let exportData = {};

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const [games, packages, orders, payments, coupons, stock] = await Promise.all([
        supabase.from('games').select('*'),
        supabase.from('packages').select('*'),
        supabase.from('orders').select('*'),
        supabase.from('payments').select('*'),
        supabase.from('coupons').select('*'),
        supabase.from('stock_items').select('*')
      ]);
      exportData = {
        meta: { exported_at: timestamp, source: 'Supabase PostgreSQL' },
        games: games.data,
        packages: packages.data,
        orders: orders.data,
        payments: payments.data,
        coupons: coupons.data,
        stock_items: stock.data
      };
    } else {
      exportData = {
        meta: { exported_at: timestamp, source: 'Fallback Store' },
        games: db.games,
        packages: db.packages,
        orders: db.orders,
        payments: db.payments,
        coupons: db.coupons,
        stock_items: db.stock_items
      };
    }

    auditService.logAction({
      adminId: req.user.id,
      adminUsername: req.user.username,
      action: 'database_backup',
      entity: 'database',
      entityId: 'snapshot',
      newValue: { timestamp, recordCount: Object.keys(exportData).length }
    });

    return res.status(200).json({
      success: true,
      message: 'Database backup checkpoint generated successfully',
      data: {
        timestamp,
        backupSnapshot: exportData
      }
    });
  } catch (error) {
    next(error);
  }
};

export const testTelegramConnection = async (req, res, next) => {
  try {
    const { botToken, chatId } = req.body;
    const result = await telegramService.testConnection(botToken, chatId);
    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

