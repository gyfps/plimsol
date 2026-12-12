// The load line of one loan. The scale is how much of the liquidation limit the debt uses
// (debt ÷ limit = 1 ÷ health): 100% is the line. Three marks: now, after the worst single day of
// the past year, after the worst week. Past the line is where Kamino liquidates.

import type { Assessment } from '../lib/data';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const date = (day: number) => new Date(day * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function Gauge({ a, compact = false }: { a: Assessment; compact?: boolean }) {
  const now = 1 / a.health;
  const d1 = a.day1 ? 1 / a.day1.worst.health : null;
  const wk = a.week ? 1 / a.week.worst.health : null;
  const hi = Math.max(1.25, Math.min(2, Math.max(now, d1 ?? 0, wk ?? 0) + 0.08));
  const W = 720, L = 12, R = 12, H = compact ? 46 : 70, y = compact ? 22 : 46;
  const x = (v: number) => L + (Math.min(v, hi) / hi) * (W - L - R);
  const marks = [
    wk != null && { v: wk, label: `Worst week of the past year: ${pct(wk)} (from ${date(a.week!.worst.day)})`, cls: 'm-week' },
    d1 != null && { v: d1, label: `Worst day: ${pct(d1)} (${date(a.day1!.worst.day)})`, cls: 'm-day' },
    { v: now, label: `Now: ${pct(now)} of the limit`, cls: 'm-now' },
  ].filter(Boolean) as { v: number; label: string; cls: string }[];
  const svg = (
    <svg className={`gauge ${a.verdict.level}`} viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Debt uses ${pct(now)} of the liquidation limit; the worst day of the past year would take it to ${d1 ? pct(d1) : 'n/a'}, the worst week to ${wk ? pct(wk) : 'n/a'}.`}>
      <defs>
        <pattern id="over" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="7" stroke="var(--act)" strokeWidth="2.2" opacity="0.5" />
        </pattern>
      </defs>
      <rect x={L} y={y - 5} width={x(1) - L} height={10} className="track" />
      <rect x={x(1)} y={y - 5} width={W - R - x(1)} height={10} fill="url(#over)" />
      <rect x={L} y={y - 5} width={Math.max(0, x(now) - L)} height={10} className="fill" />
      {/* the load line itself */}
      <line x1={x(1)} x2={x(1)} y1={y - (compact ? 16 : 26)} y2={y + (compact ? 16 : 26)} className="line" />
      {!compact && <text x={x(1)} y={y - 32} textAnchor="middle" className="g-line">liquidation</text>}
      {marks.map((m) => (
        <g key={m.cls} className={m.cls}>
          <line x1={x(m.v)} x2={x(m.v)} y1={y - 9} y2={y + 9} />
        </g>
      ))}
    </svg>
  );
  if (compact) return svg;
  return (
    <figure className="gauge-fig">
      {svg}
      <figcaption className="gauge-key">
        {[...marks].reverse().map((m) => <span key={m.cls} className={m.cls}><i />{m.label}</span>)}
      </figcaption>
    </figure>
  );
}
