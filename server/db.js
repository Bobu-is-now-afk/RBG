import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { ORDER_STATUSES, calculateOrderPricing, computeDeposit } from '../shared/constants.js';

export function createDatabase(dbPath) {
  const defaultPath = process.env.VERCEL
    ? path.join(os.tmpdir(), 'turnip-cake-orders.db')
    : path.resolve(process.cwd(), 'data', 'orders.db');
  const resolvedPath = dbPath || defaultPath;
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT UNIQUE NOT NULL,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      contact_method TEXT NOT NULL DEFAULT 'WhatsApp',
      large_qty INTEGER NOT NULL DEFAULT 0,
      small_qty INTEGER NOT NULL DEFAULT 0,
      total_qty INTEGER NOT NULL,
      large_subtotal INTEGER NOT NULL,
      small_subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      total_amount INTEGER NOT NULL,
      pickup_date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      delivery_zone TEXT NOT NULL,
      mtr_line TEXT NOT NULL,
      station TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      seller_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Not read',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_pickup_date ON orders(pickup_date);
    CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);

  if (!db.prepare('PRAGMA table_info(orders)').all().some((column) => column.name === 'xo_qty')) {
    db.exec('ALTER TABLE orders ADD COLUMN xo_qty INTEGER NOT NULL DEFAULT 0');
  }

  const columns = db.prepare('PRAGMA table_info(orders)').all().map(row => row.name);
  if (!columns.includes('is_test')) db.exec('ALTER TABLE orders ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0');
  if (!columns.includes('archived_at')) db.exec('ALTER TABLE orders ADD COLUMN archived_at TEXT');

  function createOrder(data, initialStatus = 'Not read', sellerNotes = '', test = false) {
    const now = new Date().toISOString();
    const status = ORDER_STATUSES.includes(initialStatus) ? initialStatus : 'Not read';
    const newCode = () => (test ? 'TEST-' : '') + generateOrderCode(data.pickupDate);
    let orderCode = newCode();

    // Ensure unique code
    const checkStmt = db.prepare('SELECT 1 FROM orders WHERE order_code = ?');
    while (checkStmt.get(orderCode)) {
      orderCode = newCode();
    }

    const pricing = calculateOrderPricing({
      largeQty: data.largeQty,
      smallQty: data.smallQty,
      xoQty: data.xoQty,
      deliveryZone: data.deliveryZone,
    });

    const stmt = db.prepare(`
      INSERT INTO orders (
        order_code, customer_name, phone, contact_method,
        large_qty, small_qty, xo_qty, total_qty,
        large_subtotal, small_subtotal, delivery_fee, total_amount,
        pickup_date, time_slot, delivery_zone, mtr_line, station,
        notes, seller_notes, status, created_at, updated_at, is_test, archived_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      orderCode,
      data.customerName,
      data.phone,
      data.contactMethod || 'WhatsApp',
      pricing.largeQty,
      pricing.smallQty,
      pricing.xoQty,
      pricing.totalQty,
      pricing.largeSubtotal,
      pricing.smallSubtotal,
      pricing.deliveryFee,
      pricing.totalAmount,
      data.pickupDate,
      data.timeSlot,
      data.deliveryZone,
      data.mtrLine,
      data.station,
      data.notes || '',
      sellerNotes || '',
      status,
      now,
      now,
      Number(test),
      test ? now : null
    );

    return mapOrderRow(db.prepare('SELECT * FROM orders WHERE id = ?').get(result.lastInsertRowid));
  }

  function getOrderById(id) {
    const row = db.prepare('SELECT * FROM orders WHERE is_test = 0 AND archived_at IS NULL AND id = ?').get(id);
    return mapOrderRow(row);
  }

  function lookupOrder(orderCode, phone) {
    const normalizedCode = String(orderCode || '').trim().toUpperCase();
    const normalizedPhone = String(phone || '').replace(/\s|-/g, '').trim();
    const row = db
      .prepare('SELECT * FROM orders WHERE is_test = 0 AND archived_at IS NULL AND UPPER(order_code) = ? AND phone = ?')
      .get(normalizedCode, normalizedPhone);
    return mapOrderRow(row);
  }

  function listOrders(filters = {}) {
    const where = ['is_test = 0 AND archived_at IS NULL'];
    const params = [];

    if (filters.status && filters.status !== 'all') {
      const statuses = String(filters.status)
        .split(',')
        .map((s) => s.trim())
        .filter((s) => ORDER_STATUSES.includes(s));
      if (statuses.length > 0) {
        where.push(`status IN (${statuses.map(() => '?').join(',')})`);
        params.push(...statuses);
      }
    }

    if (filters.dateFrom) {
      where.push('pickup_date >= ?');
      params.push(filters.dateFrom);
    }

    if (filters.dateTo) {
      where.push('pickup_date <= ?');
      params.push(filters.dateTo);
    }

    if (filters.deliveryZone && filters.deliveryZone !== 'all') {
      where.push('delivery_zone = ?');
      params.push(filters.deliveryZone);
    }

    if (filters.station) {
      where.push('station LIKE ?');
      params.push(`%${filters.station.trim()}%`);
    }

    if (filters.sizeType === 'large_only') {
      where.push('large_qty > 0 AND small_qty = 0');
    } else if (filters.sizeType === 'small_only') {
      where.push('small_qty > 0 AND large_qty = 0');
    } else if (filters.sizeType === 'both') {
      where.push('large_qty > 0 AND small_qty > 0');
    } else if (filters.sizeType === 'has_large') {
      where.push('large_qty > 0');
    } else if (filters.sizeType === 'has_small') {
      where.push('small_qty > 0');
    }

    if (filters.minQty) {
      const minQty = Number.parseInt(filters.minQty, 10);
      if (Number.isInteger(minQty) && minQty > 0) {
        where.push('total_qty >= ?');
        params.push(minQty);
      }
    }

    if (filters.search && filters.search.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        '(order_code LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR station LIKE ? OR mtr_line LIKE ? OR notes LIKE ? OR seller_notes LIKE ?)'
      );
      params.push(q, q, q, q, q, q, q);
    }

    const sortMap = {
      created_desc: 'created_at DESC, id DESC',
      created_asc: 'created_at ASC, id ASC',
      pickup_asc: 'pickup_date ASC, time_slot ASC, id ASC',
      pickup_desc: 'pickup_date DESC, time_slot DESC, id DESC',
      amount_desc: 'total_amount DESC, id DESC',
      qty_desc: 'total_qty DESC, id DESC',
    };
    const orderBy = sortMap[filters.sortBy] || sortMap.created_desc;

    const sql = `SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${orderBy}`;
    const rows = db.prepare(sql).all(...params);
    return rows.map(mapOrderRow);
  }

  function updateOrder(id, updates) {
    const existing = getOrderById(id);
    if (!existing) return null;

    const pricing = getOrderChanges(existing, updates);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE orders SET
        status = ?,
        seller_notes = ?,
        notes = ?,
        pickup_date = ?,
        time_slot = ?,
        delivery_zone = ?,
        mtr_line = ?,
        station = ?,
        large_qty = ?,
        small_qty = ?,
        xo_qty = ?,
        total_qty = ?,
        large_subtotal = ?,
        small_subtotal = ?,
        delivery_fee = ?,
        total_amount = ?,
        updated_at = ?
      WHERE is_test = 0 AND archived_at IS NULL AND id = ?
    `).run(
      pricing.status,
      pricing.sellerNotes,
      pricing.notes,
      pricing.pickupDate,
      pricing.timeSlot,
      pricing.deliveryZone,
      pricing.mtrLine,
      pricing.station,
      pricing.largeQty,
      pricing.smallQty,
      pricing.xoQty,
      pricing.totalQty,
      pricing.largeSubtotal,
      pricing.smallSubtotal,
      pricing.deliveryFee,
      pricing.totalAmount,
      now,
      id
    );

    return getOrderById(id);
  }

  function bulkUpdateStatus(ids, status) {
    if (!Array.isArray(ids) || ids.length === 0 || !ORDER_STATUSES.includes(status)) {
      return 0;
    }
    const cleanIds = ids.map((id) => Number.parseInt(id, 10)).filter((id) => Number.isInteger(id));
    if (cleanIds.length === 0) return 0;

    const now = new Date().toISOString();
    const placeholders = cleanIds.map(() => '?').join(',');
    const res = db
      .prepare(`UPDATE orders SET status = ?, updated_at = ? WHERE is_test = 0 AND archived_at IS NULL AND id IN (${placeholders})`)
      .run(status, now, ...cleanIds);
    return res.changes;
  }

  function deleteOrder(id) {
    const res = db.prepare('DELETE FROM orders WHERE is_test = 0 AND archived_at IS NULL AND id = ?').run(id);
    return res.changes > 0;
  }

  function getDashboardStats() {
    const allRows = db.prepare('SELECT * FROM orders WHERE is_test = 0 AND archived_at IS NULL ORDER BY pickup_date ASC, time_slot ASC').all();
    return dashboardStats(allRows);
  }

  function createSession() {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    db.prepare('INSERT INTO sessions (token, created_at, expires_at) VALUES (?, ?, ?)').run(
      token,
      now.toISOString(),
      expires.toISOString()
    );
    return token;
  }

  function validateSession(token) {
    if (!token) return false;
    const row = db.prepare('SELECT token, expires_at FROM sessions WHERE token = ?').get(token);
    if (!row) return false;
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return false;
    }
    return true;
  }

  function deleteSession(token) {
    if (!token) return;
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  return {
    db,
    createOrder,
    listTests() {
      return db.prepare('SELECT order_code AS code, archived_at AS archivedAt, total_amount AS amount FROM orders WHERE is_test = 1 ORDER BY archived_at DESC, id DESC LIMIT 100').all();
    },
    getOrderById,
    lookupOrder,
    listOrders,
    updateOrder,
    bulkUpdateStatus,
    deleteOrder,
    getDashboardStats,
    createSession,
    validateSession,
    deleteSession,
  };
}

export function mapOrderRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderCode: row.order_code,
    customerName: row.customer_name,
    phone: row.phone,
    contactMethod: row.contact_method,
    largeQty: row.large_qty,
    smallQty: row.small_qty,
    xoQty: row.xo_qty,
    xoSubtotal: calculateOrderPricing({ xoQty: row.xo_qty }).xoSubtotal,
    totalQty: row.total_qty,
    largeSubtotal: row.large_subtotal,
    smallSubtotal: row.small_subtotal,
    deliveryFee: row.delivery_fee,
    totalAmount: row.total_amount,
    pickupDate: row.pickup_date,
    timeSlot: row.time_slot,
    deliveryZone: row.delivery_zone,
    mtrLine: row.mtr_line,
    station: row.station,
    notes: row.notes,
    sellerNotes: row.seller_notes,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...computeDeposit(row.total_qty, row.total_amount),
  };
}

export function generateOrderCode(pickupDate) {
  const mmdd = (pickupDate || '').replace(/-/g, '').slice(4, 8) || '0000';
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `LB-${mmdd}-${suffix}`;
}

export function dashboardStats(allRows) {
  const statusCounts = {};
  for (const s of ORDER_STATUSES) statusCounts[s] = 0;

  const finished = { count: 0, largeQty: 0, smallQty: 0, totalQty: 0, totalEarned: 0 };
  const pending = { count: 0, largeQty: 0, smallQty: 0, totalQty: 0, totalPending: 0 };
  const notRead = { count: 0, largeQty: 0, smallQty: 0, totalQty: 0, totalPotential: 0 };
  const confirmedAndFinished = { count: 0, largeQty: 0, smallQty: 0, totalQty: 0, totalAmount: 0 };
  const dailyPrepMap = new Map();

  for (const row of allRows) {
    statusCounts[row.status] = (statusCounts[row.status] || 0) + 1;

    if (row.status === 'Finished') {
      finished.count += 1;
      finished.largeQty += row.large_qty;
      finished.smallQty += row.small_qty;
      finished.totalQty += row.total_qty;
      finished.totalEarned += row.total_amount;
    } else if (row.status === 'making in progress' || row.status === 'to be delivered') {
      pending.count += 1;
      pending.largeQty += row.large_qty;
      pending.smallQty += row.small_qty;
      pending.totalQty += row.total_qty;
      pending.totalPending += row.total_amount;
    } else if (row.status === 'Not read') {
      notRead.count += 1;
      notRead.largeQty += row.large_qty;
      notRead.smallQty += row.small_qty;
      notRead.totalQty += row.total_qty;
      notRead.totalPotential += row.total_amount;
    }

    if (
      row.status === 'making in progress' ||
      row.status === 'to be delivered' ||
      row.status === 'Finished'
    ) {
      confirmedAndFinished.count += 1;
      confirmedAndFinished.largeQty += row.large_qty;
      confirmedAndFinished.smallQty += row.small_qty;
      confirmedAndFinished.totalQty += row.total_qty;
      confirmedAndFinished.totalAmount += row.total_amount;
    }

    if (row.status !== 'rejected' && row.status !== 'Finished') {
      if (!dailyPrepMap.has(row.pickup_date)) {
        dailyPrepMap.set(row.pickup_date, {
          pickupDate: row.pickup_date,
          orderCount: 0,
          largeQty: 0,
          smallQty: 0,
          totalQty: 0,
          notReadCount: 0,
          makingCount: 0,
          deliverCount: 0,
          stations: {},
        });
      }
      const day = dailyPrepMap.get(row.pickup_date);
      day.orderCount += 1;
      day.largeQty += row.large_qty;
      day.smallQty += row.small_qty;
      day.totalQty += row.total_qty;
      if (row.status === 'Not read') day.notReadCount += 1;
      if (row.status === 'making in progress') day.makingCount += 1;
      if (row.status === 'to be delivered') day.deliverCount += 1;
      day.stations[row.station] = (day.stations[row.station] || 0) + 1;
    }
  }

  return {
    totalOrders: allRows.length,
    statusCounts,
    finished,
    pending,
    notRead,
    confirmedAndFinished,
    dailyPrep: Array.from(dailyPrepMap.values()),
  };
}

export function getOrderChanges(existing, updates) {
  const nextStatus =
    updates.status !== undefined && ORDER_STATUSES.includes(updates.status)
      ? updates.status
      : existing.status;
  const nextSellerNotes =
    updates.sellerNotes !== undefined
      ? String(updates.sellerNotes).slice(0, 500)
      : existing.sellerNotes;
  const nextNotes =
    updates.notes !== undefined ? String(updates.notes).slice(0, 500) : existing.notes;
  const nextPickupDate = updates.pickupDate || existing.pickupDate;
  const nextTimeSlot = updates.timeSlot || existing.timeSlot;
  const nextDeliveryZone = updates.deliveryZone || existing.deliveryZone;
  const nextMtrLine = updates.mtrLine !== undefined ? updates.mtrLine : existing.mtrLine;
  const nextStation = updates.station !== undefined ? updates.station : existing.station;
  const nextLargeQty =
    updates.largeQty !== undefined ? Number.parseInt(updates.largeQty, 10) : existing.largeQty;
  const nextSmallQty =
    updates.smallQty !== undefined ? Number.parseInt(updates.smallQty, 10) : existing.smallQty;

  const pricing = calculateOrderPricing({
    largeQty: nextLargeQty,
    smallQty: nextSmallQty,
    xoQty: updates.xoQty ?? existing.xoQty,
    deliveryZone: nextDeliveryZone,
  });

  return {
    status: nextStatus,
    sellerNotes: nextSellerNotes,
    notes: nextNotes,
    pickupDate: nextPickupDate,
    timeSlot: nextTimeSlot,
    deliveryZone: nextDeliveryZone,
    mtrLine: nextMtrLine,
    station: nextStation,
    ...pricing,
  };
}
