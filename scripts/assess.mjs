// One Kamino position, assessed: everything the agent decides from, in one object. Shared by the
// agent (Node) and the page (browser): no network here, the caller passes prices and history in.

import { health, cushion, liquidationPrice, align, replay, rescue, verdict, oracleGap, isStable } from './risk.mjs';

const r = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/**
 * pos      position from kamino.toPosition
 * history  { [mint]: [[unixDay, price], …] } daily CoinGecko prices
 * live     { [mint]: { usd, src } } current CoinGecko price
 * oracle   { [mint]: { usd } } Kamino's oracle price
 */
export function assess(pos, history, live, oracle) {
  const mints = [...new Set([...pos.deposits, ...pos.borrows].map((x) => x.mint))];
  const series = {};
  for (const m of mints) if (history[m]?.length && !isStable(m)) series[m] = history[m];
  const aligned = align(series, mints);
  const day1 = replay(pos, aligned, 1);
  const week = replay(pos, aligned, 7);
  const h = health(pos);
  const v = verdict(pos, day1, week);
  const res = rescue(pos, week ?? day1);

  // Where each volatile asset would have to go for liquidation, others held still.
  const lines = [];
  for (const m of mints) {
    if (isStable(m)) continue;
    const px = live[m]?.usd ?? oracle[m]?.usd;
    const lp = px ? liquidationPrice(pos, m, px) : null;
    const sym = [...pos.deposits, ...pos.borrows].find((x) => x.mint === m)?.symbol;
    if (lp != null) lines.push({ mint: m, symbol: sym, price: r(px, 6), at: r(lp, 6), move: r(lp / px - 1, 4), side: pos.deposits.some((d) => d.mint === m) ? 'collateral' : 'debt' });
  }
  const oracleCheck = mints.map((m) => {
    const sym = [...pos.deposits, ...pos.borrows].find((x) => x.mint === m)?.symbol;
    return { mint: m, symbol: sym, kamino: r(oracle[m]?.usd, 6), coingecko: r(live[m]?.usd, 6), gap: r(oracleGap(oracle[m]?.usd, live[m]?.usd), 5) };
  });
  const sum = (xs) => xs.reduce((a, x) => a + x.usd, 0);
  const win = (w) => w && { windows: w.windows, liquidated: w.liquidated, share: r(w.share, 5), worst: { day: w.worst.day, health: r(w.worst.health, 4) } };

  return {
    obligation: pos.obligation, owner: pos.owner, market: pos.market, marketName: pos.marketName, kind: pos.kind, group: pos.group,
    deposits: pos.deposits.map((d) => ({ ...d, usd: r(d.usd, 2), liq: r(d.liq, 4) })),
    borrows: pos.borrows.map((b) => ({ ...b, usd: r(b.usd, 2), bf: r(b.bf, 4) })),
    collateralUsd: r(sum(pos.deposits), 2), debtUsd: r(sum(pos.borrows), 2),
    kamino: pos.kamino,
    health: r(h, 4), cushion: r(cushion(pos), 4),
    lines, oracle: oracleCheck,
    history: { from: aligned.days[0] ?? null, to: aligned.days.at(-1) ?? null, days: aligned.days.length, assets: Object.keys(series).length },
    day1: win(day1), week: win(week),
    rescue: {
      repay: res.repay.map((x) => ({ ...x, usd: r(x.usd, 2) })),
      deposit: res.deposit.map((x) => ({ ...x, usd: r(x.usd, 2) })),
    },
    verdict: v,
  };
}
