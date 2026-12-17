import React, { useEffect, useRef, useState } from 'react';
import CustomerBooking from './components/CustomerBooking.jsx';
import CmsDashboard from './components/CmsDashboard.jsx';

function detectInitialMode() {
  if (window.location.pathname.startsWith('/cms') || window.location.hash === '#/cms') {
    return 'cms';
  }
  return 'customer';
}

export default function App() {
  const [mode, setMode] = useState(detectInitialMode);
  const mainRef = useRef(null);

  useEffect(() => {
    document.title =
      mode === 'cms'
        ? '賣家訂單管理後台 (CMS)｜手工蘿蔔糕'
        : '手工蘿蔔糕｜新春港鐵站面交預約系統';
  }, [mode]);

  useEffect(() => {
    const onPopState = () => setMode(detectInitialMode());
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onPopState);
    };
  }, []);

  function switchMode(nextMode) {
    setMode(nextMode);
    const nextPath = nextMode === 'cms' ? '/cms' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    requestAnimationFrame(() => {
      mainRef.current?.focus({ preventScroll: true });
    });
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)]">
      {/* Skip to content link for keyboard users */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-[var(--color-accent-solid)] focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-[var(--color-accent-on-solid)]"
      >
        跳至主要內容
      </a>

      {/* Editorial Top Masthead Bar */}
      {mode === 'cms' && <header className="border-b border-[var(--color-border-strong)] bg-[var(--color-bg-canvas)]">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <button
            type="button"
            onClick={() => switchMode('customer')}
            className="min-w-0 flex items-baseline gap-3 py-1 text-left transition-opacity duration-150 hover:opacity-75"
          >
            <span className="font-serif-tc shrink-0 text-lg font-bold tracking-tight text-[var(--color-text-primary)] sm:text-xl">
              本地手工蘿蔔糕
            </span>
            <span className="hidden truncate text-xs tracking-wider text-[var(--color-text-secondary)] sm:inline">
              港鐵站面交預約・1月23日 – 2月5日
            </span>
          </button>

          <nav aria-label="主要頁面導覽" className="flex shrink-0 items-center gap-5 text-sm">
            <button
              type="button"
              onClick={() => switchMode('customer')}
              aria-current={mode === 'customer' ? 'page' : undefined}
              className={`min-h-[40px] border-b-2 px-1 py-1.5 font-medium transition-colors duration-150 ${
                mode === 'customer'
                  ? 'border-[var(--color-accent-solid)] text-[var(--color-accent-text)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              顧客預約
            </button>
            <button
              type="button"
              onClick={() => switchMode('cms')}
              aria-current={mode === 'cms' ? 'page' : undefined}
              className={`min-h-[40px] border-b-2 px-1 py-1.5 font-medium transition-colors duration-150 ${
                mode === 'cms'
                  ? 'border-[var(--color-accent-solid)] text-[var(--color-accent-text)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              賣家後台 CMS
            </button>
          </nav>
        </div>
      </header>}

      <main id="main-content" ref={mainRef} tabIndex={-1} className="flex-1 focus:outline-none">
        {mode === 'cms' ? <CmsDashboard /> : <CustomerBooking />}
      </main>

      <footer className="border-t border-[var(--color-rule-subtle)] bg-[var(--color-bg-canvas)]">
        <div className="mx-auto flex max-w-[1400px] flex-col justify-between gap-2 px-5 py-6 text-xs text-[var(--color-text-secondary)] sm:flex-row sm:px-8">
          <span>本地手工蘿蔔糕小店・純手工足料製作</span>
          <span>港鐵站面交</span>
        </div>
        {mode === 'customer' && <button className="block mx-auto pb-5 text-sm underline" onClick={() => switchMode('cms')}>賣家登入</button>}
      </footer>
    </div>
  );
}
