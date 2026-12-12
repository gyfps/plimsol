// Kamino Lend, read through Kamino's public API (https://api.kamino.finance): markets, the terms
// each collateral gets, a wallet's obligations, oracle prices, and unsigned repay/deposit
// transactions. Runs in Node (the agent) and in the browser (the page): plain fetch only.

export const KAMINO = 'https://api.kamino.finance';
export const KLEND = 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD';
export const MAIN_MARKET = '7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF';
const NULL = '11111111111111111111111111111111';
const SF = 2 ** 60; // Kamino stores USD values as fixed point with 60 fractional bits

async function kget(path, { tries = 4, signal } = {}) {
  for (let i = 0; ; i++) {
    const r = await fetch(`${KAMINO}${path}`, { signal }).catch((e) => ({ ok: false, status: 0, e }));
    if (r.ok) return r.json();
    if (i + 1 >= tries || (r.status >= 400 && r.status < 500 && r.status !== 429)) throw new Error(`Kamino ${path.split('?')[0]}: HTTP ${r.status}`);
    await new Promise((s) => setTimeout(s, 1500 * (i + 1)));
  }
}

/** Every lending market, largest first by debt outstanding. */
export async function markets() {
  const list = await kget('/v2/kamino-market');
  const sized = [];
  for (const m of list) {
    let borrowUsd = 0;
    const reserves = {};
    try {
      for (const r of await kget(`/kamino-market/${m.lendingMarket}/reserves/metrics`)) {
        borrowUsd += Number(r.totalBorrowUsd) || 0;
        reserves[r.reserve] = { mint: r.liquidityTokenMint, symbol: r.liquidityToken, borrowApy: Number(r.borrowApy), supplyApy: Number(r.supplyApy), supplyUsd: Math.round(Number(r.totalSupplyUsd) || 0) };
      }
    } catch { /* a retired market */ }
    sized.push({ market: m.lendingMarket, name: m.name, primary: !!m.isPrimary, borrowUsd, reserves });
  }
  return sized.sort((a, b) => b.borrowUsd - a.borrowUsd);
}

/**
 * Liquidation threshold of each collateral reserve and borrow factor of each debt reserve, per
 * elevation group: terms[collateralReserve][group] = { liq, ltv, bf: { [borrowReserve]: factor } }.
 */
export async function terms(market) {
  const j = await kget(`/markets/collateral-reserves?market=${market}`);
  const rows = (Array.isArray(j) ? j : [j]).flatMap((x) => x.collateralReserves ?? []);
  const out = {};
  for (const r of rows) {
    for (const t of r.borrowReserveTerms ?? []) {
      const g = ((out[r.collateralReserve] ??= {})[t.elevationGroup] ??= { liq: 0, ltv: 0, bf: {} });
      g.liq = Math.max(g.liq, Number(t.liquidationLtv));
      g.ltv = Math.max(g.ltv, Number(t.maxLtv));
      g.bf[t.reserve] = Number(t.borrowFactor);
    }
  }
  return out;
}

/** Oracle prices Kamino uses, by mint. */
export async function oraclePrices() {
  const j = await kget('/prices?env=mainnet-beta&source=scope');
  return Object.fromEntries(j.map((p) => [p.mint, { usd: Number(p.usdPrice), symbol: p.token, status: p.oracleStatus }]));
}

/** A wallet's obligations in one market, as Kamino reports them (debt-free ones included). */
export const obligations = (market, wallet, opts) => kget(`/kamino-market/${market}/users/${wallet}/obligations`, opts);

/**
 * One obligation turned into a position for risk.mjs: USD values from the obligation account,
 * liquidation thresholds from the market's terms, calibrated so the totals match what Kamino
 * itself reports (refreshedStats), and Kamino's own LTV figures kept for comparison.
 */
export function toPosition(o, mk, termsOfMarket) {
  const st = o.state, rs = o.refreshedStats;
  const g = Number(st.elevationGroup) || 0;
  const meta = (reserve) => mk.reserves[reserve] ?? { mint: reserve, symbol: '?' };
  const deposits = st.deposits.filter((d) => d.depositReserve !== NULL && d.marketValueSf !== '0').map((d) => {
    const t = termsOfMarket?.[d.depositReserve]?.[g] ?? termsOfMarket?.[d.depositReserve]?.[0];
    return { reserve: d.depositReserve, mint: meta(d.depositReserve).mint, symbol: meta(d.depositReserve).symbol, usd: Number(d.marketValueSf) / SF, liq: t?.liq ?? 0 };
  });
  const borrows = st.borrows.filter((b) => b.borrowReserve !== NULL && b.marketValueSf !== '0').map((b) => {
    const usd = Number(b.marketValueSf) / SF, adj = Number(b.borrowFactorAdjustedMarketValueSf) / SF;
    return { reserve: b.borrowReserve, mint: meta(b.borrowReserve).mint, symbol: meta(b.borrowReserve).symbol, usd, bf: usd > 0 ? adj / usd : 1 };
  });
  // The account stores values from its last refresh; Kamino's API reprices them now. Scale each
  // side to the refreshed totals, then the thresholds to Kamino's own liquidation limit (it knows
  // the exact per-asset terms; the market's published terms are the shape, this is the size).
  const scale = (xs, total) => { const s = xs.reduce((a, x) => a + x.usd, 0); if (s > 0 && total > 0) for (const x of xs) x.usd *= total / s; };
  scale(deposits, Number(rs.userTotalDeposit));
  scale(borrows, Number(rs.userTotalBorrow));
  const limit = Number(rs.borrowLiquidationLimit);
  const est = deposits.reduce((a, d) => a + d.usd * d.liq, 0);
  if (limit > 0) {
    if (est > 0) for (const d of deposits) d.liq *= limit / est;
    else { const dep = deposits.reduce((a, d) => a + d.usd, 0); for (const d of deposits) d.liq = dep ? limit / dep : 0; }
  }
  return {
    obligation: o.obligationAddress, market: mk.market, marketName: mk.name, owner: st.owner,
    group: g, kind: o.humanTag, deposits, borrows,
    kamino: {
      ltv: Number(rs.loanToValue), liquidationLtv: Number(rs.liquidationLtv),
      deposit: Number(rs.userTotalDeposit), borrow: Number(rs.userTotalBorrow),
      adjustedBorrow: Number(rs.userTotalBorrowBorrowFactorAdjusted), liquidationLimit: limit,
      updatedSlot: Number(st.lastUpdate?.slot ?? 0),
    },
  };
}

/** Unsigned transaction (base64) to repay or deposit, built by Kamino for this wallet to sign. */
export async function buildTx(kind, { wallet, market, reserve, amount }) {
  const r = await fetch(`${KAMINO}/ktx/klend/${kind}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet, market, reserve, amount: String(amount) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.error || `Kamino ${kind}: HTTP ${r.status}`);
  return j.transaction ?? j.tx ?? j;
}
