import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.js';
import { createDatabase } from '../server/db.js';
import { createSupabaseDatabase } from '../server/supabase.js';
import { PICKUP_DATES } from '../shared/constants.js';

const input = {
  customerName: 'Test', phone: '9'.repeat(8), smallQty: 1, station: '中環', mtrLine: '港島綫',
  pickupDate: PICKUP_DATES[0].value, timeSlot: '10:01', deliveryZone: 'hk_island',
};
const cookie = res => res.headers.get('set-cookie').split(';')[0];

test('test checkout needs an active session and its short-lived proof, separates archive from live sales', async t => {
  const db = createDatabase(':memory:');
  db.request = async () => {};
  const notify = t.mock.fn();
  const passcode = crypto.randomUUID();
  const { app } = createApp({ db, env: { DISCORD_WEBHOOK_URL: 'mock' }, passcode, notify });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.close(); db.db.close(); });
  const send = (path, session = '', data = input) => fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
    method: data ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', cookie: session },
    body: data ? JSON.stringify(data) : undefined,
  });
  const endpoint = 'admin/test-orders';
  assert.equal((await send(endpoint)).status, 401);
  assert.equal((await send('admin/test-mode')).status, 401);
  assert.equal((await send('admin/login', '', { passcode: [passcode] })).status, 401);
  const admin = cookie(await send('admin/login', '', { passcode }));
  assert.equal((await send(endpoint, admin)).status, 403);
  const proof = cookie(await send('admin/test-mode', admin));
  const session = admin + '; ' + proof;
  assert.equal((await send(endpoint, session + 'x')).status, 403);
  const other = cookie(await send('admin/login', '', { passcode }));
  assert.equal((await send(endpoint, other + '; ' + proof)).status, 403);
  const res = await send(endpoint, session);
  assert.equal(res.status, 201);
  const { order } = await res.json();
  assert.match(order.orderCode, /^TEST-/);
  assert.equal(db.lookupOrder(order.orderCode, input.phone), null);
  assert.equal(db.listOrders().length, 0);
  assert.equal(db.getDashboardStats().notRead.totalPotential, 0);
  assert.equal(db.bulkUpdateStatus([order.id], 'Not read'), 0);
  assert.equal(db.deleteOrder(order.id), false);
  assert.equal(notify.mock.callCount(), 0);
  assert.equal((await send(endpoint, '', null)).status, 401);
  const { tests } = await (await send(endpoint, session, null)).json();
  assert.equal(tests.length, 1);
  assert.deepEqual(Object.keys(tests[0]).sort(), ['amount','archivedAt','code']);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.mock.timers.tick(901000);
  assert.equal((await send(endpoint, session)).status, 403);
  const live = await send('orders', session, { ...input, is_test: true, isTest: true, archived_at: 'fake' });
  assert.equal(live.status, 201);
  assert.equal(db.listOrders().length, 1);
  assert.equal(notify.mock.callCount(), 1);
  await send('admin/logout', session);
  assert.equal((await send(endpoint, session)).status, 401);
});

test('Supabase marks tests on initial insert and scopes normal reads and deletes', async () => {
  const db = createSupabaseDatabase({
    url: 'https://test.invalid', secretKey: crypto.randomUUID(),
    async fetchImpl(url, options) {
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        assert.equal(body.is_test, true);
        assert.ok(Date.parse(body.archived_at));
        assert.match(body.order_code, /^TEST-/);
        return Response.json([{ ...body, id: 1 }]);
      }
      const params = new URL(url).searchParams;
      assert.equal(params.get('is_test'), 'is.false');
      assert.equal(params.get('archived_at'), 'is.null');
      return Response.json([]);
    },
  });
  await db.createOrder(input, 'Not read', '', true);
  await db.getDashboardStats();
  await db.getOrderById(1);
  await db.listOrders();
  await db.deleteOrder(1);
});

test('historical archive keeps the original row, is excluded from fulfillment and can be restored', t => {
  const db = createDatabase(':memory:');
  t.after(() => db.db.close());
  const old = db.createOrder(input);
  const recent = db.createOrder(input);
  const archive = db.db.prepare("UPDATE orders SET is_test = 1, archived_at = 'batch' WHERE id = ?");
  archive.run(old.id);
  assert.deepEqual(db.listOrders().map(row => row.id), [recent.id]);
  assert.equal(db.lookupOrder(old.orderCode, input.phone), null);
  assert.equal(db.getDashboardStats().notRead.totalPotential, 70);
  assert.equal(db.updateOrder(old.id, { largeQty: 4 }), null);
  assert.equal(db.listTests()[0].code, old.orderCode);
  db.db.prepare("UPDATE orders SET is_test = 0, archived_at = NULL WHERE id = ? AND archived_at = 'batch'").run(old.id);
  assert.deepEqual(db.lookupOrder(old.orderCode, input.phone), old);
  assert.equal(db.getDashboardStats().notRead.totalPotential, 140);
});
