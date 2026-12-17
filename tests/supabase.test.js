import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseDatabase } from '../server/supabase.js';

test('Supabase adapter persists across instances, checks revisions and hashes sessions', async () => {
  let row;
  let session;
  const config = {
    url: 'https://test.invalid',
    secretKey: crypto.randomUUID(),
    async fetchImpl(url, options) {
      const { pathname, searchParams } = new URL(url);
      const body = options.body && JSON.parse(options.body);
      if (pathname.endsWith('/rbg_sessions')) {
        if (options.method === 'POST') session = body;
        if (options.method === 'DELETE') session = null;
        return Response.json(session ? [session] : []);
      }
      if (pathname.endsWith('/rpc/rbg_lookup')) {
        return Response.json(body.p_code === row.order_code && body.p_phone === row.phone ? [row] : []);
      }
      if (options.method === 'POST') row = { ...body, id: 1, revision: 1 };
      if (options.method === 'PATCH') {
        if (searchParams.get('revision') !== 'eq.' + row.revision) return Response.json([]);
        row = { ...row, ...body, revision: row.revision + 1 };
      }
      return Response.json([row]);
    },
  };
  const writer = createSupabaseDatabase(config);
  const reader = createSupabaseDatabase(config);
  const order = await writer.createOrder({
    customerName: 'Test', phone: 'synthetic', xoQty: 8, pickupDate: '2027-01-23',
    deliveryZone: 'outside_island', station: '旺角', mtrLine: '荃灣綫',
  });
  assert.equal(order.totalAmount, 690);
  assert.equal((await reader.lookupOrder(order.orderCode, 'synthetic')).id, 1);
  assert.equal(await reader.lookupOrder(order.orderCode, 'wrong'), null);
  const snapshot = await reader.getOrderById(1);
  assert.equal((await writer.updateOrder(1, { largeQty: 1 })).totalAmount, 810);
  await assert.rejects(reader.updateOrder(1, { xoQty: 9 }, snapshot), { status: 409 });
  assert.equal((await reader.listOrders({ minQty: '10' })).length, 0);
  assert.equal((await reader.getDashboardStats()).notRead.totalPotential, 810);
  const token = await writer.createSession();
  assert.ok(session.token_hash !== token);
  assert.ok(await reader.validateSession(token));
  await writer.deleteSession(token);
  assert.equal(await reader.validateSession(token), false);
});
