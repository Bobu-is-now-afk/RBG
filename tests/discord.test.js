import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchDiscord } from '../server/discord.js';

const endpoint = 'https://discord.com/api/webhooks/0/fixture';
const job = {
  order_id: 7, attempts: 2,
  payload: {
    order_code: 'LB-TEST', large_qty: 1, small_qty: 0, xo_qty: 8,
    total_amount: 810, pickup_date: '2027-01-26', time_slot: '10:00',
    phone: 'private', notes: '@everyone', customer_name: 'private',
  },
};

test('Discord sends a minimal order summary and acknowledges the claimed attempt', async t => {
  const request = t.mock.fn(async path => path.endsWith('claim_discord') ? [job] : true);
  const post = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  assert.deepEqual(await dispatchDiscord(request, 7, endpoint), { sent: 1, failed: 0 });
  const [url, options] = post.mock.calls[0].arguments;
  assert.equal(url, endpoint + '?wait=true');
  assert.deepEqual(JSON.parse(options.body), {
    content: '新訂單 LB-TEST\n大底 × 1、XO 醬 × 8｜HK$810\n交收：2027-01-26 10:00',
    allowed_mentions: { parse: [] },
  });
  assert.deepEqual(request.mock.calls[0].arguments[1].body, { requested_id: 7 });
  assert.deepEqual(request.mock.calls[1].arguments[1].body,
    { job_id: 7, attempt: 2, delivered: true, delay_seconds: 120 });
});

test('retry respects rate limits and handles transport failure without leaking errors', async t => {
  const request = t.mock.fn(async path => path.endsWith('claim_discord') ? [job] : true);
  const post = t.mock.method(globalThis, 'fetch', async () =>
    new Response('', { status: 429, headers: { 'Retry-After': '301' } }));
  assert.deepEqual(await dispatchDiscord(request, null, endpoint), { sent: 0, failed: 1 });
  assert.equal(request.mock.calls[1].arguments[1].body.delay_seconds, 301);
  post.mock.mockImplementation(async () => { throw new Error('private'); });
  assert.deepEqual(await dispatchDiscord(request, null, endpoint), { sent: 0, failed: 1 });
  assert.equal(request.mock.calls[3].arguments[1].body.delivered, false);
});

test('missing configuration and empty claims do not send', async t => {
  const request = t.mock.fn(async () => []);
  const post = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  await dispatchDiscord(request, null, '');
  await assert.rejects(dispatchDiscord(request, null, 'https://example.com/'), /Invalid Discord/);
  assert.equal(request.mock.callCount(), 0);
  await dispatchDiscord(request, null, endpoint);
  assert.equal(post.mock.callCount(), 0);
});
