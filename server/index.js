import { createSupabaseDatabase } from './supabase.js';
import { dispatchDiscord } from './discord.js';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.js';
import { ORDER_STATUSES, validateOrderInput } from '../shared/constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SESSION_COOKIE_NAME = 'cms_session';

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) cookies[key] = val;
  }
  return cookies;
}

function safeComparePasscode(input, expected) {
  const a = Buffer.from(String(input ?? ''), 'utf8');
  const b = Buffer.from(String(expected ?? ''), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createApp(options = {}) {
  const config = options.env ?? process.env;
  const remote = config.VERCEL_ENV === 'production' || config.SUPABASE_URL ||
    config.SUPABASE_SECRET_KEY || config.DISCORD_WEBHOOK_URL;
  if (!options.db && !options.dbPath && remote && (!config.SUPABASE_URL || !config.SUPABASE_SECRET_KEY)) {
    throw new Error('Supabase configuration is incomplete');
  }
  const db = options.db ?? (options.dbPath || !remote
    ? createDatabase(options.dbPath)
    : createSupabaseDatabase({ url: config.SUPABASE_URL, secretKey: config.SUPABASE_SECRET_KEY }));
  const notify = options.notify ?? dispatchDiscord;

  async function saveOrder(...args) {
    const order = await db.createOrder(...args);
    if (db.request && config.DISCORD_WEBHOOK_URL) {
      try {
        await notify(db.request, order.id, config.DISCORD_WEBHOOK_URL);
      } catch {
        // The committed outbox entry remains eligible for the scheduled worker.
        console.warn('[WARN] Discord dispatch deferred');
      }
    }
    return order;
  }
  const expectedPasscode = options.passcode || config.CMS_PASSCODE;

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  function extractToken(req) {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) return cookies[SESSION_COOKIE_NAME];
    const headerToken = req.headers['x-cms-token'];
    if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
    return null;
  }

  async function requireAdmin(req, res, next) {
    const token = extractToken(req);
    if (!(await db.validateSession(token))) {
      return res.status(401).json({ error: '未登入或登入已過期，請重新輸入通行密碼' });
    }
    req.cmsToken = token;
    next();
  }

  app.post('/api/internal/discord', async (req, res) => {
    const secret = config.DISCORD_CRON_SECRET;
    if (!secret || !safeComparePasscode(req.get('Authorization'), 'Bearer ' + secret)) {
      return res.sendStatus(401);
    }
    if (!db.request || !config.DISCORD_WEBHOOK_URL) return res.sendStatus(503);
    const result = await notify(db.request, null, config.DISCORD_WEBHOOK_URL);
    return res.json(result);
  });

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  // Health check
  app.get('/api/health', async (_req, res) => {
    if (db.request) await db.request('rbg_orders?select=id&limit=0');
    res.json({ ok: true, storage: db.request ? 'supabase' : 'sqlite' });
  });

  // Public: submit a new reservation order
  app.post('/api/orders', async (req, res) => {
    const result = validateOrderInput(req.body || {});
    if (!result.isValid) {
      return res.status(400).json({
        error: '請檢查輸入資料是否正確',
        errors: result.errors,
      });
    }
    const order = await saveOrder(result.sanitized, 'Not read');
    return res.status(201).json({ order });
  });

  // Public: look up an existing order by orderCode + phone
  async function lookup(req, res) {
    const { code, phone } = req.method === 'POST' ? req.body ?? {} : req.query;
    if (!code || !phone) {
      return res.status(400).json({ error: '請輸入訂單編號及手提電話號碼' });
    }
    const order = await db.lookupOrder(code, phone);
    if (!order) {
      return res.status(404).json({ error: '找不到符合的訂單，請核對訂單編號及電話號碼' });
    }
    const { sellerNotes, ...publicOrder } = order;
    return res.json({ order: publicOrder });
  }
  app.post('/api/orders/lookup', lookup);
  app.get('/api/orders/lookup', lookup);

  // Admin: check session
  app.get('/api/admin/me', async (req, res) => {
    const token = extractToken(req);
    res.json({ authenticated: await db.validateSession(token) });
  });

  // Admin: login with passcode
  app.post('/api/admin/login', async (req, res) => {
    const { passcode } = req.body || {};
    if (!expectedPasscode) return res.status(503).json({ error: '後台未設定通行密碼，請聯絡管理員。' });
    if (typeof passcode !== 'string' || !safeComparePasscode(passcode, expectedPasscode)) {
      return res.status(401).json({ error: '密碼不正確，請重新輸入' });
    }
    const token = await db.createSession();
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax;${config.VERCEL ? ' Secure;' : ''} Max-Age=${7 * 24 * 60 * 60}`
    );
    return res.json({ ok: true });
  });

  // Admin: logout
  app.post('/api/admin/logout', async (req, res) => {
    const token = extractToken(req);
    await db.deleteSession(token);
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax;${config.VERCEL ? ' Secure;' : ''} Max-Age=0`
    );
    return res.json({ ok: true });
  });

  // Admin: list orders with filters + dashboard stats
  app.get('/api/admin/orders', requireAdmin, async (req, res) => {
    const orders = await db.listOrders(req.query);
    const stats = await db.getDashboardStats();
    res.json({ orders, stats });
  });

  // The URL only chooses the UI. Both the CMS session and its short-lived
  // HttpOnly proof are required for writes. Never fall back to a live order.
  const testProof = (token, until) => crypto.createHmac('sha256', token)
    .update('test-checkout:' + until).digest('hex');
  app.post('/api/admin/test-mode', requireAdmin, (req, res) => {
    const until = Date.now() + 900000;
    res.cookie('cms_trial', until + '.' + testProof(req.cmsToken, until), {
      httpOnly: true, secure: Boolean(config.VERCEL), sameSite: 'strict',
      path: '/api/admin/test-orders', maxAge: 900000,
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/test-orders', requireAdmin, async (_req, res) => {
    res.json({ tests: await db.listTests() });
  });

  app.post('/api/admin/test-orders', requireAdmin, async (req, res) => {
    const [until, proof] = (parseCookies(req.headers.cookie).cms_trial || '').split('.');
    if (!(Number(until) > Date.now()) || !safeComparePasscode(proof, testProof(req.cmsToken, until))) {
      return res.status(403).json({ error: '測試模式已過期，請從賣家後台重新開啟。沒有建立訂單。' });
    }
    const result = validateOrderInput(req.body || {});
    if (!result.isValid) return res.status(400).json({ error: '請檢查測試資料', errors: result.errors });
    const order = await db.createOrder({
      ...result.sanitized, customerName: 'CMS Test', phone: '', notes: '',
    }, 'Not read', '', true);
    res.status(201).json({ order });
  });

  // Admin: manually create an order
  app.post('/api/admin/orders', requireAdmin, async (req, res) => {
    const result = validateOrderInput(req.body || {});
    if (!result.isValid) {
      return res.status(400).json({
        error: '請檢查訂單資料是否正確',
        errors: result.errors,
      });
    }
    const initialStatus = ORDER_STATUSES.includes(req.body?.status) ? req.body.status : 'Not read';
    const sellerNotes = String(req.body?.sellerNotes ?? '').trim().slice(0, 500);
    const order = await saveOrder(result.sanitized, initialStatus, sellerNotes);
    return res.status(201).json({ order });
  });

  // Admin: update an order (status, sellerNotes, or order details)
  app.patch('/api/admin/orders/:id', requireAdmin, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: '無效的訂單 ID' });
    }
    if (req.body?.status !== undefined && !ORDER_STATUSES.includes(req.body.status)) {
      return res.status(400).json({ error: '無效的訂單狀態' });
    }
    const existing = await db.getOrderById(id);
    const changes = { ...req.body };
    const bookingFields = ['largeQty', 'smallQty', 'xoQty', 'deliveryZone', 'station', 'mtrLine', 'timeSlot', 'pickupDate'];
    if (existing && bookingFields.some((field) => changes[field] !== undefined && changes[field] !== existing[field])) {
      const result = validateOrderInput({ ...existing, ...changes }, existing.timeSlot);
      if (!result.isValid) return res.status(400).json({ error: Object.values(result.errors)[0], errors: result.errors });
      for (const field of bookingFields) changes[field] = result.sanitized[field];
    }
    const updated = await db.updateOrder(id, changes, existing);
    if (!updated) {
      return res.status(404).json({ error: '找不到該筆訂單' });
    }
    const stats = await db.getDashboardStats();
    return res.json({ order: updated, stats });
  });

  // Admin: bulk update order statuses
  app.post('/api/admin/orders/bulk-status', requireAdmin, async (req, res) => {
    const { ids, status } = req.body || {};
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: '無效的訂單狀態' });
    }
    const updatedCount = await db.bulkUpdateStatus(ids, status);
    const stats = await db.getDashboardStats();
    return res.json({ updatedCount, stats });
  });

  // Admin: delete an order
  app.delete('/api/admin/orders/:id', requireAdmin, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: '無效的訂單 ID' });
    }
    const deleted = await db.deleteOrder(id);
    if (!deleted) {
      return res.status(404).json({ error: '找不到該筆訂單' });
    }
    const stats = await db.getDashboardStats();
    return res.json({ ok: true, stats });
  });


  app.use((error, _req, res, _next) => {
    if (error.status === 409) return res.status(409).json({ error: '訂單已更新，請重新載入。' });
    if (error.status === 400) return res.status(400).json({ error: '請檢查輸入資料。' });
    return res.status(503).json({ error: '服務暫時無法使用，請稍後再試。' });
  });

  // Serve built Vite frontend if dist exists
  const distDir = path.resolve(__dirname, '..', 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile('index.html', { root: distDir });
    });
  }

  return { app, db };
}

// Start server when executed directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const PORT = Number.parseInt(process.env.PORT || '3456', 10);
  const { app } = createApp();
  app.listen(PORT, () => {
    console.log(`蘿蔔糕預約系統伺服器運行中: http://localhost:${PORT}`);
  });
}
