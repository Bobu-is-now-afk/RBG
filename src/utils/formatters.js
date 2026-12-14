import {
  DELIVERY_ZONES,
  LEGACY_ZONE_LABELS,
  PICKUP_DATES,
} from '../../shared/constants.js';

const DATE_LABEL_MAP = Object.fromEntries(PICKUP_DATES.map((d) => [d.value, d.label]));

const EDITORIAL_STATUS_MAP = {
  'Not read': {
    key: 'Not read',
    zhLabel: '未讀',
    enLabel: 'Not read',
    symbol: '○',
    textClass: 'text-[var(--color-accent-text)]',
    tagClass: 'border-[var(--color-accent-solid)] text-[var(--color-accent-text)] bg-[var(--color-bg-surface)]',
  },
  'making in progress': {
    key: 'making in progress',
    zhLabel: '製作中',
    enLabel: 'making in progress',
    symbol: '◐',
    textClass: 'text-[var(--color-text-primary)]',
    tagClass: 'border-[var(--color-border-strong)] text-[var(--color-text-primary)] bg-[var(--color-bg-hover)]',
  },
  'to be delivered': {
    key: 'to be delivered',
    zhLabel: '待交收',
    enLabel: 'to be delivered',
    symbol: '▸',
    textClass: 'text-[var(--color-text-primary)]',
    tagClass: 'border-[var(--color-border-strong)] text-[var(--color-bg-surface)] bg-[var(--color-border-strong)]',
  },
  'Finished': {
    key: 'Finished',
    zhLabel: '已完成',
    enLabel: 'Finished',
    symbol: '✓',
    textClass: 'text-[var(--color-text-primary)]',
    tagClass: 'border-[var(--color-border-control)] text-[var(--color-text-primary)] bg-[var(--color-bg-surface)]',
  },
  'rejected': {
    key: 'rejected',
    zhLabel: '已拒絕',
    enLabel: 'rejected',
    symbol: '×',
    textClass: 'text-[var(--color-text-secondary)] line-through',
    tagClass: 'border-[var(--color-border-control)] text-[var(--color-text-secondary)] bg-[var(--color-bg-canvas)] line-through',
  },
};

export function formatHKD(amount) {
  const num = Number(amount) || 0;
  return `HK$${num.toLocaleString('en-HK')}`;
}

export function formatPickupDate(dateStr) {
  return DATE_LABEL_MAP[dateStr] || dateStr;
}

export function formatShortDate(dateStr) {
  const full = DATE_LABEL_MAP[dateStr] || dateStr;
  return full.replace('星期', '');
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString('zh-HK', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function getStatusInfo(status) {
  return (
    EDITORIAL_STATUS_MAP[status] || {
      key: status,
      zhLabel: status,
      enLabel: status,
      symbol: '·',
      textClass: 'text-[#6E675F]',
      tagClass: 'border-[#D8D1C5] text-[#6E675F] bg-[#FFFDF9]',
    }
  );
}

export function getZoneShortLabel(zoneId) {
  return DELIVERY_ZONES[zoneId]?.shortLabel || LEGACY_ZONE_LABELS[zoneId] || zoneId;
}

export function buildOrderSummaryText(order) {
  const lines = [
    `【手工蘿蔔糕預約確認】`,
    `訂單編號：${order.orderCode}`,
    `顧客姓名：${order.customerName}`,
    `聯絡電話：${order.phone}（${order.contactMethod}）`,
    `訂購內容：`,
  ];
  if (order.largeQty > 0) {
    lines.push(`  ・大底（2.8斤）：${order.largeQty} 底（${formatHKD(order.largeSubtotal)}）`);
  }
  if (order.xoQty > 0) lines.push(`  ・XO醬：${order.xoQty} 罐（${formatHKD(order.xoSubtotal)}）`);
  if (order.smallQty > 0) {
    lines.push(`  ・小底（1.4斤）：${order.smallQty} 底（${formatHKD(order.smallSubtotal)}）`);
  }
  lines.push(`交收日期：${formatPickupDate(order.pickupDate)}`);
  lines.push(`交收時段：${order.timeSlot}`);
  lines.push(
    `面交地點：${order.mtrLine ? `${order.mtrLine} ` : ''}${order.station}站（${
      order.deliveryFee > 0 ? `+${formatHKD(order.deliveryFee)}` : '站內交收免費'
    }）`
  );
  if (order.requiresDeposit) {
    lines.push(`訂金（25%）：${formatHKD(order.depositAmount)}（WhatsApp 確認時收取）`);
    lines.push(`面交時尾數：${formatHKD(order.balanceOnPickup)}`);
  }
  lines.push(`訂單總額：${formatHKD(order.totalAmount)}`);
  if (order.notes) {
    lines.push(`備註：${order.notes}`);
  }
  return lines.join('\n');
}

export function buildSellerWhatsAppUrl(order) {
  const msg = [
    `你好 ${order.customerName}！我們已收到你的手工蘿蔔糕預約（訂單編號：${order.orderCode}）。`,
    `訂購內容：${order.largeQty > 0 ? `大底(2.8斤) x${order.largeQty}` : ''}${
      order.largeQty > 0 && order.smallQty > 0 ? '、' : ''
    }${order.smallQty > 0 ? `小底(1.4斤) x${order.smallQty}` : ''}${order.xoQty > 0 ? ` XO醬 x${order.xoQty}` : ''}`,
    `交收安排：${formatPickupDate(order.pickupDate)} ${order.timeSlot}`,
    `面交地點：港鐵${order.mtrLine ? `${order.mtrLine}` : ''}${order.station}站`,
    ...(order.requiresDeposit
      ? [`訂金（25%）：${formatHKD(order.depositAmount)}，確認訂單時會提供付款方法；面交時尾數 ${formatHKD(order.balanceOnPickup)}`]
      : []),
    `訂單總額：${formatHKD(order.totalAmount)}`,
    `請問以上資料正確嗎？回覆確認後訂單才正式生效，謝謝！`,
  ].join('\n');
  return `https://wa.me/852${order.phone}?text=${encodeURIComponent(msg)}`;
}

export function exportOrdersToCsv(orders) {
  const headers = [
    '訂單編號',
    '狀態',
    '顧客姓名',
    '手提電話',
    '聯絡方式',
    '大底(2.8斤)數量',
    '小底(1.4斤)數量',
    'XO醬罐數',
    '總件數',
    '交收日期',
    '交收時段',
    '面交分類',
    '港鐵路綫',
    '面交車站',
    '附加費(HKD)',
    '總金額(HKD)',
    '顧客備註',
    '賣家內部備註',
    '下單時間',
  ];

  const escapeCsv = (val) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = orders.map((o) => [
    o.orderCode,
    `${getStatusInfo(o.status).zhLabel} (${o.status})`,
    o.customerName,
    o.phone,
    o.contactMethod,
    o.largeQty,
    o.smallQty,
    o.xoQty,
    o.totalQty,
    formatPickupDate(o.pickupDate),
    o.timeSlot,
    getZoneShortLabel(o.deliveryZone),
    o.mtrLine,
    `${o.station}站`,
    o.deliveryFee,
    o.totalAmount,
    o.notes,
    o.sellerNotes,
    formatDateTime(o.createdAt),
  ]);

  const csvContent =
    '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.setAttribute('download', `蘿蔔糕訂單_${today}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
