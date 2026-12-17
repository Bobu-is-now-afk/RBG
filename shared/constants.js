export const PRODUCTS = {
  large: {
    id: 'large',
    name: '大底蘿蔔糕',
    shortName: '大',
    weightLabel: '1,400克（2.8斤）',
    price: 120,
    description: '足料瑤柱臘腸蝦米自家手切蘿蔔，適合一家大細或送禮。',
  },
  small: {
    id: 'small',
    name: '小底蘿蔔糕',
    shortName: '小',
    weightLabel: '700克（1.4斤）',
    price: 70,
    description: '精緻份量，剛剛好一至兩餐享用，同樣真材實料。',
  },
  xo: { id: 'xo', name: 'XO醬', shortName: 'XO醬', weightLabel: '1罐', price: 80, description: '每罐 HK$80。' },
};

export const PICKUP_DATES = [
  { value: '2027-01-23', label: '1月23日 (星期六)' },
  { value: '2027-01-24', label: '1月24日 (星期日)' },
  { value: '2027-01-25', label: '1月25日 (星期一)' },
  { value: '2027-01-26', label: '1月26日 (星期二)' },
  { value: '2027-01-27', label: '1月27日 (星期三)' },
  { value: '2027-01-28', label: '1月28日 (星期四)' },
  { value: '2027-01-29', label: '1月29日 (星期五)' },
  { value: '2027-01-30', label: '1月30日 (星期六)' },
  { value: '2027-01-31', label: '1月31日 (星期日)' },
  { value: '2027-02-01', label: '2月1日 (星期一)' },
  { value: '2027-02-02', label: '2月2日 (星期二)' },
  { value: '2027-02-03', label: '2月3日 (星期三)' },
  { value: '2027-02-04', label: '2月4日 (星期四)' },
  { value: '2027-02-05', label: '2月5日 (星期五)' },
];

export const PICKUP_TIME_SLOTS = [
  '10:00 - 13:00 (上午)',
  '13:00 - 17:00 (下午)',
  '17:00 - 20:00 (傍晚)',
  '20:00 - 21:30 (晚上)',
];

export const CONTACT_METHODS = ['WhatsApp', '致電聯絡'];

export const OUTSIDE_ISLAND_MIN_XO = 8;

export const DELIVERY_ZONES = {
  outside_island: { label: '港島綫以外', shortLabel: '港島綫以外', fee: 50 },
  hk_island: {
    id: 'hk_island',
    label: '港島區港鐵站（站內交收・免費）',
    shortLabel: '港島區港鐵站',
    fee: 0,
    badge: '免費站內交收',
    description: '只限港島區港鐵站站內交收，全線免費，不設最低數量限制。',
  },
};

// 舊訂單（2026-12 前）使用過的地區代號，僅供歷史訂單顯示之用
export const LEGACY_ZONE_LABELS = {
  sai_wan_ho: '西灣河站',
  island_line: '港島綫其他站',
  other_mtr: '非港島綫站',
};

// 港島區港鐵站（按路綫分組）。中轉站會同時出現於所屬各綫，
// 例如 北角／鰂魚涌 同時屬於 港島綫 及 將軍澳綫；金鐘 同時屬於 港島綫、荃灣綫 及 南港島綫。
export const HK_ISLAND_LINES = {
  '港島綫': [
    '堅尼地城', '香港大學', '西營盤', '上環', '中環', '金鐘', '灣仔',
    '銅鑼灣', '天后', '炮台山', '北角', '鰂魚涌', '太古', '西灣河',
    '筲箕灣', '杏花邨', '柴灣',
  ],
  '將軍澳綫': ['北角', '鰂魚涌'],
  '南港島綫': ['金鐘', '海洋公園', '黃竹坑', '利東', '海怡半島'],
  '荃灣綫': ['中環', '金鐘'],
  '東涌綫': ['香港'],
};

// 訂金規則：7 件或以下免費預訂；8 件或以上需付 25%（兩成五）訂金
export const DEPOSIT_FREE_MAX_QTY = 7;
export const DEPOSIT_RATE = 0.25;

export function computeDeposit(totalQty, totalAmount) {
  const qty = Number(totalQty) || 0;
  const amount = Number(totalAmount) || 0;
  const requiresDeposit = qty > DEPOSIT_FREE_MAX_QTY;
  // 以 HK$0.5 為最小單位（價格皆為 10 的倍數，25% 最多出現 .5）
  const depositAmount = requiresDeposit ? Math.round(amount * DEPOSIT_RATE * 2) / 2 : 0;
  return {
    requiresDeposit,
    depositAmount,
    balanceOnPickup: amount - depositAmount,
  };
}

export const ORDER_STATUSES = [
  'Not read',
  'making in progress',
  'to be delivered',
  'Finished',
  'rejected',
];

export const STATUS_META = {
  'Not read': {
    key: 'Not read',
    zhLabel: '未讀',
    enLabel: 'Not read',
    bgClass: 'bg-amber-100 text-amber-800 border-amber-300',
    dotClass: 'bg-amber-500',
  },
  'making in progress': {
    key: 'making in progress',
    zhLabel: '製作中',
    enLabel: 'making in progress',
    bgClass: 'bg-blue-100 text-blue-800 border-blue-300',
    dotClass: 'bg-blue-500',
  },
  'to be delivered': {
    key: 'to be delivered',
    zhLabel: '待交收',
    enLabel: 'to be delivered',
    bgClass: 'bg-purple-100 text-purple-800 border-purple-300',
    dotClass: 'bg-purple-500',
  },
  'Finished': {
    key: 'Finished',
    zhLabel: '已完成',
    enLabel: 'Finished',
    bgClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    dotClass: 'bg-emerald-500',
  },
  'rejected': {
    key: 'rejected',
    zhLabel: '已拒絕',
    enLabel: 'rejected',
    bgClass: 'bg-rose-100 text-rose-800 border-rose-300',
    dotClass: 'bg-rose-500',
  },
};

export function calculateOrderPricing({ largeQty, smallQty, xoQty, deliveryZone }) {
  const lQty = Math.max(0, Number.parseInt(largeQty, 10) || 0);
  const sQty = Math.max(0, Number.parseInt(smallQty, 10) || 0);
  const xQty = Math.max(0, Number.parseInt(xoQty, 10) || 0);
  const xoSubtotal = xQty * PRODUCTS.xo.price;
  const totalQty = lQty + sQty + xQty;
  const largeSubtotal = lQty * PRODUCTS.large.price;
  const smallSubtotal = sQty * PRODUCTS.small.price;
  const productsSubtotal = largeSubtotal + smallSubtotal + xoSubtotal;
  const zoneInfo = DELIVERY_ZONES[deliveryZone];
  // 舊訂單沿用歷史附加費，避免 CMS 更新狀態時重算金額出錯
  const LEGACY_ZONE_FEES = { sai_wan_ho: 0, island_line: 20, other_mtr: 50 };
  const deliveryFee = zoneInfo ? zoneInfo.fee : (LEGACY_ZONE_FEES[deliveryZone] ?? 0);
  const totalAmount = productsSubtotal + deliveryFee;
  const totalWeightCatties = (lQty * 1400 + sQty * 700) / 500;

  return {
    largeQty: lQty,
    smallQty: sQty,
    xoQty: xQty,
    xoSubtotal,
    totalQty,
    largeSubtotal,
    smallSubtotal,
    productsSubtotal,
    deliveryFee,
    totalAmount,
    totalWeightCatties,
    ...computeDeposit(totalQty, totalAmount),
  };
}

export function validateOrderInput(input) {
  const errors = {};
  const customerName = String(input.customerName ?? '').trim();
  const phone = String(input.phone ?? '').replace(/\s|-/g, '').trim();
  const contactMethod = CONTACT_METHODS.includes(input.contactMethod)
    ? input.contactMethod
    : 'WhatsApp';

  const largeQty = Number.parseInt(input.largeQty ?? 0, 10);
  const smallQty = Number.parseInt(input.smallQty ?? 0, 10);
  const xoQty = Number(input.xoQty ?? 0);
  if (!Number.isInteger(xoQty) || xoQty < 0 || xoQty > 500) errors.xoQty = 'XO醬數量須為 0 至 500 的整數';

  if (!customerName) {
    errors.customerName = '請填寫顧客姓名或稱呼';
  } else if (customerName.length > 60) {
    errors.customerName = '顧客姓名不能超過 60 字';
  }

  if (!/^[456789]\d{7}$/.test(phone)) {
    errors.phone = '必須填寫有效的 8 位香港手提電話號碼（例如 91234567），我們會經 WhatsApp 確認訂單';
  }

  if (!Number.isInteger(largeQty) || largeQty < 0 || largeQty > 500) {
    errors.largeQty = '大底數量必須為 0 至 500 的整數';
  }
  if (!Number.isInteger(smallQty) || smallQty < 0 || smallQty > 500) {
    errors.smallQty = '小底數量必須為 0 至 500 的整數';
  }

  const totalQty = (Number.isInteger(largeQty) ? largeQty : 0) + (Number.isInteger(smallQty) ? smallQty : 0) + (Number.isInteger(xoQty) ? xoQty : 0);
  if (totalQty < 1) {
    errors.quantity = '請最少選擇 1 件商品';
  }

  const validDates = new Set(PICKUP_DATES.map((d) => d.value));
  if (!validDates.has(input.pickupDate)) {
    errors.pickupDate = '取糕日期只限 1月23日 至 2月5日';
  }

  if (!PICKUP_TIME_SLOTS.includes(input.timeSlot)) {
    errors.timeSlot = '請選擇期望交收時段';
  }

  const zone = DELIVERY_ZONES[input.deliveryZone];
  let station = '';
  let mtrLine = '';

  if (input.deliveryZone === 'outside_island') {
    mtrLine = String(input.mtrLine ?? '').trim();
    station = String(input.station ?? '').trim();
    if (xoQty < OUTSIDE_ISLAND_MIN_XO) errors.deliveryZone = '港島綫以外交收須訂購至少 8 罐 XO醬';
    if (!mtrLine || !station || mtrLine.length > 30 || station.length > 30) {
      errors.station = '請填寫港鐵路綫及車站名稱（各限 30 字）';
    } else if (['港島綫', '港島線'].includes(mtrLine) || HK_ISLAND_LINES['港島綫'].includes(station.replace(/站$/, ''))) {
      errors.station = '請填寫港島綫以外的車站';
    }
  } else if (!zone) {
    errors.deliveryZone = '站內交收只限港島區港鐵站';
  } else {
    mtrLine = String(input.mtrLine ?? '').trim();
    station = String(input.station ?? '').trim();
    const lineStations = HK_ISLAND_LINES[mtrLine];
    if (!lineStations) {
      errors.station = '請選擇有效的港島區港鐵路綫';
    } else if (!lineStations.includes(station)) {
      errors.station = `${station || '所選車站'}不在${mtrLine}上，請重新選擇車站`;
    }
  }

  const notes = String(input.notes ?? '').trim().slice(0, 500);

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      customerName,
      phone,
      contactMethod,
      largeQty: Number.isInteger(largeQty) ? largeQty : 0,
      smallQty: Number.isInteger(smallQty) ? smallQty : 0,
      pickupDate: input.pickupDate,
      timeSlot: input.timeSlot,
      deliveryZone: input.deliveryZone,
      mtrLine,
      station,
      notes,
      ...calculateOrderPricing({ largeQty, smallQty, xoQty, deliveryZone: input.deliveryZone }),
    },
  };
}
