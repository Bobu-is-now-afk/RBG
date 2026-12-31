import React, { useEffect, useRef } from 'react';
import { createDishFlight } from './dishFlight.js';
import { cakeStage, ease } from './cakeStage.js';
import './harbour.css';

const chapters = [
  ['年年', '糕升', '香港手工蘿蔔糕', '大底 1,400 克　·　細底 700 克'],
  ['一匙', '惹味', '手工 XO 醬', '每罐 HK$80'],
];
function Scene({ sauce = false }) {
  const [left, right, product, detail] = chapters[Number(sauce)];
  const path = sauce ? 'sauce-rim' : 'cake-rim';
  return <div className={sauce ? 'scene sauce' : 'scene cake'}>
    <div className="festival-type" aria-hidden="true"><span>{left}</span><span>{right}</span></div>
    <div className="platter">
      <svg viewBox="0 0 500 500" aria-hidden="true">
        <defs><path id={path} d="M250 250m-224 0a224 224 0 1 1 448 0a224 224 0 1 1 -448 0"/></defs>
        <circle cx="250" cy="250" r="248" fill="none" stroke="currentColor" opacity=".58"/>
        <circle cx="250" cy="250" r="216" fill="none" stroke="currentColor" strokeDasharray="1 7" strokeWidth="2"/>
        <text><textPath href={'#'+path} textLength="1405">{(product + '　✦　新春限定　✦　二 〇 二 七　✦　').repeat(3)}</textPath></text>
      </svg>
      {sauce ? <img src="/xo.jpg" alt="XO 醬示意圖" /> : <>
        <canvas aria-label="圓盒大底及長方盒細底蘿蔔糕" role="img"/>
        <img className="still-cake" src="/cake-large.webp" alt="" />
      </>}
    </div>
    <div className="chapter"><b>{product}</b><span>{detail}</span></div>
  </div>;
}

export default function FestivalPoster({ paused, setPaused }) {
  const story = useRef(null);
  useEffect(() => {
    const track = story.current;
    const stage = track.firstElementChild;
    const flight = createDishFlight(track, stage);
    const model = cakeStage(track.querySelector('canvas'), schedule);
    let frame, x = 0, y = 0;
    function paint() {
      frame = null;
      const rect = track.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height - stage.offsetHeight)));
      const mix = paused ? Number(p > .55) : ease((p - .38) / .39);
      stage.style.setProperty('--mix', mix);
      stage.style.setProperty('--turn', paused ? '0deg' : p*130+'deg');
      stage.style.setProperty('--departure', paused ? 0 : ease((stage.offsetHeight - rect.bottom) / 140));
      if (mix < 1) model.paint(paused ? .32 : p, x, y);
      if (paused) track.closest('form').removeAttribute('data-flying');
      else flight();
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(paint);
    }
    function parallax(e) {
      if (paused || e.pointerType !== 'mouse') return;
      const rect = stage.getBoundingClientRect();
      x = (e.clientX-rect.left)/rect.width-.5;
      y = (e.clientY-rect.top)/rect.height-.5;
      stage.style.setProperty('--tilt', x*12+'deg');
      stage.style.setProperty('--lift', y*22+'px');
      schedule();
    }
    paint();
    stage.addEventListener('pointermove', parallax);
    const observer = new ResizeObserver(schedule);
    observer.observe(stage);
    observer.observe(track.closest('form'));
    window.addEventListener('scroll', schedule, { passive:true });
    window.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      model.dispose();
      cancelAnimationFrame(frame);
      stage.removeEventListener('pointermove', parallax);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [paused]);

  return <div className="story" ref={story}>
    <section className="poster" aria-label="蘿蔔糕與 XO 醬" data-paused={paused}>
      <div className="waterfront" aria-hidden="true"/>
      <div className="glints" aria-hidden="true">{Array.from({ length: 22 }, (_,i) =>
        <i key={i} style={{ left: (i*37%99)+'%', top:(i*17%94)+'%', animationDelay: -i*.73+'s' }}/>)}</div>
      <Scene/><Scene sauce/>
      <div className="festival-actions">
        <a href="#menu">選購商品 ↓</a>
        <button type="button" onClick={() => setPaused(!paused)}>{paused ? '播放動畫' : '暫停動畫'}</button>
      </div>
    </section>
  </div>;
}
