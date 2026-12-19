import React, { useId, useRef, useState } from 'react';
import { DEFAULT_PICKUP_TIME, displayTime, validPickupTime } from '../../shared/constants.js';
import './pickup-clock.css';

const pad = n => String(n).padStart(2, '0');
const hours = Array.from({ length: 12 }, (_, i) => i + 10);
const minutes = Array.from({ length: 60 }, (_, i) => i);

export default function PickupClock({ value, onChange }) {
  const dialog = useRef(null);
  const title = useId();
  const [draft, setDraft] = useState(DEFAULT_PICKUP_TIME);
  const [minuteMode, setMinuteMode] = useState(false);
  const [hour, minute] = draft.split(':').map(Number);
  const pm = hour >= 12;
  const angle = minuteMode ? minute * 6 : (hour % 12) * 30;

  function open() {
    setDraft(validPickupTime(value) ? value : DEFAULT_PICKUP_TIME);
    setMinuteMode(false);
    dialog.current.showModal();
  }

  function chooseHour(h) {
    setDraft(pad(h) + ':' + pad(h === 21 ? 0 : minute));
    setMinuteMode(h !== 21);
  }

  function chooseMinute(m) {
    if (hour !== 21) setDraft(pad(hour) + ':' + pad(m));
  }

  function pick(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    if (Math.hypot(x, y) < rect.width * 0.15) return;
    const turn = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
    if (minuteMode) chooseMinute(Math.round(turn * 60) % 60);
    else {
      const h = Math.round(turn * 12) % 12;
      chooseHour(h < 10 ? h + 12 : h);
    }
  }

  return <div className="pickup-clock">
    <button type="button" className="clock-open" aria-haspopup="dialog" onClick={open}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <circle cx="12" cy="12" r="10"/><path d="M12 5v7l5 3"/>
      </svg>
      <strong>{displayTime(value)}</strong><span>選擇時間</span>
    </button>
    <dialog onKeyDown={e => e.stopPropagation()} ref={dialog} aria-labelledby={title} className="clock-modal">
      <h3 id={title}>選擇買賣時間</h3>
      <p>香港時間 · 10:00 AM – 9:00 PM</p>
      <div className="clock-fields">
        <select aria-label="小時" value={hour} data-active={!minuteMode}
          onClick={() => setMinuteMode(false)} onChange={e => chooseHour(Number(e.target.value))}>
          {hours.map(h => <option key={h} value={h}>{pad(h % 12 || 12)} {h < 12 ? 'AM' : 'PM'}</option>)}
        </select>
        <b>:</b>
        <select aria-label="分鐘" value={minute} disabled={hour === 21} data-active={minuteMode}
          onClick={() => setMinuteMode(true)} onChange={e => { setMinuteMode(true); chooseMinute(Number(e.target.value)); }}>
          {minutes.map(m => <option key={m} value={m}>{pad(m)}</option>)}
        </select>
        <div className="clock-period">
          {['AM','PM'].map(period => <button key={period} type="button" aria-pressed={(period === 'PM') === pm}
            onClick={() => { if ((period === 'PM') !== pm) chooseHour(pm ? 10 : 12); setMinuteMode(false); }}>{period}</button>)}
        </div>
      </div>
      <div className="clock-tabs">
        <button type="button" aria-pressed={!minuteMode} onClick={() => setMinuteMode(false)}>小時</button>
        <button type="button" disabled={hour === 21} aria-pressed={minuteMode} onClick={() => setMinuteMode(true)}>分鐘</button>
      </div>
      <div className="clock-face" aria-hidden="true" onClick={pick}>
        <i style={{transform: 'rotate(' + angle + 'deg)'}} />
        {hours.map(h => {
          const index = h % 12;
          const rad = index * Math.PI / 6;
          return <span key={h} data-selected={angle === index * 30}
            style={{left: (50 + 39 * Math.sin(rad)) + '%', top: (50 - 39 * Math.cos(rad)) + '%'}}>
            {minuteMode ? pad(index * 5) : index || 12}
          </span>;
        })}
      </div>
      <p aria-live="polite">{displayTime(draft)} · {hour === 21 ? '最遲買賣時間' : minuteMode ? '可逐分鐘選擇' : '撳鐘面選擇小時'}</p>
      <div className="clock-actions">
        <button type="button" onClick={() => dialog.current.close()}>取消</button>
        <button type="button" onClick={() => { onChange(draft); dialog.current.close(); }}>確定</button>
      </div>
    </dialog>
  </div>;
}
