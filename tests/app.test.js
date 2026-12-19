import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../server/db.js';
import { createApp } from '../server/index.js';
import { calculateOrderPricing, validateOrderInput, updateBookingQty, MTR_LINES, HK_ISLAND_LINES } from '../shared/constants.js';

test('pricing, deposit tiers, and HK Island line/station validation', () => {
  // Free meetup for HK Island stations, any quantity
  const swPricing = calculateOrderPricing({
    largeQty: 2,
    smallQty: 3,
    deliveryZone: 'hk_island',
  });
  assert.equal(swPricing.totalAmount, 2 * 120 + 3 * 70);
  assert.equal(swPricing.deliveryFee, 0);
  assert.equal(swPricing.totalQty, 5);
  // 7 pieces or below: no deposit
  assert.equal(swPricing.requiresDeposit, false);
  assert.equal(swPricing.depositAmount, 0);

  // 8 pieces or above: 25% deposit required
  const bigPricing = calculateOrderPricing({
    largeQty: 6,
    smallQty: 4,
    deliveryZone: 'hk_island',
  });
  assert.equal(bigPricing.totalQty, 10);
  assert.equal(bigPricing.requiresDeposit, true);
  assert.equal(bigPricing.depositAmount, (6 * 120 + 4 * 70) * 0.25);
  assert.equal(bigPricing.balanceOnPickup, bigPricing.totalAmount - bigPricing.depositAmount);

  // Date out of range rejected
  const badDate = validateOrderInput({
    customerName: '測試員',
    phone: '91234567',
    largeQty: 1,
    smallQty: 0,
    pickupDate: '2027-01-22',
    timeSlot: '10:00',
    deliveryZone: 'hk_island',
    mtrLine: '港島綫',
    station: '西灣河',
  });
  assert.equal(badDate.isValid, false);
  assert.ok(badDate.errors.pickupDate);

  // Interchange stations valid on both lines: 北角/鰂魚涌 on 港島綫 AND 將軍澳綫
  for (const line of ['港島綫', '將軍澳綫']) {
    for (const station of ['北角', '鰂魚涌']) {
      const ok = validateOrderInput({
        customerName: '林小姐',
        phone: '61234567',
        largeQty: 0,
        smallQty: 1,
        pickupDate: '2027-02-05',
        timeSlot: '17:00',
        deliveryZone: 'hk_island',
        mtrLine: line,
        station,
      });
      assert.equal(ok.isValid, true, `${line}${station}站 應該有效`);
      assert.equal(ok.sanitized.deliveryFee, 0);
    }
  }

  // Station must belong to the selected line: 西灣河 is on 港島綫, NOT 將軍澳綫/觀塘綫
  const mismatch = validateOrderInput({
    customerName: '王先生',
    phone: '51234567',
    largeQty: 1,
    smallQty: 0,
    pickupDate: '2027-01-28',
    timeSlot: '13:00',
    deliveryZone: 'hk_island',
    mtrLine: '將軍澳綫',
    station: '西灣河',
  });
  assert.equal(mismatch.isValid, false);
  assert.ok(mismatch.errors.station);

  // A client cannot waive the fee by forging the zone
  const nonIsland = validateOrderInput({
    customerName: '王先生',
    phone: '51234567',
    largeQty: 4,
    smallQty: 6,
    pickupDate: '2027-01-28',
    timeSlot: '13:00',
    deliveryZone: 'hk_island',
    mtrLine: '觀塘綫',
    station: '旺角',
  });
  assert.equal(nonIsland.isValid, true);
  assert.equal(nonIsland.sanitized.deliveryFee, 50);

  // Phone is mandatory
  const noPhone = validateOrderInput({
    customerName: '王先生',
    phone: '',
    largeQty: 1,
    smallQty: 0,
    pickupDate: '2027-01-28',
    timeSlot: '13:00',
    deliveryZone: 'hk_island',
    mtrLine: '港島綫',
    station: '中環',
  });
  assert.equal(noPhone.isValid, false);
  assert.ok(noPhone.errors.phone);
});

test('API lifecycle: booking, lookup, passcode login, CMS stats, filters, and status updates', async () => {
  const passcode = crypto.randomUUID();
  const { app } = createApp({ dbPath: ':memory:', passcode });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated CMS access blocked
    const unauthRes = await fetch(`${baseUrl}/api/admin/orders`);
    assert.equal(unauthRes.status, 401);

    // 2. Customer submits 3 orders
    const order1Res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: '陳大文',
        phone: '91112222',
        contactMethod: 'WhatsApp',
        largeQty: 2,
        smallQty: 1,
        pickupDate: '2027-01-23',
        timeSlot: '10:00',
        deliveryZone: 'hk_island',
        mtrLine: '港島綫',
        station: '西灣河',
        notes: '少胡椒',
      }),
    });
    assert.equal(order1Res.status, 201);
    const { order: order1 } = await order1Res.json();
    assert.equal(order1.status, 'Not read');
    assert.equal(order1.totalAmount, 2 * 120 + 70);
    assert.equal(order1.requiresDeposit, false);

    const order2Res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: '李美玲',
        phone: '62223333',
        largeQty: 1,
        smallQty: 0,
        pickupDate: '2027-01-26',
        timeSlot: '17:00',
        deliveryZone: 'hk_island',
        mtrLine: '將軍澳綫',
        station: '北角',
      }),
    });
    assert.equal(order2Res.status, 201);
    const { order: order2 } = await order2Res.json();
    assert.equal(order2.totalAmount, 120);

    const order3Res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: '張偉明',
        phone: '53334444',
        largeQty: 5,
        smallQty: 5,
        pickupDate: '2027-02-01',
        timeSlot: '13:00',
        deliveryZone: 'hk_island',
        mtrLine: '港島綫',
        station: '鰂魚涌',
      }),
    });
    assert.equal(order3Res.status, 201);
    const { order: order3 } = await order3Res.json();
    assert.equal(order3.totalAmount, 5 * 120 + 5 * 70); // 950
    assert.equal(order3.requiresDeposit, true);
    assert.equal(order3.depositAmount, 950 * 0.25);

    // 3. Public lookup
    const lookupOk = await fetch(
      `${baseUrl}/api/orders/lookup?code=${encodeURIComponent(order1.orderCode)}&phone=91112222`
    );
    assert.equal(lookupOk.status, 200);
    const lookupBad = await fetch(
      `${baseUrl}/api/orders/lookup?code=${encodeURIComponent(order1.orderCode)}&phone=99999999`
    );
    assert.equal(lookupBad.status, 404);

    // 4. Wrong passcode fails
    const badLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'wrongpass' }),
    });
    assert.equal(badLogin.status, 401);

    // 5. Correct passcode succeeds
    const goodLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    assert.equal(goodLogin.status, 200);
    const setCookie = goodLogin.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('cms_session='));
    const cookieHeader = setCookie.split(';')[0];

    // 6. Update statuses: order1 -> Finished, order2 -> making in progress, order3 -> to be delivered
    await fetch(`${baseUrl}/api/admin/orders/${order1.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ status: 'Finished', sellerNotes: '已收現金' }),
    });
    await fetch(`${baseUrl}/api/admin/orders/${order2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ status: 'making in progress' }),
    });
    await fetch(`${baseUrl}/api/admin/orders/${order3.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ status: 'to be delivered' }),
    });

    // 7. Verify KPI stats & multi-condition filters
    const cmsRes = await fetch(`${baseUrl}/api/admin/orders`, {
      headers: { Cookie: cookieHeader },
    });
    const cmsData = await cmsRes.json();
    assert.equal(cmsData.orders.length, 3);
    assert.equal(cmsData.stats.finished.totalEarned, 310);
    assert.equal(cmsData.stats.finished.largeQty, 2);
    assert.equal(cmsData.stats.finished.smallQty, 1);
    assert.equal(cmsData.stats.pending.totalPending, 120 + 950);

    // Filter by deliveryZone=hk_island and status=to be delivered
    const filteredRes = await fetch(
      `${baseUrl}/api/admin/orders?deliveryZone=hk_island&status=${encodeURIComponent('to be delivered')}`,
      { headers: { Cookie: cookieHeader } }
    );
    const filteredData = await filteredRes.json();
    assert.equal(filteredData.orders.length, 1);
    assert.equal(filteredData.orders[0].customerName, '張偉明');

    // Filter by dateFrom=2027-01-25&dateTo=2027-01-27
    const dateFiltered = await fetch(
      `${baseUrl}/api/admin/orders?dateFrom=2027-01-25&dateTo=2027-01-27`,
      { headers: { Cookie: cookieHeader } }
    );
    const dateData = await dateFiltered.json();
    assert.equal(dateData.orders.length, 1);
    assert.equal(dateData.orders[0].station, '北角');
  } finally {
    server.close();
  }
});

test('XO meetup requires eight jars and applies one HK$50 fee per order', () => {
  const input = {
    customerName: 'Test',
    phone: '91234567',
    largeQty: 1,
    smallQty: 1,
    xoQty: 7,
    pickupDate: '2027-01-23',
    timeSlot: '10:00',
    deliveryZone: 'outside_island',
    mtrLine: '荃灣綫',
    station: '旺角',
  };
  assert.ok(validateOrderInput(input).errors.deliveryZone);
  const { isValid, sanitized } = validateOrderInput({ ...input, xoQty: 8 });
  assert.equal(isValid, true);
  assert.equal(sanitized.totalWeightCatties, 4.2);
  assert.equal(sanitized.xoSubtotal, 640);
  assert.equal(sanitized.deliveryFee, 50);
  assert.equal(sanitized.totalAmount, 880);
  const store = createDatabase(':memory:');
  try {
    const order = store.createOrder(sanitized);
    assert.equal(order.xoQty, 8);
    assert.equal(order.xoSubtotal, 640);
    assert.equal(store.updateOrder(order.id, { status: 'Confirmed' }).totalAmount, 880);
  } finally {
    store.db.close();
  }
  assert.equal(calculateOrderPricing({ xoQty: 8, deliveryZone: 'hk_island' }).totalAmount, 640);
});

test('station eligibility, fee and quantity changes across all MTR lines', () => {
  const form = {
    customerName: 'Test', phone: '91234567', pickupDate: '2027-01-23',
    timeSlot: '10:00', largeQty: 3, smallQty: 3, xoQty: 0,
    mtrLine: '東鐵綫', station: '紅磡', deliveryZone: 'outside_island',
  };
  assert.equal(Object.keys(MTR_LINES).length, 10);
  assert.equal(new Set(Object.values(MTR_LINES).flat()).size, 98);
  for (const [mtrLine, stations] of Object.entries(MTR_LINES)) {
    for (const station of stations) {
      const island = HK_ISLAND_LINES[mtrLine]?.includes(station) ?? false;
      const input = { ...form, mtrLine, station };
      const result = validateOrderInput(input);
      assert.ok(result.isValid);
      assert.equal(result.sanitized.deliveryFee, island ? 0 : 50);
      assert.equal(validateOrderInput({ ...input, smallQty: 2, xoQty: 7 }).isValid, island);
    }
  }
  assert.ok(validateOrderInput({ ...form, station: '會展' }).isValid);
  assert.ok(validateOrderInput({ ...form, station: '旺角' }).errors.station);
  assert.ok(validateOrderInput({ ...form, mtrLine: 'constructor' }).errors.station);
  const reduced = updateBookingQty(form, 'largeQty', 2);
  assert.equal(reduced.station, '');
  assert.equal(reduced.deliveryZone, 'hk_island');
  assert.equal(calculateOrderPricing(reduced).deliveryFee, 0);
  assert.equal(updateBookingQty({ ...form, xoQty: 8 }, 'largeQty', 2).station, '紅磡');
  assert.equal(updateBookingQty(form, 'xoQty', 0).station, '紅磡');
});

test('pickup accepts every minute from 10 AM through 9 PM only', async () => {
  const { validPickupTime, displayTime } = await import('../shared/constants.js');
  for (let i = 0; i < 1440; i++) {
    const time = String(Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0');
    assert.equal(validPickupTime(time), i >= 600 && i <= 1260, time);
  }
  assert.equal(displayTime('10:00'), '10:00 AM');
  assert.equal(displayTime('12:07'), '12:07 PM');
  assert.equal(displayTime('21:00'), '9:00 PM');
  const legacy = '20:00 - 21:30 (晚上)';
  assert.equal(displayTime(legacy), legacy);
  assert.ok(validateOrderInput({ timeSlot: legacy }).errors.timeSlot);
  assert.equal(validateOrderInput({ timeSlot: legacy }, legacy).errors.timeSlot, undefined);
  for (const bad of [null, ['10:00'], '10:60', '9:30 PM', '21:01', '10:0']) {
    assert.ok(validateOrderInput({ timeSlot: bad }).errors.timeSlot);
  }
});
