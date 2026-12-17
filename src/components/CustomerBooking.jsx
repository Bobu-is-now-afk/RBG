import { createDishFlight } from './dishFlight.js';
import FestivalRoute from './FestivalRoute.jsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CONTACT_METHODS,
  DEPOSIT_FREE_MAX_QTY,
  HK_ISLAND_LINES,
  PICKUP_DATES,
  PICKUP_TIME_SLOTS,
  PRODUCTS,
  calculateOrderPricing,
  validateOrderInput,
} from '../../shared/constants.js';
import {
  buildOrderSummaryText,
  formatDateTime,
  formatHKD,
  formatPickupDate,
  getStatusInfo,
} from '../utils/formatters.js';

const INITIAL_FORM = {
  customerName: '',
  phone: '',
  contactMethod: 'WhatsApp',
  largeQty: 1,
  smallQty: 0,
  xoQty: 0,
  pickupDate: PICKUP_DATES[0].value,
  timeSlot: PICKUP_TIME_SLOTS[0],
  deliveryZone: 'hk_island',
  mtrLine: '港島綫',
  station: '西灣河',
  notes: '',
};

function FestivalScene({ xo }) {
  const ring = xo ? '手工 XO 醬　✳　每罐港幣八十元　✳　' : '香港手工蘿蔔糕　✳　新春限定　✳　';
  return (
    <div className={xo ? 'scene sauce' : 'scene cake'}>
      <div className="festival-type" aria-hidden="true">
        <span>{xo ? '一匙' : '年年'}</span><span>{xo ? '惹味' : '糕升'}</span>
      </div>
      <div className="platter">
        <img src={xo ? '/xo.jpg' : '/turnip-cake.jpg'} alt={xo ? 'XO 醬示意圖' : '香煎蘿蔔糕配 XO 醬，食用示意圖'} />
        <svg viewBox="0 0 400 400" aria-hidden="true">
          <defs><path id="rim" d="M200 200m-178 0a178 178 0 1 1 356 0a178 178 0 1 1 -356 0"/></defs>
          <text><textPath href="#rim" textLength="1117">{ring.repeat(2)}</textPath></text>
        </svg>
      </div>
    </div>
  );
}

function FestivalPoster({ paused, setPaused }) {
  const story = useRef(null);
  useEffect(() => {
    const track = story.current;
    const stage = track.firstElementChild;
    const paintFlight = createDishFlight(track, stage);
    let frame;
    function paint() {
      const distance = track.offsetHeight - stage.offsetHeight;
      const progress = -track.getBoundingClientRect().top / Math.max(distance, 1);
      const mix = paused ? Number(progress >= .5) : Math.min(1, Math.max(0, (progress - .15) / .65));
      stage.style.setProperty('--mix', mix);
      if (paused) track.closest('form').removeAttribute('data-flying');
      else paintFlight();
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
    }
    paint();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [paused]);

  function followPointer(event) {
    if (paused || event.pointerType !== 'mouse') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    event.currentTarget.style.setProperty('--tilt', (x * 18) + 'deg');
    event.currentTarget.style.setProperty('--lift', (y * 35) + 'px');
  }

  return (
    <div className="story" ref={story}>
      <section className="poster" aria-label="蘿蔔糕與 XO 醬" data-paused={paused} onPointerMove={followPointer}>
        <FestivalScene xo={false} />
        <FestivalScene xo />
        <div className="festival-actions">
          <a href="#menu">選購商品 ↓</a>
          <button type="button" onClick={() => setPaused(!paused)}>{paused ? '播放動畫' : '暫停動畫'}</button>
        </div>
      </section>
    </div>
  );
}

export default function CustomerBooking() {
  const showcase = new URLSearchParams(window.location.search).has('showcase');
  const [paused, setPaused] = useState(() => showcase && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [activeTab, setActiveTab] = useState('book'); // 'book' | 'lookup'
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState('');

  // Order lookup state
  const [lookupCode, setLookupCode] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResult, setLookupResult] = useState(null);

  const largeQtyRef = useRef(null);
  const nameInputRef = useRef(null);
  const phoneInputRef = useRef(null);
  const stationSelectRef = useRef(null);
  const lookupCodeRef = useRef(null);

  const pricing = useMemo(
    () =>
      calculateOrderPricing({
        largeQty: form.largeQty,
        smallQty: form.smallQty,
        xoQty: form.xoQty,
        deliveryZone: form.deliveryZone,
      }),
    [form.largeQty, form.smallQty, form.xoQty, form.deliveryZone]
  );

  function updateQty(field, nextVal) {
    const parsed = Math.max(0, Math.min(500, Number.parseInt(nextVal, 10) || 0));
    setForm((prev) => {
      if (field === 'xoQty' && parsed < 8 && prev.deliveryZone === 'outside_island') {
        setStatusAnnouncement('XO醬少於 8 罐，請重新選擇港島區車站');
        return { ...prev, xoQty: parsed, deliveryZone: 'hk_island', mtrLine: '港島綫', station: '' };
      }
      return { ...prev, [field]: parsed };
    });
    setErrors((prev) => ({ ...prev, quantity: undefined, deliveryZone: undefined }));
  }

  function handleLineChange(line) {
    const stations = HK_ISLAND_LINES[line] || [];
    setForm((prev) => ({
      ...prev,
      mtrLine: line,
      // 轉綫後重設車站為該綫首個站，避免出現「車站不在該綫」的錯誤組合
      station: stations[0] || '',
    }));
    setErrors((prev) => ({ ...prev, station: undefined }));
  }

  function focusFirstInvalid(errObj) {
    if (errObj.quantity) {
      largeQtyRef.current?.focus();
    } else if (errObj.deliveryZone || errObj.station) {
      stationSelectRef.current?.focus();
    } else if (errObj.customerName) {
      nameInputRef.current?.focus();
    } else if (errObj.phone) {
      phoneInputRef.current?.focus();
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitError('');

    const validation = validateOrderInput(form);
    if (!validation.isValid) {
      setErrors(validation.errors);
      setSubmitError('請先更正下方標示的項目後再提交。');
      requestAnimationFrame(() => focusFirstInvalid(validation.errors));
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validation.sanitized),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.errors) {
          setErrors(data.errors);
          requestAnimationFrame(() => focusFirstInvalid(data.errors));
        }
        setSubmitError(data.error || '未能提交預約，請檢查網絡後重試。');
        return;
      }
      setCreatedOrder(data.order);
      setStatusAnnouncement(`預約已提交，訂單編號為 ${data.order.orderCode}。`);
      window.scrollTo({ top: 0, behavior: showcase ? 'instant' : 'smooth' });
    } catch {
      setSubmitError('未能連接伺服器，請檢查網絡連線後再試。');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopySummary(order) {
    try {
      await navigator.clipboard.writeText(buildOrderSummaryText(order));
      setStatusAnnouncement('已複製訂單文字摘要');
      setTimeout(() => setStatusAnnouncement(''), 3000);
    } catch {
      setStatusAnnouncement('未能自動複製，請手動選取訂單編號。');
    }
  }

  async function handleLookup(e) {
    e.preventDefault();
    setLookupError('');
    setLookupResult(null);
    if (!lookupCode.trim() || !lookupPhone.trim()) {
      setLookupError('請輸入訂單編號及下單電話號碼後再查詢。');
      lookupCodeRef.current?.focus();
      return;
    }
    setLookupLoading(true);
    try {
      const res = await fetch('/api/orders/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: lookupCode.trim(), phone: lookupPhone.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data.error || '找不到符合的訂單，請核對訂單編號及 8 位電話號碼。');
        return;
      }
      setLookupResult(data.order);
    } catch {
      setLookupError('查詢失敗，請檢查網絡連線後再試。');
    } finally {
      setLookupLoading(false);
    }
  }

  function resetForNewOrder() {
    setCreatedOrder(null);
    setForm(INITIAL_FORM);
    setErrors({});
    setSubmitError('');
    setStatusAnnouncement('');
  }

  return (
    <div className={showcase ? 'shop festival' : 'shop kitchen'} data-still={showcase && paused ? 'yes' : undefined}>
      <div role="status" className="sr-only">{statusAnnouncement}</div>
      <header className="shop-head">
        <strong className="font-serif-tc">香港手工蘿蔔糕</strong>
        <nav aria-label="顧客功能">
          <button type="button" aria-pressed={activeTab === 'book'} onClick={() => setActiveTab('book')}>預訂</button>
          <button type="button" aria-pressed={activeTab === 'lookup'} onClick={() => setActiveTab('lookup')}>查訂單</button>
        </nav>
      </header>

      {/* TAB 02: Order Lookup */}
      {activeTab === 'lookup' && (
        <section className="mt-10 grid gap-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <h2 className="font-serif-tc text-2xl font-bold leading-[1.25] text-[var(--color-text-primary)]">
              查詢訂單進度
            </h2>
            <p className="mt-2 text-sm leading-[1.6] text-[var(--color-text-secondary)]">
              輸入提交預約後取得的訂單編號，以及下單時填寫的 8 位香港手提電話號碼。
            </p>

            <form onSubmit={handleLookup} noValidate className="mt-6 space-y-5">
              <div>
                <label
                  htmlFor="lookup-code"
                  className="block text-xs font-medium tracking-wide text-[var(--color-text-secondary)]"
                >
                  訂單編號
                </label>
                <input
                  id="lookup-code"
                  ref={lookupCodeRef}
                  type="text"
                  name="orderCode"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                  placeholder="LB-0123-A1B2"
                  aria-invalid={Boolean(lookupError)}
                  className="mt-1.5 min-h-[44px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3.5 py-2.5 text-base uppercase text-[var(--color-text-primary)] focus:border-[var(--color-border-strong)] sm:text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="lookup-phone"
                  className="block text-xs font-medium tracking-wide text-[var(--color-text-secondary)]"
                >
                  手提電話號碼
                </label>
                <input
                  id="lookup-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  name="phone"
                  value={lookupPhone}
                  onChange={(e) => setLookupPhone(e.target.value)}
                  placeholder="91234567"
                  aria-invalid={Boolean(lookupError)}
                  className="mt-1.5 min-h-[44px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3.5 py-2.5 text-base tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-border-strong)] sm:text-sm"
                />
              </div>

              {lookupError && (
                <p
                  role="alert"
                  className="border-l-2 border-[var(--color-accent-solid)] pl-3 text-xs font-medium text-[var(--color-accent-text)]"
                >
                  {lookupError}
                </p>
              )}

              <button
                type="submit"
                disabled={lookupLoading}
                className="min-h-[44px] w-full bg-[var(--color-accent-solid)] px-6 py-3 text-sm font-medium text-[var(--color-accent-on-solid)] transition-colors duration-150 hover:bg-[var(--color-accent-hover)] disabled:opacity-50 sm:w-auto"
              >
                {lookupLoading ? '正在查詢訂單…' : '查詢訂單'}
              </button>
            </form>
          </div>

          <div className="min-w-0 lg:col-span-7 lg:border-l lg:border-[var(--color-rule-subtle)] lg:pl-10">
            {lookupResult ? (
            <div className="border-t-2 border-b-2 border-[var(--color-border-strong)] py-6">
                <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[var(--color-rule-subtle)] pb-4">
                  <div>
                    <div className="text-xs text-[var(--color-text-secondary)]">訂單編號</div>
                    <div className="font-mono text-2xl font-bold tracking-wider text-[var(--color-text-primary)]">
                      <bdi>{lookupResult.orderCode}</bdi>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-[var(--color-text-secondary)]">目前進度</div>
                    <div
                      className={`mt-0.5 text-base font-bold ${
                        getStatusInfo(lookupResult.status).textClass
                      }`}
                    >
                      {getStatusInfo(lookupResult.status).symbol}{' '}
                      {getStatusInfo(lookupResult.status).zhLabel}
                      <span className="ml-1.5 text-xs font-normal text-[var(--color-text-secondary)]">
                        ({lookupResult.status})
                      </span>
                    </div>
                  </div>
                </div>

                <dl className="divide-y divide-[var(--color-rule-subtle)] text-sm">
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="shrink-0 text-[var(--color-text-secondary)]">訂購規格與數量</dt>
                    <dd className="text-right font-medium tabular-nums text-[var(--color-text-primary)]">
                      {lookupResult.largeQty > 0 && `大底(2.8斤) × ${lookupResult.largeQty}`}
                      {lookupResult.largeQty > 0 && lookupResult.smallQty > 0 && ' ＋ '}
                      {lookupResult.smallQty > 0 && `小底(1.4斤) × ${lookupResult.smallQty}`}
                      {lookupResult.xoQty > 0 && ` XO醬 × ${lookupResult.xoQty}罐`}
                      <span className="ml-2 text-[var(--color-text-secondary)]">
                        （共 {lookupResult.totalQty} 件）
                      </span>
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="shrink-0 text-[var(--color-text-secondary)]">交收日期與時段</dt>
                    <dd className="text-right font-medium text-[var(--color-text-primary)]">
                      {formatPickupDate(lookupResult.pickupDate)}・{lookupResult.timeSlot}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="shrink-0 text-[var(--color-text-secondary)]">面交地點</dt>
                    <dd className="text-right font-medium text-[var(--color-text-primary)]">
                      {lookupResult.mtrLine} {lookupResult.station}站
                      {lookupResult.deliveryFee > 0
                        ? `（+${formatHKD(lookupResult.deliveryFee)}）`
                        : '（免附加費）'}
                    </dd>
                  </div>
                  {lookupResult.requiresDeposit && (
                    <>
                      <div className="flex justify-between gap-4 py-3">
                        <dt className="shrink-0 text-[var(--color-text-secondary)]">
                          訂金（25%）
                        </dt>
                        <dd className="text-right font-medium tabular-nums text-[var(--color-text-primary)]">
                          {formatHKD(lookupResult.depositAmount)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-3">
                        <dt className="shrink-0 text-[var(--color-text-secondary)]">面交時尾數</dt>
                        <dd className="text-right font-medium tabular-nums text-[var(--color-text-primary)]">
                          {formatHKD(lookupResult.balanceOnPickup)}
                        </dd>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="shrink-0 text-[var(--color-text-secondary)]">
                      訂單總額
                    </dt>
                    <dd className="font-serif-tc text-lg font-bold tabular-nums text-[var(--color-accent-text)]">
                      {formatHKD(lookupResult.totalAmount)}
                    </dd>
                  </div>
                  {lookupResult.notes && (
                    <div className="flex justify-between gap-6 py-3">
                      <dt className="shrink-0 text-[var(--color-text-secondary)]">顧客備註</dt>
                      <dd className="text-right text-[var(--color-text-primary)]">
                        {lookupResult.notes}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            ) : (
              <div className="flex h-full min-h-[220px] items-center border-t border-b border-[var(--color-rule-subtle)] py-8 text-sm text-[var(--color-text-secondary)]">
                輸入訂單編號與電話號碼後，製作及港鐵站面交進度將顯示於此。
              </div>
            )}
          </div>
        </section>
      )}

      {/* Confirmation Receipt Screen */}
      {activeTab === 'book' && createdOrder && (
        <section data-receipt={showcase ? 'yes' : undefined} className="mt-10 grid gap-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <div className="text-xs font-medium tracking-[0.16em] text-[var(--color-accent-text)]">
              預約確認 RECEIPT
            </div>
            <h2 className="font-serif-tc mt-2 text-3xl font-bold leading-[1.2] text-[var(--color-text-primary)]">
              預約申請已收到
            </h2>
            <p className="mt-3 text-sm leading-[1.6] text-[var(--color-text-secondary)]">
              請保存或複製下方訂單編號。<strong className="text-[var(--color-text-primary)]">我們會經 WhatsApp 發訊息到 {createdOrder.phone} 確認這個訂單</strong>，回覆確認後訂單才正式生效，請留意訊息。
            </p>
            <div className="mt-6 border-t border-[var(--color-rule-subtle)] pt-5">
              <div className="text-xs text-[var(--color-text-secondary)]">訂單編號</div>
              <div className="mt-1 font-mono text-3xl font-bold tracking-wider text-[var(--color-accent-text)]">
                <bdi>{createdOrder.orderCode}</bdi>
              </div>
              <div className="mt-1 text-xs tabular-nums text-[var(--color-text-secondary)]">
                下單時間：{formatDateTime(createdOrder.createdAt)}
              </div>
            </div>

            <div className="mt-8 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => handleCopySummary(createdOrder)}
                className="min-h-[44px] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-5 py-2.5 text-sm font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-border-strong)] hover:text-[var(--color-bg-surface)]"
              >
                {statusAnnouncement ? '已複製訂單摘要' : '複製訂單摘要'}
              </button>
              <button
                type="button"
                onClick={resetForNewOrder}
                className="min-h-[44px] bg-[var(--color-accent-solid)] px-5 py-2.5 text-sm font-medium text-[var(--color-accent-on-solid)] transition-colors duration-150 hover:bg-[var(--color-accent-hover)]"
              >
                新增另一張預約
              </button>
            </div>
          </div>

          <div className="border-t-2 border-b-2 border-[var(--color-border-strong)] py-6 lg:col-span-7">
            <dl className="divide-y divide-[var(--color-rule-subtle)] text-sm">
              <div className="flex justify-between gap-4 py-3">
                <dt className="shrink-0 text-[var(--color-text-secondary)]">顧客姓名 / 電話</dt>
                <dd className="text-right font-medium text-[var(--color-text-primary)]">
                  {createdOrder.customerName}・<bdi>{createdOrder.phone}</bdi>（
                  {createdOrder.contactMethod}）
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="shrink-0 text-[var(--color-text-secondary)]">取貨日期及時段</dt>
                <dd className="text-right font-medium text-[var(--color-text-primary)]">
                  {formatPickupDate(createdOrder.pickupDate)}・{createdOrder.timeSlot}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="shrink-0 text-[var(--color-text-secondary)]">面交港鐵站</dt>
                <dd className="text-right font-medium text-[var(--color-text-primary)]">
                  {createdOrder.mtrLine} {createdOrder.station}站
                </dd>
              </div>
              {createdOrder.largeQty > 0 && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">
                    大底蘿蔔糕（2.8斤）× {createdOrder.largeQty}
                  </dt>
                  <dd className="font-medium tabular-nums text-[var(--color-text-primary)]">
                    {formatHKD(createdOrder.largeSubtotal)}
                  </dd>
                </div>
              )}
              {createdOrder.xoQty > 0 && (<div className="flex justify-between"><dt>XO醬 × {createdOrder.xoQty}罐</dt><dd>{formatHKD(createdOrder.xoSubtotal)}</dd></div>)}
{createdOrder.smallQty > 0 && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">
                    小底蘿蔔糕（1.4斤）× {createdOrder.smallQty}
                  </dt>
                  <dd className="font-medium tabular-nums text-[var(--color-text-primary)]">
                    {formatHKD(createdOrder.smallSubtotal)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-4 py-3">
<dt className="text-[var(--color-text-secondary)]">站內交收附加費</dt>
                <dd className="font-medium tabular-nums text-[var(--color-text-primary)]">{createdOrder.deliveryFee ? formatHKD(createdOrder.deliveryFee) : '免費'}</dd>
              </div>
              {createdOrder.requiresDeposit ? (
                <>
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="text-[var(--color-text-secondary)]">
                      訂金（25%・WhatsApp 確認時收取）
                    </dt>
                    <dd className="font-medium tabular-nums text-[var(--color-accent-text)]">
                      {formatHKD(createdOrder.depositAmount)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="text-[var(--color-text-secondary)]">面交時尾數</dt>
                    <dd className="font-medium tabular-nums text-[var(--color-text-primary)]">
                      {formatHKD(createdOrder.balanceOnPickup)}
                    </dd>
                  </div>
                </>
              ) : (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">訂金</dt>
                  <dd className="font-medium tabular-nums text-[var(--color-text-primary)]">
                    免訂金（7 件或以下）
                  </dd>
                </div>
              )}
              {createdOrder.notes && (
                <div className="flex justify-between gap-6 py-3">
                  <dt className="shrink-0 text-[var(--color-text-secondary)]">顧客備註</dt>
                  <dd className="text-right text-[var(--color-text-primary)]">
                    {createdOrder.notes}
                  </dd>
                </div>
              )}
              <div className="flex items-baseline justify-between gap-4 pt-4">
                <dt className="font-medium text-[var(--color-text-primary)]">
                  訂單總額
                </dt>
                <dd className="font-serif-tc text-2xl font-bold tabular-nums text-[var(--color-accent-text)]">
                  {formatHKD(createdOrder.totalAmount)}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      )}

      {/* TAB 01: Main Booking Form */}
      {activeTab === 'book' && !createdOrder && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="booking"
        >
          {showcase && <>
            <FestivalPoster paused={paused} setPaused={setPaused} />
            <img className="dish-flight" data-product="large" src="/turnip-cake.jpg" alt="" />
            <img className="dish-flight" data-product="xo" src="/xo.jpg" alt="" />
            <FestivalRoute paused={paused} setPaused={setPaused} amount={pricing.totalAmount} />
          </>}
          <section className="menu" id="menu">
            <figure>
              <img src="/turnip-cake.jpg" alt="香煎蘿蔔糕配 XO 醬，食用示意圖" fetchPriority="high" />
              <figcaption>食用示意圖</figcaption>
              {!showcase && <span className="seal" aria-hidden="true">新春<br />手作</span>}
            </figure>
            <div className="selection">
              <h1 className="font-serif-tc">{showcase ? '蘿蔔糕與 XO 醬' : '新春糕點預訂'}</h1>
              <p>2027 年 1 月 23 日至 2 月 5 日，港鐵站面交</p>
              <div className="products">
                {Object.keys(PRODUCTS).map((key) => {
                  const prod = PRODUCTS[key];
                  const qtyField = key + 'Qty';
                  const inputId = `qty-${key}`;
                  const qty = form[qtyField];
                  return (
                    <div
                      key={key}
                      data-picked={showcase && qty > 0 ? 'yes' : undefined}
                      className="flex flex-col justify-between gap-4 py-5 sm:flex-row sm:items-center"
                    >
                      {showcase && <img className="dish" data-dish={key} alt="" src={key === 'xo' ? '/xo.jpg' : '/turnip-cake.jpg'} />}
                      <div className="item">
                        <label htmlFor={inputId}>{prod.name}</label>
                        <span>{prod.weightLabel}</span>
                      </div>
                      <div className="buy">
                        <strong key={showcase ? qty : undefined}>{formatHKD(prod.price)}</strong>
                        <div className="flex items-center border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]">
                          <button
                            type="button"
                            aria-label={`減少${prod.name}數量`}
                            onClick={() => updateQty(qtyField, qty - 1)}
                            disabled={qty <= 0}
                            className="h-10 w-10 text-base font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-hover)] disabled:opacity-30"
                          >
                            −
                          </button>
                          <input
                            id={inputId}
                            ref={key === 'large' ? largeQtyRef : undefined}
                            type="number"
                            inputMode="numeric"
                            min="0"
                            max="500"
                            aria-invalid={Boolean(errors.quantity)}
                            aria-describedby={errors.quantity ? 'qty-error' : undefined}
                            value={qty}
                            onChange={(e) => updateQty(qtyField, e.target.value)}
                            className="h-10 w-14 border-x border-[var(--color-border-control)] bg-transparent text-center text-base font-bold tabular-nums text-[var(--color-text-primary)] sm:text-sm"
                          />
                          <button
                            type="button"
                            aria-label={`增加${prod.name}數量`}
                            onClick={() => updateQty(qtyField, qty + 1)}
                            className="h-10 w-10 text-base font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-hover)]"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {errors.quantity && (
                <p
                  id="qty-error"
                  role="alert"
                  className="text-xs font-medium text-[var(--color-accent-text)] lg:col-span-8 lg:col-start-5"
                >
                  {errors.quantity}
                </p>
              )}
              <p className="terms">每斤 500 克。合共 8 件起收取 25% 訂金。<br />XO 醬滿 8 罐可選港島綫以外交收，每單加 HK$50。</p>
              <a className="continue" href="#pickup">
                <span>選擇交收時間</span>
                <span aria-live="polite">{pricing.totalQty} 件　{formatHKD(pricing.totalAmount)}</span>
              </a>
            </div>
          </section>
          <div className="checkout" id="pickup">
          <div className="details space-y-10">
            <section className="grid gap-6 border-t border-[var(--color-border-strong)] pt-8 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <div className="font-serif-tc text-xs font-bold tracking-[0.05em] text-[var(--color-accent-text)]">
                  02
                </div>
                <h2 className="font-serif-tc mt-1 text-xl font-bold leading-[1.25] text-[var(--color-text-primary)]">
                  取貨日期及時段
                </h2>
                <p className="mt-2 text-xs leading-[1.6] text-[var(--color-text-secondary)]">
                  只限 1月23日 至 2月5日 期間面交取貨，請選擇日期與大約交收時段。
                </p>
              </div>

              <div className="space-y-6 lg:col-span-8">
                <fieldset>
                  <legend className="mb-2 text-xs font-medium text-[var(--color-text-secondary)]">
                    選擇取貨日期（1月23日 – 2月5日）
                  </legend>
                  <div className="grid grid-cols-2 border-l border-t border-[var(--color-border-control)] sm:grid-cols-4 md:grid-cols-7">
                    {PICKUP_DATES.map((d) => {
                      const active = form.pickupDate === d.value;
                      const [shortDate, weekday] = d.label.split(' ');
                      return (
                        <button
                          key={d.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setForm((prev) => ({ ...prev, pickupDate: d.value }));
                            setErrors((prev) => ({ ...prev, pickupDate: undefined }));
                          }}
                          className={`min-h-[54px] border-b border-r border-[var(--color-border-control)] px-2 py-2.5 text-left transition-colors duration-150 ${
                            active
                              ? 'bg-[var(--color-border-strong)] text-[var(--color-bg-surface)]'
                              : 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]'
                          }`}
                        >
                          <div className="text-xs font-bold tabular-nums">{shortDate}</div>
                          <div
                            className={`mt-0.5 text-[11px] ${
                              active
                                ? 'text-[var(--color-rule-subtle)]'
                                : 'text-[var(--color-text-secondary)]'
                            }`}
                          >
                            {weekday.replace(/[()]/g, '')}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {errors.pickupDate && (
                    <p role="alert" className="mt-2 text-xs text-[var(--color-accent-text)]">
                      {errors.pickupDate}
                    </p>
                  )}
                </fieldset>

                <fieldset>
                  <legend className="mb-2 text-xs font-medium text-[var(--color-text-secondary)]">
                    期望面交時段
                  </legend>
                  <div className="grid grid-cols-1 border-l border-t border-[var(--color-border-control)] sm:grid-cols-2">
                    {PICKUP_TIME_SLOTS.map((slot) => {
                      const active = form.timeSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setForm((prev) => ({ ...prev, timeSlot: slot }))}
                          className={`min-h-[44px] border-b border-r border-[var(--color-border-control)] px-4 py-3 text-left text-xs font-medium tabular-nums transition-colors duration-150 ${
                            active
                              ? 'bg-[var(--color-accent-solid)] text-[var(--color-accent-on-solid)]'
                              : 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]'
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
            </section>

            {/* Chapter 03: MTR Meetup Location — Native fieldset/radio/label */}
            <section id={showcase ? 'station' : undefined} className="grid gap-6 border-t border-[var(--color-border-strong)] pt-8 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <div className="font-serif-tc text-xs font-bold tracking-[0.05em] text-[var(--color-accent-text)]">
                  03
                </div>
                <h2 className="font-serif-tc mt-1 text-xl font-bold leading-[1.25] text-[var(--color-text-primary)]">
                  港鐵站面交地點
                </h2>
                <p className="mt-2 text-xs leading-[1.6] text-[var(--color-text-secondary)]">
                  港島區港鐵站站內交收免費，XO醬滿 8 罐可安排港島綫以外交收（每單加 HK$50）。中轉站（如北角、鰂魚涌、金鐘）可於所屬任何一綫選擇。
                </p>
              </div>

              <fieldset className="border-t border-b border-[var(--color-border-control)] px-4 py-4 lg:col-span-8">
                <legend className="sr-only">港島區港鐵站面交地點</legend>
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-sm font-bold text-[var(--color-text-primary)]">
                    港鐵站內交收
                  </span>
                  <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--color-accent-text)]">
                    {pricing.deliveryFee ? formatHKD(pricing.deliveryFee) : '免費'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-[1.55] text-[var(--color-text-secondary)]">
                  請選擇交收範圍，再填寫路綫及車站。
                </p>

                <label className="mt-3 block">
                  交收範圍
                  <select className="ml-2 border p-2" value={form.deliveryZone} onChange={(e) => {
                    const deliveryZone = e.target.value;
                    setForm((prev) => ({
                      ...prev, deliveryZone,
                      mtrLine: deliveryZone === 'hk_island' ? '港島綫' : '',
                      station: deliveryZone === 'hk_island' ? '西灣河' : '',
                    }));
                  }}>
                    <option value="hk_island">港島區（免費）</option>
                    <option value="outside_island" disabled={form.xoQty < 8}>港島綫以外（8 罐起，每單 HK$50）</option>
                  </select>
                </label>
                {form.deliveryZone === 'outside_island' ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label>港鐵路綫<input className="block w-full border p-2" maxLength={30} required value={form.mtrLine} onChange={(e) => setForm((prev) => ({ ...prev, mtrLine: e.target.value }))} /></label>
                    <label>港鐵站<input className="block w-full border p-2" maxLength={30} required value={form.station} onChange={(e) => setForm((prev) => ({ ...prev, station: e.target.value }))} /></label>
                  </div>
                ) : (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="mtr-line"
                      className="block text-xs font-medium text-[var(--color-text-secondary)]"
                    >
                      港鐵路綫
                    </label>
                    <select
                      id="mtr-line"
                      value={form.mtrLine}
                      onChange={(e) => handleLineChange(e.target.value)}
                      className="mt-1.5 min-h-[44px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-2 text-base text-[var(--color-text-primary)] focus:border-[var(--color-border-strong)] sm:text-sm"
                    >
                      {Object.keys(HK_ISLAND_LINES).map((line) => (
                        <option key={line} value={line}>
                          {line}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="mtr-station"
                      className="block text-xs font-medium text-[var(--color-text-secondary)]"
                    >
                      港鐵站
                    </label>
                    <select
                      id="mtr-station"
                      ref={stationSelectRef}
                      value={form.station}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, station: e.target.value }))
                      }
                      className="mt-1.5 min-h-[44px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-2 text-base text-[var(--color-text-primary)] focus:border-[var(--color-border-strong)] sm:text-sm"
                    >
                      {!form.station && <option value="">請選擇車站</option>}
                      {(HK_ISLAND_LINES[form.mtrLine] || []).map((st) => (
                        <option key={st} value={st}>
                          {form.mtrLine} — {st}站
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                )}
              </fieldset>

              {(errors.deliveryZone || errors.station) && (
                <p
                  role="alert"
                  className="text-xs font-medium text-[var(--color-accent-text)] lg:col-span-8 lg:col-start-5"
                >
                  {errors.deliveryZone || errors.station}
                </p>
              )}
            </section>

            {/* Chapter 04: Contact Info & Remarks */}
            <section id={showcase ? 'contact' : undefined} className="grid gap-6 border-t border-[var(--color-border-strong)] pt-8 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <div className="font-serif-tc text-xs font-bold tracking-[0.05em] text-[var(--color-accent-text)]">
                  04
                </div>
                <h2 className="font-serif-tc mt-1 text-xl font-bold leading-[1.25] text-[var(--color-text-primary)]">
                  聯絡資料及備註
                </h2>
                <p className="mt-2 text-xs leading-[1.6] text-[var(--color-text-secondary)]">
                  必須填寫 8 位香港手提電話。提交預約後，我們會經 WhatsApp 聯絡你確認訂單是否屬實，回覆確認後訂單才正式生效。
                </p>
              </div>

              <div className="grid gap-5 sm:grid-cols-2 lg:col-span-8">
                <div
                  role="note"
                  className="border-2 border-[var(--color-accent-solid)] bg-[var(--color-bg-surface)] px-4 py-3.5 sm:col-span-2"
                >
                  <div className="text-sm font-bold text-[var(--color-accent-text)]">
                    📲 重要：訂單須經 WhatsApp 確認
                  </div>
                  <p className="mt-1 text-xs leading-[1.6] text-[var(--color-text-primary)]">
                    電話號碼為必填。提交預約後，我們會透過
                    <strong> WhatsApp </strong>
                    向這個號碼發出確認訊息，核實你是否真的要這個訂單；回覆確認後訂單才正式生效。如填寫的號碼未能使用
                    WhatsApp，訂單將無法確認。
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="customer-name"
                    className="block text-xs font-medium text-[var(--color-text-secondary)]"
                  >
                    顧客姓名 / 稱呼 <span className="text-[var(--color-accent-text)]">*</span>
                  </label>
                  <input
                    id="customer-name"
                    ref={nameInputRef}
                    type="text"
                    name="customerName"
                    autoComplete="name"
                    value={form.customerName}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, customerName: e.target.value }));
                      setErrors((prev) => ({ ...prev, customerName: undefined }));
                    }}
                    placeholder="陳小姐"
                    aria-invalid={Boolean(errors.customerName)}
                    aria-describedby={errors.customerName ? 'err-customer-name' : undefined}
                    className="mt-1.5 min-h-[44px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3.5 py-2.5 text-base text-[var(--color-text-primary)] focus:border-[var(--color-border-strong)] sm:text-sm"
                  />
                  {errors.customerName && (
                    <p
                      id="err-customer-name"
                      role="alert"
                      className="mt-1.5 text-xs text-[var(--color-accent-text)]"
                    >
                      {errors.customerName}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="customer-phone"
                    className="block text-xs font-medium text-[var(--color-text-secondary)]"
                  >
                    香港手提電話 / WhatsApp <span className="text-[var(--color-accent-text)]">*</span>
                  </label>
                  <input
                    id="customer-phone"
                    ref={phoneInputRef}
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    name="phone"
                    value={form.phone}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, phone: e.target.value }));
                      setErrors((prev) => ({ ...prev, phone: undefined }));
                    }}
                    placeholder="91234567"
                    aria-invalid={Boolean(errors.phone)}
                    aria-describedby="hint-customer-phone err-customer-phone"
                    className="mt-1.5 min-h-[44px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3.5 py-2.5 text-base tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-border-strong)] sm:text-sm"
                  />
                  <p id="hint-customer-phone" className="mt-1 text-[11px] text-[var(--color-text-secondary)]">
                    必填・8 位數字香港手機號碼，訂單會經 WhatsApp 向此號碼確認
                  </p>
                  {errors.phone && (
                    <p
                      id="err-customer-phone"
                      role="alert"
                      className="mt-1 text-xs text-[var(--color-accent-text)]"
                    >
                      {errors.phone}
                    </p>
                  )}
                </div>

                <fieldset className="sm:col-span-2">
                  <legend className="block text-xs font-medium text-[var(--color-text-secondary)]">
                    首選聯絡方式
                  </legend>
                  <div className="mt-1.5 inline-flex border border-[var(--color-border-control)] bg-[var(--color-bg-surface)]">
                    {CONTACT_METHODS.map((method) => {
                      const active = form.contactMethod === method;
                      return (
                        <button
                          key={method}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setForm((prev) => ({ ...prev, contactMethod: method }))}
                          className={`min-h-[40px] px-4 py-2 text-xs font-medium transition-colors duration-150 ${
                            active
                              ? 'bg-[var(--color-border-strong)] text-[var(--color-bg-surface)]'
                              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                          }`}
                        >
                          {method}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="customer-notes"
                    className="block text-xs font-medium text-[var(--color-text-secondary)]"
                  >
                    顧客備註（選填）
                  </label>
                  <textarea
                    id="customer-notes"
                    rows={3}
                    value={form.notes}
                    onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                    placeholder="少胡椒、走蝦米、希望約定地鐵站某出口交收…"
                    className="mt-1.5 w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3.5 py-2.5 text-base text-[var(--color-text-primary)] focus:border-[var(--color-border-strong)] sm:text-sm"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Right 4 Columns: Open Hairline Order Tally Ledger */}
          <aside id={showcase ? 'review' : undefined} className="lg:sticky lg:top-8 lg:col-span-4">
            {showcase && <div className="ticket" key={form.pickupDate + form.timeSlot + form.station}>
              <strong>{form.pickupDate.slice(5).replace('-', ' / ')}</strong>
              <span>{form.timeSlot.split(' (')[0]}<br />{form.station ? form.station + '站' : '請選擇車站'}</span>
            </div>}
            <div className="border-t-2 border-b-2 border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] p-6">
              <div className="flex items-baseline justify-between border-b border-[var(--color-rule-subtle)] pb-3">
                <h3 className="font-serif-tc text-lg font-bold text-[var(--color-text-primary)]">
                  訂單明細
                </h3>
                <span className="text-xs tabular-nums text-[var(--color-text-secondary)]">
                  {pricing.totalQty} 件・蘿蔔糕 {pricing.totalWeightCatties} 斤（1斤 = 500克）
                </span>
              </div>

              <dl className="divide-y divide-[var(--color-rule-subtle)] text-xs sm:text-sm">
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">
                    大底蘿蔔糕（2.8斤）× {pricing.largeQty}
                  </dt>
                  <dd className="shrink-0 font-medium tabular-nums text-[var(--color-text-primary)]">
                    {formatHKD(pricing.largeSubtotal)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">
                    小底蘿蔔糕（1.4斤）× {pricing.smallQty}
                  </dt>
                  <dd className="shrink-0 font-medium tabular-nums text-[var(--color-text-primary)]">
                    {formatHKD(pricing.smallSubtotal)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">取貨日期</dt>
                  <dd className="text-right font-medium text-[var(--color-text-primary)]">
                    {formatPickupDate(form.pickupDate)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">交收時段</dt>
                  <dd className="text-right font-medium tabular-nums text-[var(--color-text-primary)]">
                    {form.timeSlot}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">面交港鐵站</dt>
                  <dd className="text-right font-medium text-[var(--color-text-primary)]">
                    {form.mtrLine} {form.station}站
                  </dd>
                </div>
                {pricing.xoQty > 0 && (<div className="flex justify-between"><dt>XO醬 × {pricing.xoQty}罐</dt><dd>{formatHKD(pricing.xoSubtotal)}</dd></div>)}
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--color-text-secondary)]">站內交收附加費</dt>
                  <dd className="shrink-0 font-medium tabular-nums text-[var(--color-text-primary)]">
                    {pricing.deliveryFee ? formatHKD(pricing.deliveryFee) : '免費 (HK$0)'}
                  </dd>
                </div>
                {pricing.requiresDeposit ? (
                  <>
                    <div className="flex justify-between gap-4 py-3">
                      <dt className="text-[var(--color-text-secondary)]">
                        訂金（25%・滿 {DEPOSIT_FREE_MAX_QTY + 1} 件適用）
                      </dt>
                      <dd className="shrink-0 font-medium tabular-nums text-[var(--color-accent-text)]">
                        {formatHKD(pricing.depositAmount)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4 py-3">
                      <dt className="text-[var(--color-text-secondary)]">面交時尾數</dt>
                      <dd className="shrink-0 font-medium tabular-nums text-[var(--color-text-primary)]">
                        {formatHKD(pricing.balanceOnPickup)}
                      </dd>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="text-[var(--color-text-secondary)]">訂金</dt>
                    <dd className="shrink-0 font-medium tabular-nums text-[var(--color-text-primary)]">
                      免訂金（{DEPOSIT_FREE_MAX_QTY} 件或以下）
                    </dd>
                  </div>
                )}
              </dl>

              <div className="mt-2 flex items-baseline justify-between border-t border-[var(--color-border-strong)] pt-4">
                <div>
                  <div className="text-sm font-bold text-[var(--color-text-primary)]">
                    訂單總額
                  </div>
                  <div className="text-[11px] text-[var(--color-text-secondary)]">
                    {pricing.requiresDeposit
                      ? `需先付 25% 訂金 ${formatHKD(pricing.depositAmount)} 確認訂單`
                      : '無需訂金・面交時全數付款'}
                  </div>
                </div>
                <div className="font-serif-tc text-2xl font-bold tabular-nums text-[var(--color-accent-text)]">
                  {formatHKD(pricing.totalAmount)}
                </div>
              </div>

              {pricing.requiresDeposit && (
                <p className="mt-3 border-l-2 border-[var(--color-accent-solid)] pl-3 text-[11px] leading-[1.6] text-[var(--color-text-secondary)]">
                  訂購 {DEPOSIT_FREE_MAX_QTY + 1} 件或以上需先付兩成五（25%）訂金，我們會於
                  WhatsApp 確認訂單時提供付款方法（PayMe／轉數快）。
                </p>
              )}

              {submitError && (
                <p
                  role="alert"
                  className="mt-4 border-l-2 border-[var(--color-accent-solid)] pl-3 text-xs font-medium text-[var(--color-accent-text)]"
                >
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-6 min-h-[48px] w-full bg-[var(--color-accent-solid)] py-3.5 text-sm font-medium tracking-wide text-[var(--color-accent-on-solid)] transition-colors duration-150 hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
              >
                {submitting ? '正在提交預約…' : '提交面交預約'}
              </button>
            </div>

            <div className="mt-5 border-t border-[var(--color-rule-subtle)] pt-4 text-xs leading-[1.6] text-[var(--color-text-secondary)]">
              <div className="font-medium text-[var(--color-text-primary)]">保存與交收提示</div>
              <p className="mt-1.5">
                純手工無添加防腐劑，取貨後請冷藏於 0–4°C 雪櫃，建議 5–7 日內煎香享用。提交預約後請留意 WhatsApp 訊息——我們會先經 WhatsApp 確認訂單屬實，訂單經確認後才正式生效。
              </p>
            </div>
          </aside>
          </div>
        </form>
      )}
    </div>
  );
}
