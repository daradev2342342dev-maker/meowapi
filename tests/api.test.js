import assert from 'assert';
import http from 'http';
import crypto from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'cutluy-test-')));
Object.assign(process.env, {
  NODE_ENV: 'test', LOCAL_ADMIN_PASSWORD: crypto.randomUUID(), ADMIN_GOOGLE_EMAIL: '', ADDITIONAL_ADMIN_GOOGLE_EMAILS: '', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '', SUPABASE_PUBLISHABLE_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_ANON_KEY: '',
  CUTLUY_API_KEY: 'fake', CUTLUY_WEBHOOK_SECRET: 'fixture', TELEGRAM_BOT_TOKEN: '', TOPUPFOX_API_KEY: '', TOPUPFOX_API_SECRET: ''
});
const { default: app } = await import('../src/server.js');
const { CutLuyProvider, cutLuyProvider } = await import('../src/providers/payments/cutluy.js');
const { topupFox } = await import('../src/providers/game/topupFox.js');
const { telegramService } = await import('../src/services/telegramService.js');
const { emailService } = await import('../src/services/emailService.js');
emailService.sendMail = async () => {};
telegramService.sendMessage = async () => {};
telegramService.sendOrderNotification = telegramService.sendDeliveryNotification = async () => {};
topupFox.checkId = async () => ({ valid: true, username: 'Test Gamer' });
let deliveries = 0;
const { db } = await import('../src/config/supabase.js');
const { deliveryService } = await import('../src/services/deliveryService.js');
let resellerBalance = 100;
topupFox.getProfile = async () => ({success:true, balance:resellerBalance});
const getProviderCatalog = topupFox.getProducts;
topupFox.getProducts = async () => ({success:true,fields:['player_id'],products:db.packages.map(p=>({price:0.58,product_code:p.provider_product_code}))});
topupFox.createOrder = async () => ({id: ++deliveries, status:'success'});
const sessions = new Map();
cutLuyProvider.request = async (route, data) => {
  if (!data) return sessions.get(route.split('/').pop());
  assert.equal(route, '/payments');
  const id = 'P' + sessions.size;
  const result = { ...data, id, currency: 'USD', status: 'pending', qr_string: 'sample-qr',
    checkout_url: 'https://cutluy.com/pay/' + id, expires_at: new Date(Date.now() + 300000).toISOString() };
  sessions.set(id, result);
  return result;
};
import axios from 'axios';

const PORT = 5001;
let server;
const api = axios.create({
  baseURL: `http://localhost:${PORT}/api`,
  validateStatus: () => true
});

async function runTests() {
  console.log('--- Starting DaraTopup Backend Automated Test Suite ---');
  
  // Start server on test port 5001
  await new Promise((resolve) => {
    server = app.listen(PORT, () => {
      console.log(`Test server running on port ${PORT}`);
      resolve();
    });
  });

  try {
    const storefront = 'https://meowstore.vercel.app';
    const preflight = origin => api.options('/auth/google', {headers:{
      Origin:origin, 'Access-Control-Request-Method':'POST',
      'Access-Control-Request-Headers':'authorization,content-type'
    }});
    for (const origin of [storefront, 'http://localhost:5173', 'http://localhost:5174']) {
      const check = await preflight(origin);
      assert.equal(check.status,204);
      assert.equal(check.headers['access-control-allow-origin'], origin);
      assert.match(check.headers['access-control-allow-methods'],/POST/);
      assert.match(check.headers['access-control-allow-headers'],/authorization/i);
      assert.match(check.headers['access-control-allow-headers'],/content-type/i);
      const login = await api.post('/auth/google',{}, {headers:{Origin:origin}});
      assert.equal(login.status,401);
      assert.equal(login.headers['access-control-allow-origin'],origin);
    }
    const untrusted = storefront + '.example.invalid';
    assert.equal((await preflight(untrusted)).headers['access-control-allow-origin'],undefined);
    const denied = await api.post('/auth/google',{}, {headers:{Origin:untrusted}});
    assert.equal(denied.status,403);
    assert.equal(denied.data.error,'CSRF_REJECTED');
    assert.equal((await api.post('/auth/google',{}, {headers:{Referer:storefront+'/admin/login'}})).status,401);
    console.log('Google CORS preflight, login and origin rejection passed');

    // Exercise the HTTP adapter locally without consuming gateway quota.
    const gateway = http.createServer((req, res) => {
      if (req.headers.authorization !== 'Bearer fake') return res.writeHead(401).end();
      if (req.url === '/usage') return res.writeHead(429).end();
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', () => {
        const payload = JSON.parse(raw);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id: 'test_99', status: 'pending', currency: 'USD', ...payload, qr_string: 'test-payload',
          checkout_url: 'https://cutluy.com/pay/test_99', expires_at: new Date(Date.now()+300000).toISOString()
        }));
      });
    });
    await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
    try {
      const apiUrl = 'http://127.0.0.1:' + gateway.address().port;
      const provider = new CutLuyProvider({ apiUrl, apiKey: 'fake' });
      const checkout = await provider.createPayment({order_id: 'test-ref', total: 0.99, currency:'USD'});
      assert.equal(checkout.amount,0.99);
      assert.equal(checkout.qr_string,'test-payload');
      await assert.rejects(provider.request('/usage'), { statusCode: 429 });
      await assert.rejects(new CutLuyProvider({apiUrl, apiKey:'wrong'}).request('/usage'), { statusCode: 503 });
    } finally {
      gateway.close();
    }
    // 1. Health check
    console.log('[1/10] Testing /health endpoint...');
    const healthRes = await axios.get(`http://localhost:${PORT}/health`);
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthRes.data.status, 'OK');
    console.log('✅ Health check passed');

    const googleGuide = await api.get('/auth/google');
    assert.equal(googleGuide.status, 200);
    assert.equal(googleGuide.data.data.method, 'POST');
    assert.equal(googleGuide.data.data.path, '/api/auth/google');
    for (const adminOnly of [false, true]) {
      const visit = await api.get('/auth/google', {
        headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
        params: { adminOnly, next: 'https://example.invalid', accessToken: 'ignored' },
        maxRedirects: 0
      });
      assert.equal(visit.status, 302);
      assert.equal(visit.headers.location, storefront + (adminOnly ? '/admin/login' : '/customer-login'));
    }
    console.log('Google browser redirects and JSON guide passed');
    const authGuide = await api.get('/auth');
    assert.equal(authGuide.status, 200);
    assert.equal(authGuide.data.data.login.path, '/api/auth/login');
    assert.equal((await api.get('/auth/me')).status, 401);

    const originalCheck = topupFox.checkId;
    const checks = [];
    topupFox.checkId = async args => {
      checks.push(args);
      return { valid: true, username: 'Example' };
    };
    for (const path of ['/games/check-id', '/check-id', '/v1/game/check_id']) {
      const guide = await api.get(path);
      assert.equal(guide.status, 200);
      assert.equal(guide.data.data.path, '/api/games/check-id');
      assert.equal(guide.data.valid, undefined);
    }
    assert.equal((await api.post('/games/check-id', {})).status, 400);
    assert.equal((await api.get('/check-id?player_id=%20')).status, 400);
    assert.equal((await api.post('/games/check-id', {player_id: ['bad']})).status, 400);
    assert.equal((await api.get('/check-id?game=mlbb&user_id=42')).status, 400);
    assert.equal(checks.length, 0);
    const queryCheck = await api.get('/check-id?game=mlbb&user_id=00123&zone_id=456');
    assert.equal(queryCheck.data.valid, true);
    assert.deepEqual(checks[0], {gameCode:'mlbb', userId:'00123', zoneId:'456'});
    const bodyCheck = await api.post('/games/check-id', {game_code:'free-fire-kh',game_user_id:1234});
    assert.equal(bodyCheck.data.data.playerId, '1234');
    topupFox.checkId = async () => ({ valid: false, unavailable: true });
    assert.equal((await api.post('/check-id', { username: 'Example' })).status, 503);
    topupFox.checkId = async () => ({ valid: false, message: 'Unknown account' });
    assert.equal((await api.post('/check-id', { username: 'Example' })).data.valid, false);
    topupFox.checkId = originalCheck;
    console.log('Auth index, browser help, player aliases and validation passed');

    // 2. Admin Login
    console.log('[2/10] Testing Admin Login...');
    const loginRes = await api.post('/auth/login', {
      email: 'admin@daratopup.com',
      password: process.env.LOCAL_ADMIN_PASSWORD
    });
    assert.strictEqual(loginRes.status, 200);
    assert.strictEqual(loginRes.data.success, true);
    assert.ok(loginRes.data.data.token, 'Token should be returned');
    assert.strictEqual(loginRes.data.data.user.role, 'super_admin');
    const adminToken = loginRes.data.data.token;
    console.log('✅ Admin login passed');

    // 3. Customer Registration
    console.log('[3/10] Testing Customer Registration...');
    const testEmail = `gamer_${Date.now()}@example.com`;
    const regRes = await api.post('/auth/register', {
      username: `gamer_${Date.now().toString().slice(-4)}`,
      email: testEmail,
      password: 'password123',
      fullName: 'Test Gamer'
    });
    assert.strictEqual(regRes.status, 201);
    assert.strictEqual(regRes.data.success, true);
    const customerToken = regRes.data.data.token;
    const invalidLogin = await api.post('/auth', {});
    assert.equal(invalidLogin.status, 400);
    assert.equal(invalidLogin.data.error, 'VALIDATION_ERROR');
    const aliasLogin = await api.post('/auth', { email: testEmail, password: 'password123' });
    assert.equal(aliasLogin.status, 200);
    assert.ok(aliasLogin.data.data.token);
    assert.equal(aliasLogin.data.data.user.email, testEmail);
    console.log('POST /api/auth validation and login passed');
    console.log('✅ Customer registration passed');

    // 4. Fetch Games & Packages
    console.log('[4/10] Testing Games Catalog & Packages...');
    const gamesRes = await api.get('/games');
    assert.strictEqual(gamesRes.status, 200);
    assert.ok(gamesRes.data.data.games.length > 0, 'Games should be present');
    const mlbbGame = gamesRes.data.data.games.find(g => g.slug === 'mobile-legends');
    assert.ok(mlbbGame, 'Mobile Legends game exists');

    const adminHeaders = { Authorization: 'Bearer ' + adminToken };
    assert.equal((await api.get('/games/admin/all')).status,401);
    assert.equal((await api.get('/games/admin/all',{headers:adminHeaders})).status,200);
    const uploadIcon = async (bytes, token, target = 'logo') => {
      const form = new FormData();
      form.append('target', target);
      form.append('image', new Blob([bytes],{type:'image/png'}),'icon.png');
      return fetch(api.defaults.baseURL + '/upload/game-image', {
        method:'POST', headers:token ? {Authorization:'Bearer ' + token} : {},body:form
      });
    };
    assert.equal((await uploadIcon('bad')).status,401);
    assert.equal((await uploadIcon('bad',customerToken)).status,403);
    assert.equal((await uploadIcon('bad',adminToken)).status,422);
    assert.equal((await uploadIcon('bad',adminToken,'other')).status,400);
    const {default: sharp} = await import('sharp');
    const picture = await sharp({create:{width:128,height:80,channels:4,background:'#ee3388'}}).png().toBuffer();
    for (const [target,width,height] of [['logo',512,512],['banner',1600,900]]) {
      const uploaded = await uploadIcon(picture,adminToken,target);
      assert.equal(uploaded.status,201);
      const {data:asset} = await uploaded.json();
      assert.equal(asset.storage,'local');
      try {
        const image = await fetch(asset.url);
        const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
        assert.deepEqual([meta.format,meta.width,meta.height],['webp',width,height]);
        const saved = await api.put('/games/'+mlbbGame.id,{[target]:asset.url},{headers:adminHeaders});
        assert.equal(saved.status,200);
        assert.equal((await api.get('/games/mobile-legends')).data.data.game[target],asset.url);
        assert.equal((await api.get('/games')).data.data.games.find(g=>g.id===mlbbGame.id)[target],asset.url);
      } finally {
        await api.delete('/upload/'+asset.filename,{headers:adminHeaders});
      }
    }
    console.log('Admin image upload, validation, access and storefront tests passed');
    const gameDetailRes = await api.get('/games/mobile-legends');
    assert.strictEqual(gameDetailRes.status, 200);
    assert.ok(gameDetailRes.data.data.packages.length > 0, 'Packages should exist');
    const selectedPkg = gameDetailRes.data.data.packages.find(p => p.provider_product_code === 'mlbb_86');
    assert.ok(selectedPkg);
    assert.equal(gameDetailRes.data.data.packages.length,mlbbGame.package_count);
    const initialOrders = db.orders.length;
    resellerBalance = 0;
    assert.equal((await api.get('/orders')).data.data.method,'POST');
    const availability = () => api.get('/orders',{params:{packageId:selectedPkg.id}});
    const unavailable = await availability();
    assert.equal(unavailable.status,200);
    assert.equal(unavailable.data.data.available,false);
    assert.equal('balance' in unavailable.data.data,false);
    assert.equal((await api.get('/orders?packageId=')).status,400);
    const blocked = await api.post('/orders',{packageId:selectedPkg.id, playerId:'12345',serverId:'123'});
    assert.equal(blocked.status,409);
    assert.equal(blocked.data.error,'PACKAGE_UNAVAILABLE');
    assert.equal(blocked.data.data,null);
    assert.doesNotMatch(JSON.stringify(blocked.data),/balance|stack|topupfox/i);
    resellerBalance = NaN;
    assert.equal((await availability()).status,503);
    assert.equal(db.orders.length,initialOrders);
    resellerBalance = 0.58;
    assert.deepEqual((await availability()).data.data,{available:true});
    assert.equal(db.orders.length,initialOrders);
    const stale = await api.post('/orders',{packageId:selectedPkg.id, playerId:'12345',serverId:'123',expectedPrice:0.01});
    assert.equal(stale.status,409);
    assert.match(stale.data.message,/price changed/);
    console.log(`✅ Games and packages loaded: ${mlbbGame.name} (${gameDetailRes.data.data.packages.length} packages)`);

    // 5. Coupon Validation
    console.log('[5/10] Testing Coupon Validation...');
    const couponRes = await api.post('/coupons/validate', {
      code: 'DARATOPUP',
      subtotal: 10.00
    });
    assert.strictEqual(couponRes.status, 200);
    assert.strictEqual(couponRes.data.success, true);
    assert.strictEqual(couponRes.data.data.discount, 1.00);
    console.log('✅ Coupon validation passed');

    // 6. Create Order with Server-side Price Calculation
    console.log('[6/10] Testing Order Creation (DAT-YYYYMMDD-RANDOM)...');
    const orderRes = await api.post(
      '/orders',
      {
        packageId: selectedPkg.id,
        quantity: 1,
        playerId: '12345678',
        serverId: '2024',
        customerName: 'Test Gamer',
        customerEmail: testEmail,
        customerPhone: '+85512345678',
        couponCode: 'DARATOPUP',
        paymentMethod: 'cutluy'
      },
      {
        headers: { Authorization: `Bearer ${customerToken}` }
      }
    );

    assert.strictEqual(orderRes.status, 201);
    assert.strictEqual(orderRes.data.success, true);
    const order = orderRes.data.data.order;
    assert.ok(order.order_id.startsWith('DAT-'), 'Order ID must start with DAT-');
    assert.strictEqual(order.order_status, 'pending');
    console.log(`✅ Order created with ID: ${order.order_id}, Total: $${order.total}`);

    const guide = await api.get('/payments/create', { params: { orderId: order.order_id } });
    assert.equal(guide.status, 200);
    assert.equal(guide.data.data.method, 'POST');
    assert.equal(guide.data.data.path, '/api/payments/create');
    assert.equal((await api.post('/payments/create', {})).status, 400);
    assert.equal(sessions.size, 0);
    const create = () => api.post('/payments/create', { orderId: order.order_id, amount: 1 });
    const auth = { headers: { Authorization: 'Bearer ' + customerToken } };
    const admin = { headers: { Authorization: 'Bearer ' + adminToken } };
    const settings = (await api.get('/admin/settings',admin)).data.data.settings.site_settings;
    const toggle = (enabled, caller = admin) => api.post('/admin/settings', {
      key: 'site_settings', value: { ...settings, khqr_enabled: enabled }
    }, caller);
    const active = async () => (await api.get('/payments/methods')).data.data.paymentMethods[0].active;
    assert.equal((await toggle(false, auth)).status, 403);
    assert.equal((await toggle(false)).status, 200);
    assert.equal(await active(), false);
    assert.equal((await create()).status, 503);
    assert.equal((await api.post('/orders', {packageId:selectedPkg.id,playerId:'1234'})).status,503);
    assert.equal((await api.post('/wallet/deposit',{amount:2.50},auth)).status,503);
    assert.equal(sessions.size, 0);
    assert.equal((await toggle(true)).status, 200);
    assert.equal(await active(), true);
    resellerBalance = 0.57;
    assert.equal((await create()).status,409);
    assert.equal(sessions.size,0);
    resellerBalance = 100;
    const [first, second] = await Promise.all([create(),create()]);
    assert.equal(first.status, 200);
    assert.equal(first.data.data.paymentData.id, second.data.data.paymentData.id);
    assert.equal(sessions.size, 1);
    const p = sessions.get('P0');
    assert.equal(p.amount, order.total);
    assert.equal(p.reference_id, order.order_id);
    const verify = () => api.post('/payments/verify', { transactionId: order.order_id });
    assert.equal((await verify()).data.data.isPaid, false);
    p.status = 'scanned';
    assert.equal((await verify()).data.data.status,'scanned');
    p.status = 'expired';
    assert.equal((await verify()).data.data.status,'expired');
    assert.equal((await create()).data.data.paymentData.status,'expired');
    assert.equal((await api.get('/payments/cutluy/usage')).status,401);
    assert.equal((await api.post('/payments/aba/sandbox-confirm', {orderId:order.order_id})).status,404);
    const webhook = (payment, age = 0, secret = 'fixture') => {
      const body = JSON.stringify({ type: 'payment.completed', data: { payment } }, null, 2);
      const t = Math.floor(Date.now()/1000) - age;
      const v1 = crypto.createHmac('sha256', secret).update(t + '.' + body).digest('hex');
      return api.post('/payments/cutluy/webhook', body, { headers: {
        'Content-Type':'application/json', 'X-CutLuy-Signature': 't=' + t + ',v1=' + v1
      }});
    };
    assert.equal((await toggle(false)).status, 200);
    p.status = 'paid';
    assert.equal((await webhook(p, 301)).status,400);
    assert.equal((await webhook(p, 0, 'wrong')).status,400);
    for (const change of [{ amount: 0 }, { currency:'KHR' }, { id:'other' }]) {
      assert.equal((await webhook({...p,...change})).status,409);
    }
    assert.equal(deliveries,0);
    assert.equal((await webhook(p)).status,200);
    assert.equal((await verify()).data.data.isPaid,true);
    assert.equal((await webhook(p)).status,200);
    assert.equal(deliveries,1);
    assert.equal((await api.get('/orders/detail/' + order.order_id)).data.data.order.order_status,'completed');
    assert.equal((await toggle(true)).status, 200);
    const deposit = (await api.post('/wallet/deposit',{amount:2.50},auth)).data.data;
    assert.equal((await toggle(false)).status, 200);
    const confirm = () => api.post('/wallet/deposit/confirm',{deposit_id:deposit.deposit_id,amount:100},auth);
    assert.equal((await confirm()).data.data.isPaid, false);
    assert.equal((await api.post('/wallet/deposit/confirm',{deposit_id:'fake'},auth)).status,404);
    assert.equal((await api.post('/payments/verify',{transactionId:deposit.deposit_id})).status,404);
    sessions.get(deposit.id).status = 'paid';
    assert.equal((await confirm()).data.data.isPaid,true);
    assert.equal((await webhook(sessions.get(deposit.id))).status,200);
    assert.equal((await api.get('/wallet/balance',auth)).data.data.balance,2.50);
    const purchase = (await api.post('/orders', {
      packageId: selectedPkg.id, quantity: 1, playerId: '12345678', serverId: '2024',
      customerEmail: testEmail, paymentMethod: 'wallet'
    },auth)).data.data.order;
    const spend = () => api.post('/wallet/pay',{ order_id: purchase.order_id, amount: -100 },auth);
    resellerBalance = 0;
    assert.equal((await spend()).status,409);
    assert.equal((await api.get('/wallet/balance',auth)).data.data.balance,2.50);
    resellerBalance = 100;
    assert.equal((await spend()).status,200);
    assert.equal((await spend()).status,200);
    assert.equal(deliveries,2);
    assert.equal((await toggle(true)).status, 200);
    console.log('KHQR closure, authorization, settlement and reopening passed');
    assert.equal((await api.get('/wallet/balance',auth)).data.data.balance,Number((2.5-purchase.total).toFixed(2)));
    console.log('CutLuy verification, webhook, delivery and wallet checks passed');

    // 10. Provider & Check ID Verification API
    console.log('[10/11] Testing Real-Time Check ID & In-Game Nickname Endpoint...');
    const checkRes = await api.post('/games/check-id', {
      slug: 'free-fire-kh',
      player_id: '12345678'
    });
    assert.strictEqual(checkRes.status, 200);
    assert.strictEqual(checkRes.data.success, true);
    assert.strictEqual(checkRes.data.data.valid, true);
    assert.ok(checkRes.data.data.username, 'Should return verified in-game nickname');
    console.log(`✅ Real-time Check ID passed: Player Verified = ${checkRes.data.data.username} (${checkRes.data.data.gameTitle})`);

    // 11. Admin Dashboard Metrics
    console.log('[11/11] Testing Admin Dashboard Analytics & Health...');
    const dashRes = await api.get('/admin/dashboard', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(dashRes.status, 200);
    assert.ok(dashRes.data.data.summary.totalOrders >= 1, 'Total orders should be recorded');
    assert.ok(dashRes.data.data.systemHealth.backend.status === 'healthy');
    console.log('✅ Admin dashboard metrics verified');

    for (const [path, destination] of [
      ['/auth/me','/user/dashboard'], ['/wallet/balance','/user/dashboard'],
      ['/orders/my-orders','/user/orders'], ['/admin/dashboard','/admin'],
      ['/orders/admin/all','/admin/orders'], ['/admin/security/logs','/admin/security'],
      ['/payments/admin/all','/admin/payments'], ['/games/admin/all','/admin/games']
    ]) {
      const anonymous = await api.get(path);
      assert.equal(anonymous.status,401);
      assert.equal(anonymous.data.error,'UNAUTHORIZED');
      const visit = await api.get(path+'?next=https://example.invalid', {
        headers:{Accept:'text/html,application/xhtml+xml,*/*;q=0.8'},maxRedirects:0
      });
      assert.equal(visit.status,302);
      assert.equal(new URL(visit.headers.location).pathname,destination);
      assert.equal(new URL(visit.headers.location).search,'');
    }
    assert.equal((await api.get('/auth/me',auth)).status,200);
    assert.equal((await api.get('/admin/dashboard',auth)).status,403);
    assert.equal((await api.post('/wallet/pay',{}, {headers:{Accept:'text/html'}})).status,401);
    const views = ['profile','balance','games','orders','deposits','products?game_code=mlbb','check_order?id=123'];
    for (const view of views) {
      const path = '/games/provider/' + view;
      assert.equal((await api.get(path)).status,401);
      assert.equal((await api.get(path,auth)).status,403);
      const link = await api.get(path,{headers:{Accept:'text/html'},maxRedirects:0});
      assert.equal(link.status,302);
      assert.equal(new URL(link.headers.location).pathname,'/admin/topupfox');
    }
    assert.equal((await api.post('/packages/sync-provider',{})).status,401);
    assert.equal((await api.post('/packages/sync-provider',{},auth)).status,403);
    assert.equal((await api.post('/packages/sync-provider',{game_code:'mlbb'},admin)).status,200);
    const { ResellerClient } = await import('../src/providers/game/reseller_client.mjs');
    const originalGame = ResellerClient.prototype.game;
    const mockProducts = topupFox.getProducts;
    const configured = topupFox.configured;
    let calls = 0;
    try {
      topupFox.configured = true;
      topupFox.getProducts = getProviderCatalog;
      ResellerClient.prototype.game = async code => {
        calls++;
        assert.equal(code,'roblox_send');
        return {code,is_active:true,input_fields:['player_id'],items:[
          {code:'roblox_send_80',name:'80',is_active:true,stock_status:'instock',price:0.58}
        ]};
      };
      for (const alias of ['Roblox','RobloxSend','Roblox Send','roblox-send','roblox_send','roblox']) {
        const response = await api.get('/games/provider/products',{...admin,params:{game_code:alias}});
        assert.equal(response.status,200);
        assert.equal(response.data.gameCode,'roblox_send');
        assert.equal(response.data.products[0].product_code,'roblox_send_80');
        const preview = await api.post('/packages/sync-provider',{game_code:alias},admin);
        assert.equal(preview.data.data.game_code,'roblox_send');
      }
      assert.equal(calls,1);
      assert.equal(topupFox.mapSlugToGameCode('roblox_other'),'roblox_other');
      console.log('Roblox product aliases and sync preview passed');
    } finally {
      topupFox.getProducts = mockProducts;
      topupFox.configured = configured;
      ResellerClient.prototype.game = originalGame;
    }
    const pkgInput = {game_id:mlbbGame.id, name:'Test tier', price:0.75, sku:'TEST-CREATE',
      image_url:'/assets/pink-diamond.png', provider_product_code:'mlbb_86'};
    assert.equal((await api.post('/packages',pkgInput,auth)).status,403);
    assert.equal((await api.post('/packages',{...pkgInput,price:0},admin)).status,400);
    assert.equal((await api.post('/packages',{...pkgInput,provider_product_code:''},admin)).status,400);
    const duplicate = await api.post('/packages/batch',{game_id:mlbbGame.id,fromProvider:true,packages:[pkgInput]},admin);
    assert.equal(duplicate.status,409);
    const before = db.packages.length;
    const batch = {game_id:mlbbGame.id, packages:[pkgInput,{...pkgInput,sku:'TEST-INVALID',provider_product_code:'missing'}]};
    assert.equal((await api.post('/packages/batch',batch,admin)).status,400);
    assert.equal(db.packages.length,before);
    const saved = await api.post('/packages',pkgInput,admin);
    assert.equal(saved.status,201);
    const savedId = saved.data.data.package.id;
    const visible = async () => (await api.get('/games/mobile-legends')).data.data.packages.find(p=>p.id===savedId);
    assert.equal((await visible()).image_url,pkgInput.image_url);
    assert.equal((await api.post('/packages',pkgInput,admin)).status,409);
    assert.equal((await api.put('/packages/'+savedId,{price:1.25},admin)).status,200);
    assert.equal((await visible()).price,1.25);
    assert.equal((await api.put('/packages/'+savedId,{status:'inactive'},admin)).status,200);
    assert.equal(await visible(),undefined);
    const listPath = '/packages/game/' + mlbbGame.id + '?all=true';
    assert.ok(!(await api.get(listPath)).data.data.packages.some(p=>p.id===savedId));
    assert.ok((await api.get(listPath,admin)).data.data.packages.some(p=>p.id===savedId));
    assert.equal((await api.post('/packages/batch',{game_id:mlbbGame.id,packages:[
      {...pkgInput,sku:'TEST-DRAFT',status:'inactive',provider_product_code:null},
      {...pkgInput,sku:'TEST-VOUCHER',stock_type:'digital_code',provider_product_code:null}
    ]},admin)).status,201);
    const originalCatalog = topupFox.getProducts;
    const roblox = db.games.find(g=>g.slug==='roblox');
    topupFox.getProducts = async slug => {
      assert.equal(topupFox.mapSlugToGameCode(slug),'roblox_send');
      return {products:[{product_code:'roblox_send_80'}],fields:['player_id']};
    };
    const legacy = {...pkgInput,game_id:roblox.id,sku:'TEST-ROBLOX',name:'80 Robux',provider_product_code:'ROBLOX_80'};
    const mapped = (await api.post('/packages',legacy,admin)).data.data.package;
    assert.equal(mapped.provider_product_code,'roblox_send_80');
    assert.equal((await api.post('/packages',{...legacy,sku:'TEST-400',provider_product_code:'ROBLOX_400'},admin)).status,400);
    topupFox.getProducts = async () => { throw Error('provider offline'); };
    const editPrice = price=>api.put('/packages/'+mapped.id,{price},admin);
    assert.equal((await editPrice(0.001)).status,400);
    assert.equal((await editPrice(-1)).status,400);
    const changed = (await editPrice(0.67)).data.data.package;
    assert.equal(changed.price,0.67);
    assert.equal(changed.provider_product_code,'roblox_send_80');
    assert.equal((await api.get('/games/roblox')).data.data.packages.find(p=>p.id===mapped.id).price,0.67);
    topupFox.getProducts = originalCatalog;
    const checkout = await api.post('/orders',{packageId:mapped.id,quantity:1,playerId:'testplayer',customerEmail:testEmail,paymentMethod:'cutluy'},auth);
    assert.equal(checkout.status,201);
    assert.equal(checkout.data.data.order.total,0.67);
    console.log('Roblox Send mapping and price-only checkout checks passed');
    console.log('Package validation, import, storefront and editing checks passed');
    topupFox.checkOrder = async id => ({id,status:'success'});
    const lookup = await api.get('/games/provider/check_order?id=456',admin);
    assert.equal(lookup.data.data.id,'456');
    assert.equal((await api.get('/profile')).status,401);
    await assert.rejects(topupFox.verifyPackage('mlbb','invalid','123','456',1), {statusCode:409});
    topupFox.createOrder = async () => ({id:++deliveries,status:'queued'});
    for (const status of ['success','partial','refunded']) {
      const row = { ...order, order_id:'test-'+status, payment_transaction_id:'paid-'+status,
        delivered_items:[], delivery_status:'processing', order_status:'paid' };
      db.orders.push(row);
      const before = deliveries;
      resellerBalance = 0;
      const retry = await api.post('/orders/admin/'+row.order_id+'/retry-delivery',{},admin);
      assert.equal(retry.status,409);
      assert.equal(deliveries,before);
      assert.equal(row.order_status,'paid');
      resellerBalance = 100;
      await Promise.all([deliveryService.processDelivery(row),deliveryService.processDelivery(row)]);
      assert.equal(row.order_status,'delivering');
      topupFox.checkOrder = async id => ({id,status});
      await deliveryService.reconcile();
      assert.equal(row.delivery_status,status === 'success' ? 'completed' : 'failed');
      await deliveryService.processDelivery(row);
      assert.equal(deliveries,before+1);
    }
    console.log('All API tests passed with mocked providers');
    process.exit(0);
  } finally {
    if (server) {
      server.close();
    }
  }
}

runTests().catch(err => {
  console.error('❌ Test suite failed:', err);
  if (server) server.close();
  process.exit(1);
});
