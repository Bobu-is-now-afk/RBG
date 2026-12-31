import React, { useEffect, useRef, useState } from 'react';
import { formatHKD } from '../utils/formatters.js';
import './festival.css';

const stops = [
  ['menu', '選購'], ['pickup', '時間'], ['station', '車站'],
  ['contact', '聯絡'], ['review', '落單'],
];

export default function FestivalRoute({ paused, setPaused, amount }) {
  const route = useRef(null);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const sections = stops.map(([id]) => document.getElementById(id));
    let frame;
    function measure() {
      const last = sections.length - 1;
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 80;
      const active = sections.findLastIndex(section =>
        section.getBoundingClientRect().top < window.innerHeight * .42
      );
      setCurrent(atEnd ? last : Math.max(0, active));
      const start = sections[0].getBoundingClientRect().top + scrollY - route.current.offsetHeight;
      const journey = Math.max(1, document.documentElement.scrollHeight - innerHeight - start - 80);
      const progress = Math.min(1, Math.max(0, (scrollY - start) / journey));
      route.current.style.setProperty('--travel', progress);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return (
    <nav ref={route} className="route" aria-label="預訂步驟">
      {stops.map(([id, label], index) => (
        <a key={id} href={'#' + id} aria-current={index === current ? 'step' : undefined}>
          {label}
        </a>
      ))}
      <svg className="train" viewBox="0 0 42 17" aria-hidden="true">
        <path fill="#fff3cd" d="M1 3Q1 1 4 1H32Q37 1 41 10V14H1Z"/>
        <path fill="#57122a" d="M4 4H10V9H4ZM12 4H18V9H12ZM20 4H26V9H20ZM29 4H34L38 9H29Z"/>
        <path stroke="#b33420" strokeWidth="2" d="M1 12H41"/>
        <circle cx="8" cy="14" r="2" fill="#e1a34d"/><circle cx="32" cy="14" r="2" fill="#e1a34d"/>
      </svg>
      <output key={amount}>{formatHKD(amount)}</output>
      <button type="button" onClick={() => setPaused(!paused)} aria-label={paused ? '播放動畫' : '暫停動畫'}>
        {paused ? '▶' : 'Ⅱ'}
      </button>
    </nav>
  );
}
