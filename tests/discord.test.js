import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchDiscord } from '../server/discord.js';

const endpoint = 'https://discord.com/api/webhooks/0/fixture';
const job = {
  order_id: 7, attempts: 2,
  payload: {
    order_code: 'LB-TEST', large_qty: 1, small_qty: 0, xo_qty: 8,
    total_amount: 810, pickup_date: '2027-01-26', time_slot: '10:00',
    mtr_line: '東鐵綫', station: '紅磡', delivery_fee: 50,
    phone: 'private', notes: '@everyone', customer_name: 'private',
  },
};

const details = {
  customer_name: 'Test', phone: '9'.repeat(8), contact_method: 'WhatsApp',
  mtr_line: '東鐵綫', station: '紅磡', delivery_fee: 50,
};

test('Discord sends a minimal order summary and acknowledges the claimed attempt', async t => {
  const request = t.mock.fn(async path => path.endsWith('claim_discord') ? [job] : path.startsWith('rbg_orders?') ? [details] : true);
  const post = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  assert.deepEqual(await dispatchDiscord(request, 7, endpoint), { sent: 1, failed: 0 });
  const [url, options] = post.mock.calls[0].arguments;
  assert.equal(url, endpoint + '?wait=true');
  assert.deepEqual(JSON.parse(options.body), {
    content: '@everyone 新訂單 LB-TEST\n顧客：`Test`\nWhatsApp：+852 99999999\n大底 × 1、XO 醬 × 8｜HK$810\n買賣時間：2027-01-26 10:00\n買賣地點：東鐵綫・紅磡站\n附加費：已加 HK$50（已計入總額）',
    allowed_mentions: { parse: ['everyone'] }, flags: 4,
  });
  assert.deepEqual(request.mock.calls[0].arguments[1].body, { requested_id: 7 });
  assert.deepEqual(request.mock.calls[2].arguments[1].body,
    { job_id: 7, attempt: 2, delivered: true, delay_seconds: 120 });
});

test('retry respects rate limits and handles transport failure without leaking errors', async t => {
  const request = t.mock.fn(async path => path.endsWith('claim_discord') ? [job] : path.startsWith('rbg_orders?') ? [details] : true);
  const post = t.mock.method(globalThis, 'fetch', async () =>
    new Response('', { status: 429, headers: { 'Retry-After': '301' } }));
  assert.deepEqual(await dispatchDiscord(request, null, endpoint), { sent: 0, failed: 1 });
  assert.equal(request.mock.calls[2].arguments[1].body.delay_seconds, 301);
  post.mock.mockImplementation(async () => { throw new Error('private'); });
  assert.deepEqual(await dispatchDiscord(request, null, endpoint), { sent: 0, failed: 1 });
  assert.equal(request.mock.calls[5].arguments[1].body.delivered, false);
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

test('older retry jobs fetch contact and pickup details and allow one fixed broadcast', async t => {
  const { mtr_line, station, delivery_fee, ...payload } = job.payload;
  const request = t.mock.fn(async path => {
    if (path.endsWith('claim_discord')) return [{ ...job, payload }];
    if (path.startsWith('rbg_orders?')) return [{ ...details, customer_name: 'Test`\n@everyone', contact_method: '致電聯絡', mtr_line: '東鐵綫', station: '會展@here', delivery_fee: 0 }];
    return true;
  });
  const post = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  assert.equal((await dispatchDiscord(request, null, endpoint)).sent, 1);
  assert.equal(request.mock.calls[1].arguments[0], 'rbg_orders?select=customer_name,phone,contact_method,mtr_line,station,delivery_fee&id=eq.7');
  const { content } = JSON.parse(post.mock.calls[0].arguments[1].body);
  assert.deepEqual(content.match(/@\w+/g), ['@everyone']);
  assert.ok(content.includes('致電聯絡：+852 99999999'));
  assert.ok(!content.includes('WhatsApp'));
  assert.ok(content.includes('Testˋ ＠everyone'));
  assert.match(content, /買賣地點：東鐵綫・會展＠here站/);
  assert.ok(content.includes('附加費：無（HK$0）'));
});
