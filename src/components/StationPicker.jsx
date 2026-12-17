import React from 'react';
import { HK_ISLAND_LINES, MTR_LINES, canTravelOutside, stationZone, OUTSIDE_RULE } from '../../shared/constants.js';

export default function StationPicker({ form, onChange, stationRef }) {
  const eligible = canTravelOutside(form);
  const routes = eligible ? MTR_LINES : HK_ISLAND_LINES;
  const stations = routes[form.mtrLine] || [];
  const style = 'mt-2 block w-full min-h-12 border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] px-3 text-base';
  return (
    <div className="space-y-3">
      <p className="mt-2 text-sm leading-relaxed" role="status">
        <strong>{eligible ? '已達標，可選全港車站。' : '目前只可選香港島車站。'}</strong>
        {OUTSIDE_RULE}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>港鐵路綫
          <select className={style} required value={form.mtrLine}
            onChange={e => onChange({ mtrLine: e.target.value, station: '', deliveryZone: 'hk_island' })}>
            {Object.keys(routes).map(line => <option key={line}>{line}</option>)}
          </select>
        </label>
        <label>港鐵車站
          <select className={style} required ref={stationRef} value={form.station}
            onChange={e => onChange({ station: e.target.value, deliveryZone: stationZone(e.target.value) })}>
            <option value="" disabled>請選擇車站</option>
            {stations.map(st => <option key={st} value={st}>{st}站{stationZone(st) === 'outside_island' ? '（+HK$50）' : ''}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}
