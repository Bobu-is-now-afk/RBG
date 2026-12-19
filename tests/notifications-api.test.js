import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.js';
import { PICKUP_DATES, DEFAULT_PICKUP_TIME } from '../shared/constants.js';

test('production refuses temporary order storage and partial configuration', () => {
  for (const env of [{ VERCEL_ENV: 'production' }, { SUPABASE_URL: 'https://example.invalid' }]) {
    assert.throws(() => createApp({ env }), /incomplete/);
  }
});

test('both order routes dispatch after persistence, survive notification failure and protect retries', async t => {
  const events = [];
  const db = {
    request: async () => {},
    validateSession: async token => token === 'test-session',
    async createOrder(data) {
      events.push('commit');
      return { id: 11, ...data };
    },
  };
  const env = { DISCORD_CRON_SECRET: crypto.randomUUID(), DISCORD_WEBHOOK_URL: 'mock' };
  const notify = async (request, id) => {
    events.push(id);
    if (id) throw new Error('unavailable');
    return { sent: 1, failed: 0 };
  };
  const { app } = createApp({ db, env, notify });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  function post(path, headers = {}) {
    return fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        customerName: 'Test', phone: '9'.repeat(8), xoQty: 8,
        pickupDate: PICKUP_DATES[0].value, timeSlot: DEFAULT_PICKUP_TIME,
        deliveryZone: 'hk_island', mtrLine: '港島綫', station: '西灣河',
      }),
    });
  }
  assert.equal((await post('orders')).status, 201);
  assert.equal((await post('admin/orders')).status, 401);
  assert.equal((await post('admin/orders', { 'x-cms-token': 'test-session' })).status, 201);
  assert.equal((await post('internal/discord')).status, 401);
  assert.equal((await post('internal/discord', { Authorization: 'Bearer ' + env.DISCORD_CRON_SECRET })).status, 200);
  db.createOrder = async () => { throw new Error('database unavailable'); };
  assert.equal((await post('orders')).status, 503);
  assert.deepEqual(events, ['commit', 11, 'commit', 11, null]);
});
