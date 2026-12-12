// The arithmetic of a Kamino loan near its liquidation line. Pure functions, no network:
// the agent (scripts/agent.mjs) and the web page run the same code, and web/src/lib/risk.test.ts
// checks it on hand-made positions.
//
// A position is what Kamino reports for one obligation, in USD:
//   deposits: [{ mint, symbol, usd, liq }]   liq = liquidation threshold of that collateral (0.73 …)
//   borrows:  [{ mint, symbol, usd, bf }]    bf  = borrow factor of that debt (1, 1.15 …)
// Kamino liquidates when the borrow-factor-adjusted debt reaches the collateral weighted by its
// liquidation thresholds. Health is that ratio the other way up: above 1 the loan is safe.

export const STABLES = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', // PYUSD
  'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA', // USDS
  '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH', // USDG
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', // USD1
  'DEkqHyPN7GMRJ5cArtQFAWefqbZb33Hyf6s5iCwjEonT', // USDe
  'Eh6XEPhSwoLv5wFApukmnaVSHQ6sAnoD9BmgmwQoN2sN', // sUSDe (accrues, moves slowly)
  '9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u', // FDUSD
  'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH', // CASH
]);
export const isStable = (mint) => STABLES.has(mint);

const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);

/** Collateral that counts toward liquidation, and the debt that is measured against it. */
export function sides(p, mult = {}) {
  const m = (mint) => mult[mint] ?? 1;
  return {
    limit: sum(p.deposits, (d) => d.usd * m(d.mint) * d.liq),
    debt: sum(p.borrows, (b) => b.usd * m(b.mint) * b.bf),
  };
}

/** Liquidation limit over adjusted debt. 1 is the line; Infinity when there is no debt. */
export function health(p, mult) {
  const { limit, debt } = sides(p, mult);
  return debt > 0 ? limit / debt : Infinity;
}

/** How far the collateral can fall against the debt, all of it at once, before liquidation. */
export const cushion = (p) => {
  const h = health(p);
  return Number.isFinite(h) ? Math.max(0, 1 - 1 / h) : 1;
};

/**
 * The price of one asset at which the loan is liquidated, with everything else held still.
 * Only meaningful for an asset that is on one side only; null when it cannot get there.
 */
export function liquidationPrice(p, mint, price) {
  const { limit, debt } = sides(p);
  const dep = sum(p.deposits.filter((d) => d.mint === mint), (d) => d.usd * d.liq);
  const bor = sum(p.borrows.filter((b) => b.mint === mint), (b) => b.usd * b.bf);
  if (dep > 0 && bor === 0) {
    const k = (debt - (limit - dep)) / dep; // collateral asset must fall to k × price
    return k > 0 ? price * k : null;
  }
  if (bor > 0 && dep === 0) {
    const k = (limit - (debt - bor)) / bor; // debt asset must rise to k × price
    return k > 0 ? price * k : null;
  }
  return null;
}

/**
 * Daily price series aligned on the same days. series[mint] = [[unixDay, price], …].
 * Stablecoins without a series are held at 1. Returns { days, prices: {mint: number[]} }.
 */
export function align(series, mints) {
  const keyed = {};
  let common = null;
  for (const m of mints) {
    if (!series[m]) continue;
    keyed[m] = new Map(series[m].map(([d, v]) => [d, v]));
    const ds = new Set(series[m].map(([d]) => d));
    common = common ? new Set([...common].filter((d) => ds.has(d))) : ds;
  }
  const days = [...(common ?? [])].sort((a, b) => a - b);
  const prices = {};
  for (const m of mints) prices[m] = keyed[m] ? days.map((d) => keyed[m].get(d)) : days.map(() => 1);
  return { days, prices };
}

/**
 * Replays every h-day window of the past (from CoinGecko daily prices) on today's position.
 * For each window, every asset moves by what it moved then; the loan is liquidated in that
 * window if its health ends at or below 1. Returns the share of windows that liquidate, the
 * worst window, and each window's health.
 */
export function replay(p, aligned, h) {
  const { days, prices } = aligned;
  const mints = [...new Set([...p.deposits, ...p.borrows].map((x) => x.mint))];
  const out = [];
  for (let t = 0; t + h < days.length; t++) {
    const mult = {};
    for (const m of mints) {
      const a = prices[m]?.[t], b = prices[m]?.[t + h];
      mult[m] = a > 0 && b > 0 ? b / a : 1;
    }
    out.push({ day: days[t], health: health(p, mult), mult });
  }
  if (!out.length) return null;
  const hit = out.filter((w) => w.health <= 1).length;
  const worst = out.reduce((a, w) => (w.health < a.health ? w : a));
  return { windows: out.length, liquidated: hit, share: hit / out.length, worst, all: out };
}

/**
 * The smallest repayment of one debt (in USD of that debt) that keeps the loan above the line
 * in every window of the replay, with a margin. Same for adding one collateral.
 */
export function rescue(p, rep, { margin = 1.03 } = {}) {
  const res = { repay: [], deposit: [] };
  if (!rep) return res;
  for (const b of p.borrows) {
    let need = 0;
    for (const w of rep.all) {
      const { limit, debt } = sides(p, w.mult);
      const m = w.mult[b.mint] ?? 1;
      // after repaying x USD of this debt: debt - x·m·bf ≤ limit / margin
      need = Math.max(need, (debt - limit / margin) / (m * b.bf));
    }
    if (need > 0) res.repay.push({ mint: b.mint, symbol: b.symbol, usd: Math.min(need, b.usd), all: need >= b.usd });
  }
  for (const d of p.deposits) {
    let need = 0;
    for (const w of rep.all) {
      const { limit, debt } = sides(p, w.mult);
      const m = w.mult[d.mint] ?? 1;
      need = Math.max(need, (debt * margin - limit) / (m * d.liq));
    }
    if (need > 0) res.deposit.push({ mint: d.mint, symbol: d.symbol, usd: need });
  }
  res.repay.sort((a, b) => a.usd - b.usd);
  res.deposit.sort((a, b) => a.usd - b.usd);
  return res;
}

export const LEVELS = ['calm', 'watch', 'act', 'liquidatable'];

/**
 * The agent's call on one loan. Rules, not vibes:
 *   liquidatable  health ≤ 1 now
 *   act           a past 1-day move would liquidate it, or the cushion is under 8%
 *   watch         a past 7-day move would liquidate it, or the cushion is under 15%
 *   calm          otherwise
 */
export function verdict(p, day1, week) {
  const h = health(p);
  const c = cushion(p);
  if (h <= 1) return { level: 'liquidatable', why: 'health is at or below 1 now' };
  if ((day1 && day1.liquidated > 0) || c < 0.08)
    return { level: 'act', why: day1?.liquidated ? `${day1.liquidated} of the last ${day1.windows} one-day moves would liquidate it` : `only ${(c * 100).toFixed(1)}% of cushion left` };
  if ((week && week.liquidated > 0) || c < 0.15)
    return { level: 'watch', why: week?.liquidated ? `${week.liquidated} of the last ${week.windows} seven-day moves would liquidate it` : `${(c * 100).toFixed(1)}% of cushion left` };
  return { level: 'calm', why: `no move of the past year, over one or seven days, reaches the line` };
}

/** CoinGecko against the price the lending market uses. Positive: the market's oracle is higher. */
export const oracleGap = (marketPrice, cgPrice) => (marketPrice > 0 && cgPrice > 0 ? marketPrice / cgPrice - 1 : null);
