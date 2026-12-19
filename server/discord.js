function orderSummary(order) {
  const name = order.customer_name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replaceAll('`', 'ˋ');
  const contact = order.contact_method === 'WhatsApp' ? 'WhatsApp' : '致電聯絡';
  const items = [
    ['大底', order.large_qty],
    ['細底', order.small_qty],
    ['XO 醬', order.xo_qty],
  ].filter(([, qty]) => qty > 0).map(([name, qty]) => `${name} × ${qty}`);
  return '@everyone ' + [
    `新訂單 ${order.order_code}`,
    '顧客：`' + name + '`',
    `${contact}：+852 ${order.phone}`,
    `${items.join('、')}｜HK$${order.total_amount}`,
    `買賣時間：${order.pickup_date} ${order.time_slot}`,
    `買賣地點：${order.mtr_line}・${order.station}站`,
    order.delivery_fee === 0 ? '附加費：無（HK$0）' : `附加費：已加 HK$${order.delivery_fee}（已計入總額）`,
  ].join('\n').replaceAll('@', '＠');
}

export async function dispatchDiscord(request, orderId = null, webhook = process.env.DISCORD_WEBHOOK_URL) {
  const result = { sent: 0, failed: 0 };
  if (!webhook) return result;
  if (!/^https:\/\/discord\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(webhook)) {
    throw new Error('Invalid Discord webhook configuration');
  }

  const jobs = await request('rpc/rbg_claim_discord', {
    method: 'POST',
    body: { requested_id: orderId },
  });
  for (const job of jobs) {
    let delivered = false;
    let delay = 60 * 2 ** (job.attempts - 1);
    try {
      // Read contact data at dispatch only. Never copy it into the retry queue.
      const [details] = await request(
        'rbg_orders?select=customer_name,phone,contact_method,mtr_line,station,delivery_fee&id=eq.' + Number(job.order_id)
      );
      if (!details) throw new Error('Order unavailable');
      const order = { ...job.payload, ...details };
      const response = await fetch(webhook + '?wait=true', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(3500),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: orderSummary(order), allowed_mentions: { parse: ['everyone'] }, flags: 4 }),
      });
      delivered = response.ok;
      if (response.status === 429) {
        const seconds = Number(response.headers.get('Retry-After'));
        if (Number.isFinite(seconds)) delay = Math.max(delay, Math.ceil(seconds));
      }
    } catch {
      // Transport failures may include the webhook URL. Never log the exception.
    }
    await request('rpc/rbg_finish_discord', {
      method: 'POST',
      body: { job_id: job.order_id, attempt: job.attempts, delivered, delay_seconds: delay },
    });
    if (delivered) result.sent++;
    else result.failed++;
  }
  return result;
}
