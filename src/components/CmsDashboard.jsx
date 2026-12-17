import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CONTACT_METHODS,
  DELIVERY_ZONES,
  HK_ISLAND_LINES,
  ORDER_STATUSES,
  PICKUP_DATES,
  PICKUP_TIME_SLOTS,
  STATUS_META,
  calculateOrderPricing,
} from '../../shared/constants.js';
import {
  buildOrderSummaryText,
  buildSellerWhatsAppUrl,
  exportOrdersToCsv,
  formatDateTime,
  formatHKD,
  formatPickupDate,
  getStatusInfo,
  getZoneShortLabel,
} from '../utils/formatters.js';

const DEFAULT_FILTERS = {
  status: 'all',
  dateFrom: '',
  dateTo: '',
  deliveryZone: 'all',
  sizeType: 'all',
  minQty: '',
  search: '',
  sortBy: 'created_desc',
};

export default function CmsDashboard() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [cmsTab, setCmsTab] = useState('sheet'); // 'sheet' | 'prep'
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [orders, setOrders] = useState([]);
  const [stats, setStats] = useState(null);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState('making in progress');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const [activeOrder, setActiveOrder] = useState(null);
  const [drawerSellerNotes, setDrawerSellerNotes] = useState('');
  const [drawerSaving, setDrawerSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editDraft, setEditDraft] = useState(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newOrderForm, setNewOrderForm] = useState({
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
    sellerNotes: '',
    status: 'making in progress',
  });
  const [createError, setCreateError] = useState('');

  const lastFocusedRef = useRef(null);
  const drawerCloseBtnRef = useRef(null);
  const createCloseBtnRef = useRef(null);
  const passcodeInputRef = useRef(null);

  useEffect(() => {
    fetch('/api/admin/me')
      .then((r) => r.json())
      .then((data) => {
        setAuthenticated(Boolean(data.authenticated));
        setAuthChecked(true);
      })
      .catch(() => setAuthChecked(true));
  }, []);

  const fetchOrders = useCallback(async () => {
    if (!authenticated) return;
    setLoadingOrders(true);
    try {
      const params = new URLSearchParams();
      if (filters.status && filters.status !== 'all') params.set('status', filters.status);
      if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) params.set('dateTo', filters.dateTo);
      if (filters.deliveryZone && filters.deliveryZone !== 'all') {
        params.set('deliveryZone', filters.deliveryZone);
      }
      if (filters.sizeType && filters.sizeType !== 'all') params.set('sizeType', filters.sizeType);
      if (filters.minQty) params.set('minQty', filters.minQty);
      if (filters.search.trim()) params.set('search', filters.search.trim());
      if (filters.sortBy) params.set('sortBy', filters.sortBy);

      const res = await fetch(`/api/admin/orders?${params.toString()}`);
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      setOrders(data.orders || []);
      setStats(data.stats || null);
      setSelectedIds([]);
    } finally {
      setLoadingOrders(false);
    }
  }, [authenticated, filters]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // Escape key & focus restoration for dialogs/drawers
  useEffect(() => {
    if (!activeOrder && !showCreateModal) return;

    if (activeOrder) {
      requestAnimationFrame(() => drawerCloseBtnRef.current?.focus());
    } else if (showCreateModal) {
      requestAnimationFrame(() => createCloseBtnRef.current?.focus());
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (activeOrder) closeOrderDrawer();
        if (showCreateModal) closeCreateModal();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeOrder, showCreateModal]);

  const filteredSummary = useMemo(() => {
    return orders.reduce(
      (acc, o) => {
        acc.count += 1;
        acc.largeQty += o.largeQty;
        acc.smallQty += o.smallQty;
        acc.totalQty += o.totalQty;
        acc.totalAmount += o.totalAmount;
        return acc;
      },
      { count: 0, largeQty: 0, smallQty: 0, totalQty: 0, totalAmount: 0 }
    );
  }, [orders]);

  function announce(msg) {
    setLiveAnnouncement(msg);
  }

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || '通行密碼不正確，請重新輸入。');
        passcodeInputRef.current?.focus();
        return;
      }
      setAuthenticated(true);
      setPasscode('');
    } catch {
      setAuthError('未能連接伺服器，請檢查網絡連線後再試。');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/admin/logout', { method: 'POST' });
    setAuthenticated(false);
    setOrders([]);
    setStats(null);
    setActiveOrder(null);
  }

  function openOrderDrawer(order) {
    lastFocusedRef.current = document.activeElement;
    setActiveOrder(order);
    setDrawerSellerNotes(order.sellerNotes || '');
    setConfirmingDelete(false);
    setEditMode(false);
    setEditDraft({
      largeQty: order.largeQty,
      smallQty: order.smallQty,
      xoQty: order.xoQty,
      pickupDate: order.pickupDate,
      timeSlot: order.timeSlot,
      deliveryZone: order.deliveryZone,
      mtrLine: order.mtrLine,
      station: order.station,
      notes: order.notes || '',
    });
  }

  function closeOrderDrawer() {
    setActiveOrder(null);
    setConfirmingDelete(false);
    requestAnimationFrame(() => lastFocusedRef.current?.focus?.());
  }

  function openCreateModal() {
    lastFocusedRef.current = document.activeElement;
    setShowCreateModal(true);
  }

  function closeCreateModal() {
    setShowCreateModal(false);
    requestAnimationFrame(() => lastFocusedRef.current?.focus?.());
  }

  async function updateOrderPatch(orderId, payload, successMsg = '已更新訂單資料') {
    setDrawerSaving(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return;
      const data = await res.json();
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
      if (data.stats) setStats(data.stats);
      if (activeOrder?.id === orderId) {
        setActiveOrder(data.order);
        setDrawerSellerNotes(data.order.sellerNotes || '');
      }
      announce(successMsg);
      fetchOrders();
    } finally {
      setDrawerSaving(false);
    }
  }

  async function handleBulkApply() {
    if (selectedIds.length === 0) return;
    await fetch('/api/admin/orders/bulk-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedIds, status: bulkStatus }),
    });
    announce(`已批次更新 ${selectedIds.length} 筆訂單狀態。`);
    fetchOrders();
  }

  async function handleDeleteOrder(orderId) {
    const res = await fetch(`/api/admin/orders/${orderId}`, { method: 'DELETE' });
    if (res.ok) {
      closeOrderDrawer();
      announce('已永久刪除訂單。');
      fetchOrders();
    }
  }

  async function handleCreateManualOrder(e) {
    e.preventDefault();
    setCreateError('');
    const res = await fetch('/api/admin/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newOrderForm),
    });
    const data = await res.json();
    if (!res.ok) {
      const firstFieldErr = data.errors ? Object.values(data.errors)[0] : '';
      setCreateError(firstFieldErr || data.error || '未能新增訂單，請檢查輸入資料。');
      return;
    }
    closeCreateModal();
    setNewOrderForm({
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
      sellerNotes: '',
      status: 'making in progress',
    });
    announce(`已新增訂單 ${data.order.orderCode}。`);
    fetchOrders();
  }

  function toggleSelectAll(checked) {
    if (checked) {
      setSelectedIds(orders.map((o) => o.id));
    } else {
      setSelectedIds([]);
    }
  }

  function toggleSelectOne(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  if (!authChecked) {
    return (
      <div className="mx-auto max-w-[1400px] px-5 py-16 text-sm text-[var(--color-text-secondary)] sm:px-8">
        正在驗證管理員狀態…
      </div>
    );
  }

  /* Passcode Lock Screen — Asymmetric Editorial Gate */
  if (!authenticated) {
    return (
      <div className="mx-auto max-w-[1400px] px-5 py-14 sm:px-8 lg:py-20">
        <div className="grid gap-12 border-t border-b border-[var(--color-border-strong)] py-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <div className="text-xs font-medium tracking-[0.18em] text-[var(--color-accent-text)]">
              賣家專用後台 ACCESS
            </div>
            <h1 className="font-serif-tc mt-3 text-4xl font-bold leading-[1.15] text-[var(--color-text-primary)] sm:text-5xl">
              訂單管理系統 CMS
            </h1>
            <p className="mt-4 max-w-[55ch] text-sm leading-[1.6] text-[var(--color-text-secondary)]">
              無需帳號登入。輸入賣家專屬通行密碼，即可查閱全部橫向訂單總表、更改製作與交收進度、統計已賺取及待收款項，並規劃每日備貨量。
            </p>
          </div>

          <form
            onSubmit={handleLogin}
            noValidate
            className="flex flex-col justify-center space-y-5 lg:col-span-5 lg:col-start-8"
          >
            <div>
              <label
                htmlFor="cms-passcode"
                className="block text-xs font-medium tracking-wide text-[var(--color-text-secondary)]"
              >
                賣家通行密碼
              </label>
              <div className="mt-2 flex border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]">
                <input
                  id="cms-passcode"
                  ref={passcodeInputRef}
                  type={showPasscode ? 'text' : 'password'}
                  name="passcode"
                  autoComplete="current-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="輸入通行密碼"
                  aria-invalid={Boolean(authError)}
                  aria-describedby={authError ? 'cms-auth-error' : undefined}
                  autoFocus
                  className="min-h-[44px] w-full bg-transparent px-4 py-3 text-base text-[var(--color-text-primary)] sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  aria-pressed={showPasscode}
                  className="shrink-0 border-l border-[var(--color-border-control)] px-4 text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                >
                  {showPasscode ? '隱藏密碼' : '顯示密碼'}
                </button>
              </div>
            </div>

            {authError && (
              <p
                id="cms-auth-error"
                role="alert"
                className="border-l-2 border-[var(--color-accent-solid)] pl-3 text-xs font-medium text-[var(--color-accent-text)]"
              >
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="min-h-[44px] bg-[var(--color-accent-solid)] px-6 py-3.5 text-sm font-medium text-[var(--color-accent-on-solid)] transition-colors duration-150 hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
            >
              {authLoading ? '正在驗證…' : '解鎖管理後台'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-8 sm:px-8">
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Header & Action Bar */}
      <div className="flex flex-col justify-between gap-5 border-b border-[var(--color-border-strong)] pb-6 lg:flex-row lg:items-end">
        <div className="min-w-0">
          <div className="text-xs font-medium tracking-[0.16em] text-[var(--color-accent-text)]">
            賣家管理總帳 CMS
          </div>
          <h1 className="font-serif-tc mt-1.5 text-3xl font-bold leading-[1.2] text-[var(--color-text-primary)]">
            訂單試算表與交收排期
          </h1>
          <div className="mt-4 flex flex-wrap gap-6 text-sm">
            <button
              type="button"
              onClick={() => setCmsTab('sheet')}
              aria-pressed={cmsTab === 'sheet'}
              className={`min-h-[36px] border-b-2 pb-1 font-medium transition-colors duration-150 ${
                cmsTab === 'sheet'
                  ? 'border-[var(--color-accent-solid)] text-[var(--color-text-primary)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              訂單總表（橫向試算表）
            </button>
            <button
              type="button"
              onClick={() => setCmsTab('prep')}
              aria-pressed={cmsTab === 'prep'}
              className={`min-h-[36px] border-b-2 pb-1 font-medium transition-colors duration-150 ${
                cmsTab === 'prep'
                  ? 'border-[var(--color-accent-solid)] text-[var(--color-text-primary)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              每日備貨及交收排期表
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[40px] border border-[var(--color-border-strong)] bg-[var(--color-border-strong)] px-4 py-2 font-medium text-[var(--color-bg-surface)] transition-opacity duration-150 hover:opacity-85"
          >
            ＋ 新增訂單
          </button>
          <button
            type="button"
            onClick={fetchOrders}
            className="min-h-[40px] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3.5 py-2 font-medium text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]"
          >
            {loadingOrders ? '正在更新…' : '重新整理'}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[40px] border border-[var(--color-border-control)] bg-transparent px-3.5 py-2 font-medium text-[var(--color-text-secondary)] hover:border-[var(--color-accent-solid)] hover:text-[var(--color-accent-text)]"
          >
            登出後台
          </button>
        </div>
      </div>

      {/* Asymmetric Financial & Quantity Ledger */}
      {stats && (
        <section className="grid border-b border-[var(--color-border-strong)] py-6 lg:grid-cols-12">
          <div className="grid gap-6 sm:grid-cols-2 lg:col-span-6 lg:pr-8">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--color-text-secondary)]">
                已賺取總金額（已完成 Finished）
              </div>
              <div className="font-serif-tc mt-2 text-3xl font-bold tabular-nums text-[var(--color-accent-text)] sm:text-4xl">
                {formatHKD(stats.finished.totalEarned)}
              </div>
              <div className="mt-1.5 text-xs tabular-nums text-[var(--color-text-secondary)]">
                已完成訂單 {stats.finished.count} 筆・共 {stats.finished.totalQty} 件
              </div>
            </div>

            <div className="min-w-0 border-t border-[var(--color-rule-subtle)] pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
              <div className="text-xs font-medium text-[var(--color-text-secondary)]">
                待收款金額（製作中 ＋ 待交收）
              </div>
              <div className="font-serif-tc mt-2 text-3xl font-bold tabular-nums text-[var(--color-text-primary)] sm:text-4xl">
                {formatHKD(stats.pending.totalPending)}
              </div>
              <div className="mt-1.5 text-xs tabular-nums text-[var(--color-text-secondary)]">
                進行中 {stats.pending.count} 筆（{stats.pending.totalQty} 件）
                {stats.notRead.count > 0 && (
                  <span className="ml-1.5 text-[var(--color-accent-text)]">
                    · 另未讀 {formatHKD(stats.notRead.totalPotential)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-6 border-t border-[var(--color-rule-subtle)] pt-5 lg:col-span-6 lg:mt-0 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--color-rule-subtle)] text-[var(--color-text-secondary)]">
                  <th className="pb-2 font-medium">銷售數量統計（大小分開）</th>
                  <th className="pb-2 text-right font-medium">大底 (2.8斤)</th>
                  <th className="pb-2 text-right font-medium">小底 (1.4斤)</th>
                  <th className="pb-2 text-right font-medium">總件數</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-rule-subtle)] tabular-nums">
                <tr>
                  <td className="py-2.5 font-medium text-[var(--color-text-primary)]">
                    已完成紀錄 (Finished)
                  </td>
                  <td className="py-2.5 text-right font-bold text-[var(--color-text-primary)]">
                    {stats.finished.largeQty} 底
                  </td>
                  <td className="py-2.5 text-right font-bold text-[var(--color-text-primary)]">
                    {stats.finished.smallQty} 底
                  </td>
                  <td className="py-2.5 text-right font-bold text-[var(--color-accent-text)]">
                    {stats.finished.totalQty} 件
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 font-medium text-[var(--color-text-primary)]">
                    總已售出（製作中＋待交收＋已完成）
                  </td>
                  <td className="py-2.5 text-right font-bold text-[var(--color-text-primary)]">
                    {stats.confirmedAndFinished.largeQty} 底
                  </td>
                  <td className="py-2.5 text-right font-bold text-[var(--color-text-primary)]">
                    {stats.confirmedAndFinished.smallQty} 底
                  </td>
                  <td className="py-2.5 text-right font-bold text-[var(--color-text-primary)]">
                    {stats.confirmedAndFinished.totalQty} 件
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Status Text Filter Strip */}
      {stats && (
        <div
          role="navigation"
          aria-label="快速依狀態篩選"
          className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-[var(--color-rule-subtle)] py-3 text-xs"
        >
          <button
            type="button"
            aria-pressed={filters.status === 'all'}
            onClick={() => {
              setCmsTab('sheet');
              setFilters((f) => ({ ...f, status: 'all' }));
            }}
            className={`min-h-[32px] pb-0.5 font-medium transition-colors duration-150 ${
              filters.status === 'all'
                ? 'border-b-2 border-[var(--color-accent-solid)] text-[var(--color-text-primary)]'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            全部 ({stats.totalOrders})
          </button>
          {ORDER_STATUSES.map((st) => {
            const info = getStatusInfo(st);
            const active = filters.status === st;
            return (
              <button
                key={st}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setCmsTab('sheet');
                  setFilters((f) => ({ ...f, status: active ? 'all' : st }));
                }}
                className={`min-h-[32px] pb-0.5 font-medium tabular-nums transition-colors duration-150 ${
                  active
                    ? 'border-b-2 border-[var(--color-accent-solid)] text-[var(--color-text-primary)]'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {info.symbol} {info.zhLabel} ({st})：{stats.statusCounts[st] || 0}
              </button>
            );
          })}
        </div>
      )}

      {/* TAB 1: Horizontal Spreadsheet Table */}
      {cmsTab === 'sheet' && (
        <>
          {/* Flat Hairline Multi-Condition Filter Toolbar */}
          <section className="border-b border-[var(--color-rule-subtle)] py-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
              <div className="xl:col-span-2">
                <label
                  htmlFor="filter-search"
                  className="block text-[11px] font-medium text-[var(--color-text-secondary)]"
                >
                  搜尋（編號 / 姓名 / 電話 / 港鐵站 / 備註）
                </label>
                <input
                  id="filter-search"
                  type="search"
                  value={filters.search}
                  onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                  placeholder="陳太 / 91234567 / 西灣河…"
                  className="mt-1 min-h-[36px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-base text-[var(--color-text-primary)] sm:text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="filter-status"
                  className="block text-[11px] font-medium text-[var(--color-text-secondary)]"
                >
                  狀態篩選
                </label>
                <select
                  id="filter-status"
                  value={filters.status}
                  onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                  className="mt-1 min-h-[36px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-base text-[var(--color-text-primary)] sm:text-xs"
                >
                  <option value="all">全部狀態</option>
                  {ORDER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {STATUS_META[st].zhLabel} ({st})
                    </option>
                  ))}
                  <option value="making in progress,to be delivered">進行中 (製作中+待交收)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-date-from"
                  className="block text-[11px] font-medium text-[var(--color-text-secondary)]"
                >
                  交收日期由
                </label>
                <select
                  id="filter-date-from"
                  value={filters.dateFrom}
                  onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
                  className="mt-1 min-h-[36px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-base text-[var(--color-text-primary)] sm:text-xs"
                >
                  <option value="">不限</option>
                  {PICKUP_DATES.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-date-to"
                  className="block text-[11px] font-medium text-[var(--color-text-secondary)]"
                >
                  交收日期至
                </label>
                <select
                  id="filter-date-to"
                  value={filters.dateTo}
                  onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
                  className="mt-1 min-h-[36px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-base text-[var(--color-text-primary)] sm:text-xs"
                >
                  <option value="">不限</option>
                  {PICKUP_DATES.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-zone"
                  className="block text-[11px] font-medium text-[var(--color-text-secondary)]"
                >
                  面交地區
                </label>
                <select
                  id="filter-zone"
                  value={filters.deliveryZone}
                  onChange={(e) => setFilters((f) => ({ ...f, deliveryZone: e.target.value }))}
                  className="mt-1 min-h-[36px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-base text-[var(--color-text-primary)] sm:text-xs"
                >
                  <option value="all">全部地區</option>
                  {Object.values(DELIVERY_ZONES).map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.shortLabel} ({z.fee > 0 ? `+HK$${z.fee}` : '免費'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-size-type"
                  className="block text-[11px] font-medium text-[var(--color-text-secondary)]"
                >
                  規格 / 排序
                </label>
                <div className="mt-1 flex gap-1.5">
                  <select
                    id="filter-size-type"
                    aria-label="規格篩選"
                    value={filters.sizeType}
                    onChange={(e) => setFilters((f) => ({ ...f, sizeType: e.target.value }))}
                    className="min-h-[36px] w-1/2 border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2 py-1.5 text-base text-[var(--color-text-primary)] sm:text-xs"
                  >
                    <option value="all">全規格</option>
                    <option value="has_large">含大底</option>
                    <option value="has_small">含小底</option>
                    <option value="both">大小都有</option>
                    <option value="large_only">只買大</option>
                    <option value="small_only">只買小</option>
                  </select>
                  <select
                    id="filter-sort"
                    aria-label="排序方式"
                    value={filters.sortBy}
                    onChange={(e) => setFilters((f) => ({ ...f, sortBy: e.target.value }))}
                    className="min-h-[36px] w-1/2 border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2 py-1.5 text-base text-[var(--color-text-primary)] sm:text-xs"
                  >
                    <option value="created_desc">最新下單</option>
                    <option value="pickup_asc">交收日近→遠</option>
                    <option value="pickup_desc">交收日遠→近</option>
                    <option value="amount_desc">金額高→低</option>
                    <option value="qty_desc">底數高→低</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums text-[var(--color-text-secondary)]">
                <span>
                  顯示 <strong className="text-[var(--color-text-primary)]">{filteredSummary.count}</strong> 筆
                </span>
                <span>
                  大底 <strong className="text-[var(--color-text-primary)]">{filteredSummary.largeQty}</strong>
                </span>
                <span>
                  小底 <strong className="text-[var(--color-text-primary)]">{filteredSummary.smallQty}</strong>
                </span>
                <span>
                  共 <strong className="text-[var(--color-text-primary)]">{filteredSummary.totalQty}</strong> 件
                </span>
                <span>
                  小計{' '}
                  <strong className="text-[var(--color-accent-text)]">
                    {formatHKD(filteredSummary.totalAmount)}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                {selectedIds.length > 0 && (
                  <div className="flex items-center gap-2 border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-2.5 py-1">
                    <span className="font-medium text-[var(--color-text-primary)]">
                      已選 {selectedIds.length} 筆
                    </span>
                    <select
                      aria-label="批次設定訂單狀態"
                      value={bulkStatus}
                      onChange={(e) => setBulkStatus(e.target.value)}
                      className="min-h-[30px] border border-[var(--color-border-control)] bg-transparent px-1.5 py-0.5 text-xs"
                    >
                      {ORDER_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {STATUS_META[st].zhLabel}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleBulkApply}
                      className="min-h-[30px] bg-[var(--color-accent-solid)] px-3 py-1 font-medium text-[var(--color-accent-on-solid)]"
                    >
                      套用狀態
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_FILTERS)}
                  className="editorial-link min-h-[32px] text-[var(--color-text-secondary)] underline hover:text-[var(--color-text-primary)]"
                >
                  重設篩選條件
                </button>
                <button
                  type="button"
                  onClick={() => exportOrdersToCsv(orders)}
                  disabled={orders.length === 0}
                  className="min-h-[36px] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-3 py-1 font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-border-strong)] hover:text-[var(--color-bg-surface)] disabled:opacity-40"
                >
                  匯出 CSV
                </button>
              </div>
            </div>
          </section>

          {/* Horizontal Spreadsheet Table */}
          <section className="mt-4 border-t border-b border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]">
            {orders.length === 0 ? (
              <div className="px-6 py-16 text-left">
                <p className="font-serif-tc text-lg font-bold text-[var(--color-text-primary)]">
                  {stats?.totalOrders === 0 ? '尚無顧客訂單' : '找不到符合篩選條件的訂單'}
                </p>
                <p className="mt-1.5 text-xs leading-[1.6] text-[var(--color-text-secondary)]">
                  {stats?.totalOrders === 0
                    ? '顧客於前台提交預約後會即時顯示於此試算表。你可以手動補錄訂單。'
                    : '目前的搜尋或篩選條件沒有相符結果，重設篩選條件即可顯示全部訂單。'}
                </p>
                {stats?.totalOrders === 0 ? (
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={openCreateModal}
                      className="min-h-[40px] bg-[var(--color-accent-solid)] px-4 py-2 text-xs font-medium text-[var(--color-accent-on-solid)] hover:bg-[var(--color-accent-hover)]"
                    >
                      新增訂單
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_FILTERS)}
                    className="mt-4 min-h-[36px] border border-[var(--color-border-strong)] px-4 py-1.5 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]"
                  >
                    清除篩選條件
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1360px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border-strong)] bg-[var(--color-bg-canvas)] text-[11px] font-medium tracking-wide text-[var(--color-text-secondary)]">
                      <th className="w-10 px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.length === orders.length && orders.length > 0}
                          onChange={(e) => toggleSelectAll(e.target.checked)}
                          aria-label="全選目前顯示的所有訂單"
                          className="h-4 w-4 accent-[var(--color-accent-solid)]"
                        />
                      </th>
                      <th className="whitespace-nowrap px-3 py-3">訂單編號（點擊檢視）</th>
                      <th className="whitespace-nowrap px-3 py-3">狀態（可切換）</th>
                      <th className="whitespace-nowrap px-3 py-3">顧客姓名</th>
                      <th className="whitespace-nowrap px-3 py-3">手提電話</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">大(2.8斤)</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">小(1.4斤)</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">總件數</th>
                      <th className="whitespace-nowrap px-3 py-3">交收日期</th>
                      <th className="whitespace-nowrap px-3 py-3">交收時段</th>
                      <th className="whitespace-nowrap px-3 py-3">面交分類</th>
                      <th className="whitespace-nowrap px-3 py-3">港鐵站</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">附加費</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">總金額</th>
                      <th className="min-w-[180px] px-3 py-3">顧客備註</th>
                      <th className="min-w-[140px] px-3 py-3">賣家備註</th>
                      <th className="whitespace-nowrap px-3 py-3">下單時間</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-rule-subtle)] tabular-nums">
                    {orders.map((order) => {
                      const stInfo = getStatusInfo(order.status);
                      const isSelected = selectedIds.includes(order.id);
                      return (
                        <tr
                          key={order.id}
                          onClick={() => openOrderDrawer(order)}
                          className={`cursor-pointer transition-colors duration-150 hover:bg-[var(--color-bg-hover)] ${
                            isSelected ? 'bg-[var(--color-bg-hover)]' : ''
                          }`}
                        >
                          <td
                            className="px-3 py-3 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectOne(order.id)}
                              aria-label={`選取訂單 ${order.orderCode}`}
                              className="h-4 w-4 accent-[var(--color-accent-solid)]"
                            />
                          </td>
                          <td
                            className="whitespace-nowrap px-3 py-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => openOrderDrawer(order)}
                              className="editorial-link font-mono font-bold text-[var(--color-accent-text)] underline hover:opacity-75"
                            >
                              <bdi>{order.orderCode}</bdi>
                            </button>
                          </td>
                          <td
                            className="whitespace-nowrap px-3 py-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <select
                              value={order.status}
                              onChange={(e) =>
                                updateOrderPatch(
                                  order.id,
                                  { status: e.target.value },
                                  `已將 ${order.orderCode} 狀態更新為 ${
                                    STATUS_META[e.target.value].zhLabel
                                  }`
                                )
                              }
                              aria-label={`更改訂單 ${order.orderCode} 狀態`}
                              className={`min-h-[30px] border px-2 py-1 text-[11px] font-medium ${stInfo.tagClass}`}
                            >
                              {ORDER_STATUSES.map((st) => (
                                <option
                                  key={st}
                                  value={st}
                                  className="bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]"
                                >
                                  {getStatusInfo(st).symbol} {STATUS_META[st].zhLabel} ({st})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 font-medium text-[var(--color-text-primary)]">
                            {order.customerName}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 font-mono text-[var(--color-text-primary)]">
                            <bdi>{order.phone}</bdi>
                            <span className="ml-1 font-sans text-[10px] text-[var(--color-text-secondary)]">
                              {order.contactMethod}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-[var(--color-text-primary)]">
                            {order.largeQty > 0 ? (
                              order.largeQty
                            ) : (
                              <span className="text-[var(--color-rule-subtle)]">0</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-[var(--color-text-primary)]">
                            {order.smallQty > 0 ? (
                              order.smallQty
                            ) : (
                              <span className="text-[var(--color-rule-subtle)]">0</span>
                            )}
                          {order.xoQty > 0 && <span className="block whitespace-nowrap">XO醬 {order.xoQty} 罐</span>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-[var(--color-text-primary)]">
                            {order.totalQty}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-[var(--color-text-primary)]">
                            {formatPickupDate(order.pickupDate)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-[var(--color-text-secondary)]">
                            {order.timeSlot}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-[var(--color-text-secondary)]">
                            {getZoneShortLabel(order.deliveryZone)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 font-medium text-[var(--color-text-primary)]">
                            {order.mtrLine}・{order.station}站
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right text-[var(--color-text-secondary)]">
                            {order.deliveryFee > 0 ? formatHKD(order.deliveryFee) : '免費'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-[var(--color-accent-text)]">
                            {formatHKD(order.totalAmount)}
                          </td>
                          <td
                            className="max-w-[220px] truncate px-3 py-3 text-[var(--color-text-secondary)]"
                            title={order.notes}
                          >
                            {order.notes || <span className="text-[var(--color-rule-subtle)]">—</span>}
                          </td>
                          <td
                            className="max-w-[180px] truncate px-3 py-3 text-[var(--color-text-primary)]"
                            title={order.sellerNotes}
                          >
                            {order.sellerNotes || (
                              <span className="text-[var(--color-rule-subtle)]">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-[var(--color-text-secondary)]">
                            {formatDateTime(order.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 2: Daily Production & Meetup Prep Schedule */}
      {cmsTab === 'prep' && stats && (
        <section className="mt-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-serif-tc text-xl font-bold text-[var(--color-text-primary)]">
              每日備貨及交收排期表（未讀＋製作中＋待交收）
            </h2>
            <span className="text-xs text-[var(--color-text-secondary)]">
              點擊交收日期即可跳轉篩選該日訂單明細
            </span>
          </div>

          <div className="border-t border-b border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]">
            {stats.dailyPrep.length === 0 ? (
              <div className="px-6 py-12 text-sm text-[var(--color-text-secondary)]">
                目前沒有未完成的有效訂單。
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border-strong)] bg-[var(--color-bg-canvas)] text-[11px] font-medium text-[var(--color-text-secondary)]">
                      <th className="px-4 py-3">交收日期</th>
                      <th className="px-4 py-3 text-right">訂單數</th>
                      <th className="px-4 py-3 text-right">大底 (2.8斤)</th>
                      <th className="px-4 py-3 text-right">小底 (1.4斤)</th>
                      <th className="px-4 py-3 text-right">合計底數</th>
                      <th className="px-4 py-3">狀態分佈</th>
                      <th className="px-4 py-3">港鐵面交站點</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-rule-subtle)] tabular-nums">
                    {stats.dailyPrep.map((day) => (
                      <tr
                        key={day.pickupDate}
                        onClick={() => {
                          setFilters({
                            ...DEFAULT_FILTERS,
                            dateFrom: day.pickupDate,
                            dateTo: day.pickupDate,
                          });
                          setCmsTab('sheet');
                        }}
                        className="cursor-pointer transition-colors duration-150 hover:bg-[var(--color-bg-hover)]"
                      >
                        <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              setFilters({
                                ...DEFAULT_FILTERS,
                                dateFrom: day.pickupDate,
                                dateTo: day.pickupDate,
                              });
                              setCmsTab('sheet');
                            }}
                            className="editorial-link font-bold text-[var(--color-accent-text)] underline hover:opacity-75"
                          >
                            {formatPickupDate(day.pickupDate)}
                          </button>
                        </td>
                        <td className="px-4 py-3.5 text-right">{day.orderCount} 單</td>
                        <td className="px-4 py-3.5 text-right font-bold text-[var(--color-accent-text)]">
                          {day.largeQty} 底
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-[var(--color-text-primary)]">
                          {day.smallQty} 底
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-[var(--color-text-primary)]">
                          {day.totalQty} 件
                        </td>
                        <td className="px-4 py-3.5 text-[var(--color-text-secondary)]">
                          {[
                            day.notReadCount > 0 ? `未讀 ${day.notReadCount}` : '',
                            day.makingCount > 0 ? `製作中 ${day.makingCount}` : '',
                            day.deliverCount > 0 ? `待交收 ${day.deliverCount}` : '',
                          ]
                            .filter(Boolean)
                            .join('・')}
                        </td>
                        <td className="px-4 py-3.5 text-[var(--color-text-primary)]">
                          {Object.entries(day.stations)
                            .map(([st, cnt]) => `${st}站(${cnt})`)
                            .join('、')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Sharp Editorial Side Detail Ledger Drawer */}
      {activeOrder && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#1A1816]/45"
          onClick={closeOrderDrawer}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-order-title"
            className="overscroll-contain-panel flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] p-6 sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[var(--color-border-strong)] pb-4">
              <div className="min-w-0">
                <div className="font-mono text-xs font-bold text-[var(--color-accent-text)]">
                  <bdi>{activeOrder.orderCode}</bdi>
                </div>
                <h2
                  id="drawer-order-title"
                  className="font-serif-tc mt-1 text-2xl font-bold text-[var(--color-text-primary)]"
                >
                  {activeOrder.customerName} 面交訂單明細
                </h2>
              </div>
              <button
                ref={drawerCloseBtnRef}
                type="button"
                aria-label="關閉訂單明細"
                onClick={closeOrderDrawer}
                className="min-h-[36px] shrink-0 border border-[var(--color-border-control)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-text-primary)]"
              >
                關閉 ×
              </button>
            </div>

            {/* Status Switcher */}
            <fieldset className="mt-5">
              <legend className="block text-xs font-medium text-[var(--color-text-secondary)]">
                更改訂單狀態
              </legend>
              <div className="mt-2 grid grid-cols-2 border-l border-t border-[var(--color-border-control)] sm:grid-cols-3">
                {ORDER_STATUSES.map((st) => {
                  const info = getStatusInfo(st);
                  const active = activeOrder.status === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      aria-pressed={active}
                      disabled={drawerSaving}
                      onClick={() =>
                        updateOrderPatch(
                          activeOrder.id,
                          { status: st },
                          `已將狀態更改為 ${info.zhLabel}`
                        )
                      }
                      className={`min-h-[44px] border-b border-r border-[var(--color-border-control)] px-2.5 py-2 text-left text-xs transition-colors duration-150 ${
                        active
                          ? 'bg-[var(--color-border-strong)] font-bold text-[var(--color-bg-surface)]'
                          : 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]'
                      }`}
                    >
                      <div>
                        {info.symbol} {info.zhLabel}
                      </div>
                      <div
                        className={`text-[10px] ${
                          active
                            ? 'text-[var(--color-rule-subtle)]'
                            : 'text-[var(--color-text-secondary)]'
                        }`}
                      >
                        {st}
                      </div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* Customer & Meetup Ledger */}
            <div className="mt-6 border-t border-b border-[var(--color-border-strong)] py-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-rule-subtle)] pb-3">
                <div>
                  <div className="text-xs text-[var(--color-text-secondary)]">
                    聯絡電話（{activeOrder.contactMethod}）
                  </div>
                  <div className="font-mono text-base font-bold text-[var(--color-text-primary)]">
                    <bdi>{activeOrder.phone}</bdi>
                  </div>
                </div>
                <a
                  href={buildSellerWhatsAppUrl(activeOrder)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[38px] items-center border border-[var(--color-border-strong)] bg-[var(--color-border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--color-bg-surface)] hover:opacity-85"
                >
                  WhatsApp 聯絡顧客 →
                </a>
              </div>

              {!editMode ? (
                <dl className="divide-y divide-[var(--color-rule-subtle)] text-xs">
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="shrink-0 text-[var(--color-text-secondary)]">交收日期與時段</dt>
                    <dd className="text-right font-bold text-[var(--color-text-primary)]">
                      {formatPickupDate(activeOrder.pickupDate)}・{activeOrder.timeSlot}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="shrink-0 text-[var(--color-text-secondary)]">面交地點</dt>
                    <dd className="text-right font-bold text-[var(--color-text-primary)]">
                      {getZoneShortLabel(activeOrder.deliveryZone)} — {activeOrder.mtrLine}{' '}
                      {activeOrder.station}站
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5 tabular-nums">
                    <dt className="text-[var(--color-text-secondary)]">大底蘿蔔糕（2.8斤）</dt>
                    <dd className="font-medium text-[var(--color-text-primary)]">
                      {activeOrder.largeQty} 底（{formatHKD(activeOrder.largeSubtotal)}）
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5 tabular-nums">
                    <dt className="text-[var(--color-text-secondary)]">小底蘿蔔糕（1.4斤）</dt>
                    <dd className="font-medium text-[var(--color-text-primary)]">
                      {activeOrder.smallQty} 底（{formatHKD(activeOrder.smallSubtotal)}）
                    </dd>
                  </div>
                  <div className="flex justify-between"><dt>XO醬</dt><dd>{activeOrder.xoQty} 罐（{formatHKD(activeOrder.xoSubtotal)}）</dd></div>
                  <div className="flex justify-between gap-4 py-2.5 tabular-nums">
                    <dt className="text-[var(--color-text-secondary)]">面交附加費</dt>
                    <dd className="font-medium text-[var(--color-text-primary)]">
                      {activeOrder.deliveryFee > 0
                        ? `+${formatHKD(activeOrder.deliveryFee)}`
                        : '免費 (HK$0)'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5 tabular-nums">
                    <dt className="text-[var(--color-text-secondary)]">訂金（25%）</dt>
                    <dd className="font-medium text-[var(--color-text-primary)]">
                      {activeOrder.requiresDeposit
                        ? `${formatHKD(activeOrder.depositAmount)}（面交尾數 ${formatHKD(activeOrder.balanceOnPickup)}）`
                        : '免訂金（7 件或以下）'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 py-3">
                    <dt className="font-bold text-[var(--color-text-primary)]">
                      應收總金額（面交付款）
                    </dt>
                    <dd className="font-serif-tc text-lg font-bold tabular-nums text-[var(--color-accent-text)]">
                      {formatHKD(activeOrder.totalAmount)}
                    </dd>
                  </div>
                  <div className="py-2.5">
                    <dt className="text-[var(--color-text-secondary)]">顧客備註</dt>
                    <dd className="mt-1 text-[var(--color-text-primary)]">
                      {activeOrder.notes || '—'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <div className="mt-3 space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="edit-large-qty" className="block text-[var(--color-text-secondary)]">
                        大底數量
                      </label>
                      <input
                        id="edit-large-qty"
                        type="number"
                        min="0"
                        value={editDraft.largeQty}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            largeQty: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                          }))
                        }
                        className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-base sm:text-xs"
                      />
                    </div>
                    <label className="block">XO醬（HK$80／罐）<input className="block w-full border p-2" type="number" min="0" max="500" value={editDraft.xoQty} onChange={(e) => setEditDraft((prev) => ({ ...prev, xoQty: Number(e.target.value) }))} /></label>
                <div>
                      <label htmlFor="edit-small-qty" className="block text-[var(--color-text-secondary)]">
                        小底數量
                      </label>
                      <input
                        id="edit-small-qty"
                        type="number"
                        min="0"
                        value={editDraft.smallQty}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            smallQty: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                          }))
                        }
                        className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-base sm:text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-pickup-date" className="block text-[var(--color-text-secondary)]">
                        交收日期
                      </label>
                      <select
                        id="edit-pickup-date"
                        value={editDraft.pickupDate}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, pickupDate: e.target.value }))
                        }
                        className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2 py-1.5 text-base sm:text-xs"
                      >
                        {PICKUP_DATES.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-time-slot" className="block text-[var(--color-text-secondary)]">
                        交收時段
                      </label>
                      <select
                        id="edit-time-slot"
                        value={editDraft.timeSlot}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, timeSlot: e.target.value }))
                        }
                        className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2 py-1.5 text-base sm:text-xs"
                      >
                        {PICKUP_TIME_SLOTS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <label className="block">交收範圍
                    <select className="ml-2 border p-2" value={editDraft.deliveryZone} onChange={(e) => {
                      const deliveryZone = e.target.value;
                      setEditDraft((prev) => ({ ...prev, deliveryZone, mtrLine: deliveryZone === 'hk_island' ? '港島綫' : '', station: deliveryZone === 'hk_island' ? '西灣河' : '' }));
                    }}>
                      <option value="hk_island">港島區（免費）</option>
                      <option value="outside_island" disabled={editDraft.xoQty < 8}>港島綫以外（每單 HK$50）</option>
                    </select>
                  </label>
                  {editDraft.deliveryZone === 'outside_island' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <label>港鐵路綫<input className="block w-full border p-2" maxLength={30} value={editDraft.mtrLine} onChange={(e) => setEditDraft((prev) => ({ ...prev, mtrLine: e.target.value }))} /></label>
                      <label>港鐵站<input className="block w-full border p-2" maxLength={30} value={editDraft.station} onChange={(e) => setEditDraft((prev) => ({ ...prev, station: e.target.value }))} /></label>
                    </div>
                  ) : (
                  <div>
                    <label htmlFor="edit-mtr-line" className="block text-[var(--color-text-secondary)]">
                      面交路綫及車站（只限港島區・免費）
                    </label>
                    <div className="mt-1 grid grid-cols-2 gap-2">
                      <select
                        id="edit-mtr-line"
                        aria-label="港鐵路綫"
                        value={
                          HK_ISLAND_LINES[editDraft.mtrLine] ? editDraft.mtrLine : '港島綫'
                        }
                        onChange={(e) => {
                          const line = e.target.value;
                          setEditDraft((d) => ({
                            ...d,
                            deliveryZone: 'hk_island',
                            mtrLine: line,
                            station: HK_ISLAND_LINES[line][0],
                          }));
                        }}
                        className="min-h-[38px] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2 py-1.5 text-base sm:text-xs"
                      >
                        {Object.keys(HK_ISLAND_LINES).map((line) => (
                          <option key={line} value={line}>
                            {line}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="港鐵站"
                        value={editDraft.station}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            deliveryZone: 'hk_island',
                            station: e.target.value,
                          }))
                        }
                        className="min-h-[38px] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2 py-1.5 text-base sm:text-xs"
                      >
                        {(HK_ISLAND_LINES[editDraft.mtrLine] || HK_ISLAND_LINES['港島綫']).map(
                          (s) => (
                            <option key={s} value={s}>
                              {s}站
                            </option>
                          )
                        )}
                        {editDraft.station &&
                          !(HK_ISLAND_LINES[editDraft.mtrLine] || []).includes(
                            editDraft.station
                          ) && (
                            <option value={editDraft.station}>
                              {editDraft.station}站（現有紀錄）
                            </option>
                          )}
                      </select>
                    </div>
                  </div>
                  )}
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditMode(false)}
                      className="min-h-[36px] border border-[var(--color-border-control)] px-3 py-1.5 text-[var(--color-text-secondary)]"
                    >
                      取消編輯
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await updateOrderPatch(activeOrder.id, editDraft, '已儲存訂單修改');
                        setEditMode(false);
                      }}
                      className="min-h-[36px] bg-[var(--color-accent-solid)] px-3 py-1.5 font-medium text-[var(--color-accent-on-solid)]"
                    >
                      儲存修改
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Seller Private Notes */}
            <div className="mt-5">
              <label
                htmlFor="drawer-seller-notes"
                className="block text-xs font-medium text-[var(--color-text-secondary)]"
              >
                賣家內部備註（顧客不可見）
              </label>
              <textarea
                id="drawer-seller-notes"
                rows={3}
                value={drawerSellerNotes}
                onChange={(e) => setDrawerSellerNotes(e.target.value)}
                placeholder="約定B出口、已收現金、客人要求分袋…"
                className="mt-1.5 w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] p-3 text-base text-[var(--color-text-primary)] sm:text-xs"
              />
              <div className="mt-3 flex flex-wrap justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setEditMode((v) => !v)}
                  className="min-h-[38px] border border-[var(--color-border-control)] px-3 py-2 text-xs font-medium text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]"
                >
                  {editMode ? '返回檢視模式' : '修改數量 / 日期 / 地點'}
                </button>
                <button
                  type="button"
                  disabled={drawerSaving}
                  onClick={() =>
                    updateOrderPatch(
                      activeOrder.id,
                      { sellerNotes: drawerSellerNotes },
                      '已儲存賣家內部備註'
                    )
                  }
                  className="min-h-[38px] bg-[var(--color-border-strong)] px-4 py-2 text-xs font-medium text-[var(--color-bg-surface)] hover:opacity-85 disabled:opacity-50"
                >
                  儲存內部備註
                </button>
              </div>
            </div>

            {/* Footer Actions + Explicit Destructive Confirmation */}
            <div className="mt-auto border-t border-[var(--color-rule-subtle)] pt-5 text-xs">
              {confirmingDelete ? (
                <div
                  role="alert"
                  className="border border-[var(--color-accent-solid)] bg-[var(--color-bg-canvas)] p-3"
                >
                  <p className="font-bold text-[var(--color-text-primary)]">
                    永久刪除訂單 <bdi>{activeOrder.orderCode}</bdi>？
                  </p>
                  <p className="mt-1 text-[var(--color-text-secondary)]">
                    此訂單的顧客資料及金額紀錄將被移除，且無法復原。
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleDeleteOrder(activeOrder.id)}
                      className="min-h-[36px] bg-[var(--color-accent-solid)] px-3.5 py-1.5 font-medium text-[var(--color-accent-on-solid)]"
                    >
                      刪除訂單
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      className="min-h-[36px] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3.5 py-1.5 font-medium text-[var(--color-text-primary)]"
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(buildOrderSummaryText(activeOrder));
                      announce(`已複製訂單 ${activeOrder.orderCode} 摘要`);
                    }}
                    className="editorial-link min-h-[36px] text-[var(--color-text-secondary)] underline hover:text-[var(--color-text-primary)]"
                  >
                    複製訂單摘要
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(true)}
                    className="editorial-link min-h-[36px] font-medium text-[var(--color-accent-text)] underline hover:opacity-75"
                  >
                    刪除訂單
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manual Create Order Modal — Accessible Editorial Dialog */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1816]/45 p-4"
          onClick={closeCreateModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-order-title"
            className="overscroll-contain-panel max-h-[90vh] w-full max-w-lg overflow-y-auto border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--color-border-strong)] pb-3">
              <h3
                id="create-order-title"
                className="font-serif-tc text-lg font-bold text-[var(--color-text-primary)]"
              >
                手動新增電話 / WhatsApp 訂單
              </h3>
              <button
                ref={createCloseBtnRef}
                type="button"
                aria-label="關閉新增訂單對話框"
                onClick={closeCreateModal}
                className="min-h-[36px] px-2 text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              >
                關閉 ×
              </button>
            </div>

            <form onSubmit={handleCreateManualOrder} noValidate className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-name" className="block text-[var(--color-text-secondary)]">
                    顧客姓名 *
                  </label>
                  <input
                    id="new-name"
                    type="text"
                    required
                    value={newOrderForm.customerName}
                    onChange={(e) =>
                      setNewOrderForm((f) => ({ ...f, customerName: e.target.value }))
                    }
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-2 text-base sm:text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="new-phone" className="block text-[var(--color-text-secondary)]">
                    8位香港電話 *
                  </label>
                  <input
                    id="new-phone"
                    type="tel"
                    inputMode="numeric"
                    required
                    value={newOrderForm.phone}
                    onChange={(e) => setNewOrderForm((f) => ({ ...f, phone: e.target.value }))}
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-2 text-base sm:text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="new-large" className="block text-[var(--color-text-secondary)]">
                    大底 (2.8斤｜HK$120)
                  </label>
                  <input
                    id="new-large"
                    type="number"
                    min="0"
                    value={newOrderForm.largeQty}
                    onChange={(e) =>
                      setNewOrderForm((f) => ({
                        ...f,
                        largeQty: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                      }))
                    }
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-2 text-base sm:text-xs"
                  />
                </div>
                <label className="block">XO醬（HK$80／罐）<input className="block w-full border p-2" type="number" min="0" max="500" value={newOrderForm.xoQty} onChange={(e) => setNewOrderForm((prev) => ({ ...prev, xoQty: Number(e.target.value) }))} /></label>
                <div>
                  <label htmlFor="new-small" className="block text-[var(--color-text-secondary)]">
                    小底 (1.4斤｜HK$70)
                  </label>
                  <input
                    id="new-small"
                    type="number"
                    min="0"
                    value={newOrderForm.smallQty}
                    onChange={(e) =>
                      setNewOrderForm((f) => ({
                        ...f,
                        smallQty: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                      }))
                    }
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-2 text-base sm:text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="new-date" className="block text-[var(--color-text-secondary)]">
                    交收日期
                  </label>
                  <select
                    id="new-date"
                    value={newOrderForm.pickupDate}
                    onChange={(e) =>
                      setNewOrderForm((f) => ({ ...f, pickupDate: e.target.value }))
                    }
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-2 text-base sm:text-xs"
                  >
                    {PICKUP_DATES.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="new-slot" className="block text-[var(--color-text-secondary)]">
                    交收時段
                  </label>
                  <select
                    id="new-slot"
                    value={newOrderForm.timeSlot}
                    onChange={(e) => setNewOrderForm((f) => ({ ...f, timeSlot: e.target.value }))}
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-2 text-base sm:text-xs"
                  >
                    {PICKUP_TIME_SLOTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="block">交收範圍
                    <select className="ml-2 border p-2" value={newOrderForm.deliveryZone} onChange={(e) => {
                      const deliveryZone = e.target.value;
                      setNewOrderForm((prev) => ({ ...prev, deliveryZone, mtrLine: deliveryZone === 'hk_island' ? '港島綫' : '', station: deliveryZone === 'hk_island' ? '西灣河' : '' }));
                    }}>
                      <option value="hk_island">港島區（免費）</option>
                      <option value="outside_island" disabled={newOrderForm.xoQty < 8}>港島綫以外（每單 HK$50）</option>
                    </select>
                  </label>
                  {newOrderForm.deliveryZone === 'outside_island' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <label>港鐵路綫<input className="block w-full border p-2" maxLength={30} value={newOrderForm.mtrLine} onChange={(e) => setNewOrderForm((prev) => ({ ...prev, mtrLine: e.target.value }))} /></label>
                      <label>港鐵站<input className="block w-full border p-2" maxLength={30} value={newOrderForm.station} onChange={(e) => setNewOrderForm((prev) => ({ ...prev, station: e.target.value }))} /></label>
                    </div>
                  ) : (
                  <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-mtr-line" className="block text-[var(--color-text-secondary)]">
                    面交路綫（港島區・免費）
                  </label>
                  <select
                    id="new-mtr-line"
                    value={newOrderForm.mtrLine}
                    onChange={(e) => {
                      const line = e.target.value;
                      setNewOrderForm((f) => ({
                        ...f,
                        deliveryZone: 'hk_island',
                        mtrLine: line,
                        station: HK_ISLAND_LINES[line][0],
                      }));
                    }}
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-2 text-base sm:text-xs"
                  >
                    {Object.keys(HK_ISLAND_LINES).map((line) => (
                      <option key={line} value={line}>
                        {line}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="new-station" className="block text-[var(--color-text-secondary)]">
                    港鐵站
                  </label>
                  <select
                    id="new-station"
                    value={newOrderForm.station}
                    onChange={(e) =>
                      setNewOrderForm((f) => ({ ...f, station: e.target.value }))
                    }
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2 py-2 text-base sm:text-xs"
                  >
                    {(HK_ISLAND_LINES[newOrderForm.mtrLine] || []).map((s) => (
                      <option key={s} value={s}>
                        {s}站
                      </option>
                    ))}
                  </select>
                </div>
              </div>
                  )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-status" className="block text-[var(--color-text-secondary)]">
                    初始狀態
                  </label>
                  <select
                    id="new-status"
                    value={newOrderForm.status}
                    onChange={(e) => setNewOrderForm((f) => ({ ...f, status: e.target.value }))}
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-2 text-base sm:text-xs"
                  >
                    {ORDER_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {STATUS_META[st].zhLabel} ({st})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="new-contact" className="block text-[var(--color-text-secondary)]">
                    聯絡方式
                  </label>
                  <select
                    id="new-contact"
                    value={newOrderForm.contactMethod}
                    onChange={(e) =>
                      setNewOrderForm((f) => ({ ...f, contactMethod: e.target.value }))
                    }
                    className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-2.5 py-2 text-base sm:text-xs"
                  >
                    {CONTACT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="new-notes" className="block text-[var(--color-text-secondary)]">
                  顧客備註
                </label>
                <input
                  id="new-notes"
                  type="text"
                  value={newOrderForm.notes}
                  onChange={(e) => setNewOrderForm((f) => ({ ...f, notes: e.target.value }))}
                  className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-2 text-base sm:text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="new-seller-notes"
                  className="block text-[var(--color-text-secondary)]"
                >
                  賣家內部備註
                </label>
                <input
                  id="new-seller-notes"
                  type="text"
                  value={newOrderForm.sellerNotes}
                  onChange={(e) =>
                    setNewOrderForm((f) => ({ ...f, sellerNotes: e.target.value }))
                  }
                  className="mt-1 min-h-[38px] w-full border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 py-2 text-base sm:text-xs"
                />
              </div>

              <div className="border-t border-b border-[var(--color-border-strong)] py-2.5 font-medium tabular-nums text-[var(--color-text-primary)]">
                預算總金額：
                <span className="ml-1 font-bold text-[var(--color-accent-text)]">
                  {formatHKD(
                    calculateOrderPricing({
                      largeQty: newOrderForm.largeQty,
                      smallQty: newOrderForm.smallQty,
                      xoQty: newOrderForm.xoQty,
                      deliveryZone: newOrderForm.deliveryZone,
                    }).totalAmount
                  )}
                </span>
              </div>

              {createError && (
                <p
                  role="alert"
                  className="border-l-2 border-[var(--color-accent-solid)] pl-2.5 text-[var(--color-accent-text)]"
                >
                  {createError}
                </p>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeCreateModal}
                  className="min-h-[38px] border border-[var(--color-border-control)] px-4 py-2 text-[var(--color-text-secondary)]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="min-h-[38px] bg-[var(--color-accent-solid)] px-4 py-2 font-medium text-[var(--color-accent-on-solid)] hover:bg-[var(--color-accent-hover)]"
                >
                  儲存訂單
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
