// The words the agent sends: written from the assessment's facts only, and checked before they go
// out: any number in a note that is not one of those facts stops it.

const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const usd = (x) => (x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e4 ? `$${(x / 1e3).toFixed(1)}k` : `$${Math.round(x).toLocaleString('en-US')}`);
const money = (x) => (x >= 100 ? `$${Math.round(x).toLocaleString('en-US')}` : x >= 1 ? `$${x.toFixed(2)}` : `$${x.toPrecision(3)}`);

/** The facts a note may use, already formatted the way they may appear. */
export function facts(a) {
  const f = {
    loan: a.marketName,
    collateral: usd(a.collateralUsd), debt: usd(a.debtUsd),
    level: a.verdict.level, reason: a.verdict.why,
    cushion: pct(a.cushion), health: a.health?.toFixed(3),
    ltv: pct(a.kamino.ltv), liquidation_ltv: pct(a.kamino.liquidationLtv),
  };
  const main = a.lines.find((l) => l.side === 'collateral') ?? a.lines[0];
  if (main) Object.assign(f, { asset: main.symbol, price_now: money(main.price), liquidation_price: money(main.at), move_to_liquidation: pct(Math.abs(main.move)) });
  if (a.day1) Object.assign(f, { one_day_windows: String(a.day1.windows), one_day_liquidations: String(a.day1.liquidated) });
  if (a.week) Object.assign(f, { seven_day_windows: String(a.week.windows), seven_day_liquidations: String(a.week.liquidated) });
  const rep = a.rescue.repay[0], dep = a.rescue.deposit[0];
  if (rep) Object.assign(f, { repay_asset: rep.symbol, repay_usd: usd(rep.usd), repay_all: !!rep.all });
  if (dep) Object.assign(f, { deposit_asset: dep.symbol, deposit_usd: usd(dep.usd) });
  return f;
}

/** The agent's wording for each level. */
export function template(a) {
  const f = facts(a);
  const on = `Your loan on ${f.loan}`;
  const head = {
    liquidatable: `${on} can be liquidated now.`,
    act: a.day1?.liquidated ? `${on} is one bad day from liquidation.` : `${on} has only ${f.cushion} of cushion left.`,
    watch: a.week?.liquidated ? `${on} is within reach of a bad week.` : `${on} has ${f.cushion} of cushion left.`,
    calm: `${on} is clear of its liquidation line.`,
  }[a.verdict.level];
  const parts = [head];
  if (f.asset) parts.push(`${f.asset} at ${f.price_now}; liquidation at ${f.liquidation_price}, ${f.move_to_liquidation} away.`);
  else parts.push(`Collateral can lose ${f.cushion} against the debt before liquidation.`);
  if (f.seven_day_windows) parts.push(`${f.seven_day_liquidations} of the last ${f.seven_day_windows} seven-day moves would have liquidated it.`);
  if (a.verdict.level !== 'calm' && f.repay_usd) parts.push(f.repay_all ? `Repaying all ${f.repay_usd} of its ${f.repay_asset} debt would have survived all of them.` : `Repaying ${f.repay_usd} of ${f.repay_asset} would have survived all of them.`);
  return parts.join(' ');
}

/** Every number in a text, as it is written ("$12k", "4.5%", "1,234"). */
export const numbersIn = (s) => (s.match(/\$?\d[\d,]*(?:\.\d+)?[kKM%]?/g) ?? []).map((x) => x.replace(/,/g, ''));

/** True when every number in the draft appears among the facts' values. */
export function grounded(text, f) {
  const allowed = new Set(Object.values(f).flatMap((v) => numbersIn(String(v))));
  const bad = numbersIn(text).filter((n) => !allowed.has(n));
  return { ok: bad.length === 0, bad };
}

/** The note for one assessed loan, checked against its facts. */
export function write(a) {
  const text = template(a);
  const g = grounded(text, facts(a));
  if (!g.ok) throw new Error(`note has numbers that are not facts: ${g.bad.join(' ')}`);
  return { text };
}

/** Sends a push to an ntfy topic: the phone app (or browser) subscribed to it rings. */
export async function push(topic, { title, text, level, click }) {
  const r = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
    method: 'POST',
    headers: {
      title, tags: { liquidatable: 'rotating_light', act: 'warning', watch: 'eyes', calm: 'white_check_mark' }[level] ?? 'anchor',
      priority: { liquidatable: '5', act: '5', watch: '4', calm: '3' }[level] ?? '3',
      ...(click ? { click, actions: `view, Open in Plimsol, ${click}` } : {}),
    },
    body: text,
  });
  if (!r.ok) throw new Error(`ntfy: HTTP ${r.status}`);
}
