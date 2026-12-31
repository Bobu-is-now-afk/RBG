import crypto from 'node:crypto';
import { ORDER_STATUSES, calculateOrderPricing } from '../shared/constants.js';
import { mapOrderRow, generateOrderCode, dashboardStats, getOrderChanges } from './db.js';

const hash = token => crypto.createHash('sha256').update(token).digest('hex');
const sortOrders = new Map([
  ['created_asc', 'created_at.asc,id.asc'],
  ['pickup_asc', 'pickup_date.asc,time_slot.asc,id.asc'],
  ['pickup_desc', 'pickup_date.desc,time_slot.desc,id.desc'],
  ['amount_desc', 'total_amount.desc,id.desc'],
  ['qty_desc', 'total_qty.desc,id.desc'],
]);

function editableFields(order) {
  const price = calculateOrderPricing(order);
  return {
    large_qty: price.largeQty, small_qty: price.smallQty, xo_qty: price.xoQty,
    total_qty: price.totalQty, large_subtotal: price.largeSubtotal,
    small_subtotal: price.smallSubtotal, total_amount: price.totalAmount,
    delivery_fee: price.deliveryFee, delivery_zone: order.deliveryZone,
    pickup_date: order.pickupDate, time_slot: order.timeSlot,
    mtr_line: order.mtrLine, station: order.station,
    notes: order.notes || '', seller_notes: order.sellerNotes || '', status: order.status,
  };
}

function matches(row, filters) {
  const statuses = String(filters.status || '').split(',').map(s => s.trim()).filter(s => ORDER_STATUSES.includes(s));
  if (statuses.length && !statuses.includes(row.status)) return false;
  if (filters.dateFrom && row.pickup_date < filters.dateFrom) return false;
  if (filters.dateTo && row.pickup_date > filters.dateTo) return false;
  if (filters.deliveryZone && filters.deliveryZone !== 'all' && filters.deliveryZone !== row.delivery_zone) return false;
  if (row.total_qty < Number.parseInt(filters.minQty, 10)) return false;
  const large = row.large_qty > 0;
  const small = row.small_qty > 0;
  switch (filters.sizeType) {
    case 'large_only': if (!large || small) return false; break;
    case 'small_only': if (!small || large) return false; break;
    case 'both': if (!large || !small) return false; break;
    case 'has_large': if (!large) return false; break;
    case 'has_small': if (!small) return false; break;
  }
  const station = String(filters.station || '').trim().toLowerCase();
  if (!row.station.toLowerCase().includes(station)) return false;
  const query = String(filters.search || '').trim().toLowerCase();
  return !query || [row.order_code, row.customer_name, row.phone, row.station, row.mtr_line,
    row.notes, row.seller_notes].some(value => value.toLowerCase().includes(query));
}

export function createSupabaseDatabase({ url, secretKey, fetchImpl = fetch }) {
  if (!url || !secretKey || new URL(url).protocol !== 'https:') throw new Error('Invalid Supabase configuration');
  const base = new URL(url).origin + '/rest/v1/';
  async function request(path, { method = 'GET', body } = {}) {
    const headers = { apikey: secretKey, 'Content-Type': 'application/json', Prefer: 'return=representation' };
    if (secretKey.startsWith('eyJ')) headers.Authorization = 'Bearer ' + secretKey;
    let response;
    try {
      response = await fetchImpl(base + path, {
        method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new Error('Supabase unavailable');
    }
    if (!response.ok) throw Object.assign(new Error('Supabase request failed'), { status: response.status });
    return response.status === 204 ? null : response.json();
  }

  async function createOrder(data, status = 'Not read', sellerNotes = '', test = false) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const [row] = await request('rbg_orders', {
          method: 'POST',
          body: {
            ...editableFields({ ...data, status, sellerNotes }),
            order_code: (test ? 'TEST-' : '') + generateOrderCode(data.pickupDate),
            ...(test ? { is_test: true, archived_at: new Date().toISOString() } : {}),
            customer_name: data.customerName, phone: data.phone, contact_method: data.contactMethod || 'WhatsApp',
          },
        });
        return mapOrderRow(row);
      } catch (error) {
        if (error.status !== 409 || attempt === 3) throw error;
      }
    }
  }

  async function readRow(id) {
    const [row] = await request('rbg_orders?is_test=is.false&archived_at=is.null&id=eq.' + Number(id));
    return row;
  }

  async function getOrderById(id) {
    const row = await readRow(id);
    return row ? { ...mapOrderRow(row), revision: row.revision } : null;
  }

  async function updateOrder(id, updates, snapshot) {
    const existing = snapshot === undefined ? await getOrderById(id) : snapshot;
    if (!existing) return null;
    const changes = getOrderChanges(existing, updates);
    const [updated] = await request('rbg_orders?is_test=is.false&archived_at=is.null&id=eq.' + Number(id) + '&revision=eq.' + existing.revision, {
      method: 'PATCH', body: editableFields({ ...existing, ...changes }),
    });
    if (!updated) throw Object.assign(new Error('Order changed concurrently'), { status: 409 });
    return mapOrderRow(updated);
  }

  async function readOrders(order, select = '*') {
    const rows = [];
    for (let page = 0; page < 50; page++) {
      const batch = await request(`rbg_orders?is_test=is.false&archived_at=is.null&select=${select}&order=${order}&limit=500&offset=${rows.length}`);
      rows.push(...batch);
      if (batch.length < 500) return rows;
    }
    throw new Error('Dashboard order limit exceeded');
  }

  return {
    request, createOrder, updateOrder,
    async listTests() {
      return request('rbg_orders?select=code:order_code,archivedAt:archived_at,amount:total_amount&is_test=is.true&order=archived_at.desc,id.desc&limit=100');
    },
    async lookupOrder(code, phone) {
      const [row] = await request('rpc/rbg_lookup', {
        method: 'POST',
        body: { p_code: String(code).trim().toUpperCase(), p_phone: String(phone).replace(/[\s-]/g, '') },
      });
      return mapOrderRow(row);
    },
    getOrderById,
    async listOrders(filters = {}) {
      const rows = await readOrders(sortOrders.get(filters.sortBy) || 'created_at.desc,id.desc');
      return rows.filter(row => matches(row, filters)).map(mapOrderRow);
    },
    async getDashboardStats() {
      const rows = await readOrders('pickup_date.asc,time_slot.asc,id.asc',
        'status,large_qty,small_qty,xo_qty,total_qty,total_amount,pickup_date,station');
      return dashboardStats(rows);
    },
    async deleteOrder(id) {
      const rows = await request('rbg_orders?is_test=is.false&archived_at=is.null&id=eq.' + Number(id), { method: 'DELETE' });
      return rows.length > 0;
    },
    async bulkUpdateStatus(ids, status) {
      if (!Array.isArray(ids) || !ORDER_STATUSES.includes(status)) return 0;
      const cleanIds = ids.map(id => Number.parseInt(id, 10)).filter(Number.isInteger);
      if (!cleanIds.length) return 0;
      return request('rpc/rbg_bulk_status', { method: 'POST', body: { p_ids: cleanIds, p_status: status } });
    },
    async createSession() {
      const token = crypto.randomBytes(32).toString('hex');
      await request('rbg_sessions', { method: 'POST', body: {
        token_hash: hash(token), expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
      } });
      return token;
    },
    async validateSession(token) {
      if (!token) return false;
      const [row] = await request('rbg_sessions?select=expires_at&token_hash=eq.' + hash(token));
      return !!row && Date.parse(row.expires_at) > Date.now();
    },
    async deleteSession(token) {
      if (token) await request('rbg_sessions?token_hash=eq.' + hash(token), { method: 'DELETE' });
    },
  };
}
