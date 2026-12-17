import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.js';
import { ORDER_STATUSES, validateOrderInput } from '../shared/constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_PASSCODE = '14692202Liu@1';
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
  const db = createDatabase(options.dbPath);
  const expectedPasscode = options.passcode || process.env.CMS_PASSCODE || DEFAULT_PASSCODE;

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  function extractToken(req) {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) return cookies[SESSION_COOKIE_NAME];
    const headerToken = req.headers['x-cms-token'];
    if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
    return null;
  }

  function requireAdmin(req, res, next) {
    const token = extractToken(req);
    if (!db.validateSession(token)) {
      return res.status(401).json({ error: '未登入或登入已過期，請重新輸入通行密碼' });
    }
    req.cmsToken = token;
    next();
  }

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Public: submit a new reservation order
  app.post('/api/orders', (req, res) => {
    const result = validateOrderInput(req.body || {});
    if (!result.isValid) {
      return res.status(400).json({
        error: '請檢查輸入資料是否正確',
        errors: result.errors,
      });
    }
    const order = db.createOrder(result.sanitized, 'Not read');
    return res.status(201).json({ order });
  });

  // Public: look up an existing order by orderCode + phone
  app.get('/api/orders/lookup', (req, res) => {
    const { code, phone } = req.query;
    if (!code || !phone) {
      return res.status(400).json({ error: '請輸入訂單編號及手提電話號碼' });
    }
    const order = db.lookupOrder(code, phone);
    if (!order) {
      return res.status(404).json({ error: '找不到符合的訂單，請核對訂單編號及電話號碼' });
    }
    return res.json({ order });
  });

  // Admin: check session
  app.get('/api/admin/me', (req, res) => {
    const token = extractToken(req);
    res.json({ authenticated: db.validateSession(token) });
  });

  // Admin: login with passcode
  app.post('/api/admin/login', (req, res) => {
    const { passcode } = req.body || {};
    if (!safeComparePasscode(passcode, expectedPasscode)) {
      return res.status(401).json({ error: '密碼不正確，請重新輸入' });
    }
    const token = db.createSession();
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}`
    );
    return res.json({ ok: true });
  });

  // Admin: logout
  app.post('/api/admin/logout', (req, res) => {
    const token = extractToken(req);
    db.deleteSession(token);
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
    );
    return res.json({ ok: true });
  });

  // Admin: list orders with filters + dashboard stats
  app.get('/api/admin/orders', requireAdmin, (req, res) => {
    const orders = db.listOrders(req.query);
    const stats = db.getDashboardStats();
    res.json({ orders, stats });
  });

  // Admin: manually create an order
  app.post('/api/admin/orders', requireAdmin, (req, res) => {
    const result = validateOrderInput(req.body || {});
    if (!result.isValid) {
      return res.status(400).json({
        error: '請檢查訂單資料是否正確',
        errors: result.errors,
      });
    }
    const initialStatus = ORDER_STATUSES.includes(req.body?.status) ? req.body.status : 'Not read';
    const sellerNotes = String(req.body?.sellerNotes ?? '').trim().slice(0, 500);
    const order = db.createOrder(result.sanitized, initialStatus, sellerNotes);
    return res.status(201).json({ order });
  });

  // Admin: update an order (status, sellerNotes, or order details)
  app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: '無效的訂單 ID' });
    }
    if (req.body?.status !== undefined && !ORDER_STATUSES.includes(req.body.status)) {
      return res.status(400).json({ error: '無效的訂單狀態' });
    }
    const existing = db.getOrderById(id);
    const changes = req.body || {};
    const bookingFields = ['xoQty', 'deliveryZone', 'station', 'mtrLine'];
    if (existing && bookingFields.some((field) => changes[field] !== undefined && changes[field] !== existing[field])) {
      const result = validateOrderInput({ ...existing, ...changes });
      if (!result.isValid) return res.status(400).json({ error: Object.values(result.errors)[0], errors: result.errors });
    }
    const updated = db.updateOrder(id, changes);
    if (!updated) {
      return res.status(404).json({ error: '找不到該筆訂單' });
    }
    const stats = db.getDashboardStats();
    return res.json({ order: updated, stats });
  });

  // Admin: bulk update order statuses
  app.post('/api/admin/orders/bulk-status', requireAdmin, (req, res) => {
    const { ids, status } = req.body || {};
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: '無效的訂單狀態' });
    }
    const updatedCount = db.bulkUpdateStatus(ids, status);
    const stats = db.getDashboardStats();
    return res.json({ updatedCount, stats });
  });

  // Admin: delete an order
  app.delete('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: '無效的訂單 ID' });
    }
    const deleted = db.deleteOrder(id);
    if (!deleted) {
      return res.status(404).json({ error: '找不到該筆訂單' });
    }
    const stats = db.getDashboardStats();
    return res.json({ ok: true, stats });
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
