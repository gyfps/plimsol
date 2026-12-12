// Once a day: every Kamino Lend market and the terms its collateral gets, every asset those
// markets lend or accept mapped to CoinGecko, and a year of daily CoinGecko prices for each.
// Writes data/markets.json and data/history.json. The agent and the page replay this history.

import { CG, GT, get, readJson, writeJson, round, sleep } from './lib.mjs';
import { markets, terms, oraclePrices } from './kamino.mjs';

const FORCE = !!process.env.FORCE_DAILY;
const prev = await readJson('data/markets.json', null);
const prevH = await readJson('data/history.json', null);
const fresh = (x) => x && Date.now() - Date.parse(x.updated) < 20 * 3600_000;
if (!FORCE && fresh(prev) && fresh(prevH) && Object.keys(prevH.series ?? {}).length > 10) { console.log('daily data is fresh'); process.exit(0); }

// 1. Markets with debt in them, and their terms.
const all = (await markets()).filter((m) => m.borrowUsd > 50_000);
for (const m of all) {
  try { m.terms = await terms(m.market); } catch (e) { console.warn(`  terms ${m.name}: ${e.message}`); m.terms = {}; }
  await sleep(300);
}
console.log(`${all.length} markets with debt; ${(all.reduce((a, m) => a + m.borrowUsd, 0) / 1e9).toFixed(2)}B USD borrowed`);

// 2. Every asset, mapped to CoinGecko by its Solana mint.
const oracle = await oraclePrices();
const mints = [...new Set(all.flatMap((m) => Object.values(m.reserves).map((r) => r.mint)))];
const coins = await get(`${CG}/coins/list?include_platform=true`);
const byMint = {};
for (const c of coins) { const m = c.platforms?.solana; if (m) (byMint[m] ??= []).push(c.id); }
const assets = {};
for (const mint of mints) {
  const sym = all.flatMap((m) => Object.values(m.reserves)).find((r) => r.mint === mint)?.symbol;
  assets[mint] = { mint, symbol: sym, ids: byMint[mint] ?? [], oracle: oracle[mint]?.usd ?? null };
}
// Several CoinGecko ids can share a mint (old listings): keep the most traded one.
const ids = [...new Set(Object.values(assets).flatMap((a) => a.ids))];
const mk = {};
for (let i = 0; i < ids.length; i += 200) {
  for (const c of await get(`${CG}/coins/markets?vs_currency=usd&ids=${ids.slice(i, i + 200).join(',')}&per_page=250`)) mk[c.id] = c;
}
for (const a of Object.values(assets)) {
  const best = a.ids.map((id) => mk[id]).filter(Boolean).sort((x, y) => (y.total_volume ?? 0) - (x.total_volume ?? 0))[0];
  a.cg = best ? { id: best.id, name: best.name, image: best.image, usd: best.current_price, vol: best.total_volume, mc: best.market_cap } : null;
  delete a.ids;
}
console.log(`${mints.length} assets, ${Object.values(assets).filter((a) => a.cg).length} on CoinGecko`);

await writeJson('data/markets.json', {
  updated: new Date().toISOString(),
  markets: all.map((m) => ({ market: m.market, name: m.name, primary: m.primary, borrowUsd: Math.round(m.borrowUsd), reserves: m.reserves, terms: m.terms })),
  assets,
});

// 3. A year of daily prices. CoinGecko's coin history where the asset is listed, else the
//    daily candles of its deepest pool on GeckoTerminal (CoinGecko's on-chain data).
const day = (ms) => Math.floor(ms / 86_400_000);
const H = await readJson('data/history.json', { series: {} });
const series = {};
// Assets that hold at least $250k across markets: the ones loans are actually made of.
const size = {};
for (const m of all) for (const r of Object.values(m.reserves)) size[r.mint] = (size[r.mint] ?? 0) + (r.supplyUsd ?? 0);
const wanted = Object.values(assets).filter((a) => (size[a.mint] ?? 0) >= 250_000).sort((x, y) => size[y.mint] - size[x.mint]);
console.log(`history for ${wanted.length} assets`);
for (const a of wanted) {
  // A series fetched in the last 20 hours is kept: a run that stopped halfway resumes.
  const old = H.series[a.mint];
  if (old?.at && Date.now() - Date.parse(old.at) < 20 * 3600_000) { series[a.mint] = old; continue; }
  try {
    if (a.cg) {
      const j = await get(`${CG}/coins/${a.cg.id}/market_chart?vs_currency=usd&days=365&interval=daily`, { tries: 4 });
      const byDay = new Map();
      for (const [t, v] of j.prices ?? []) if (v > 0) byDay.set(day(t), round(v, 8));
      series[a.mint] = { src: 'coingecko', id: a.cg.id, at: new Date().toISOString(), d: [...byDay].sort((x, y) => x[0] - y[0]) };
    } else {
      const pools = await get(`${GT}/networks/solana/tokens/${a.mint}/pools?page=1`);
      const top = pools.data?.[0];
      if (!top) continue;
      const base = top.relationships?.base_token?.data?.id === `solana_${a.mint}` ? 'base' : 'quote';
      const o = await get(`${GT}/networks/solana/pools/${top.attributes.address}/ohlcv/day?limit=365&currency=usd&token=${base}`);
      const rows = (o.data?.attributes?.ohlcv_list ?? []).map(([t, , , , c]) => [Math.floor(t / 86400), round(c, 8)]).filter(([, c]) => c > 0);
      series[a.mint] = { src: 'geckoterminal', pool: top.attributes.address, at: new Date().toISOString(), d: rows.sort((x, y) => x[0] - y[0]) };
      await sleep(2200);
    }
    console.log(`  ${a.symbol}: ${series[a.mint]?.d.length ?? 0} days (${series[a.mint]?.src})`);
    if (Object.keys(series).length % 20 === 0) await writeJson('data/history.json', { updated: new Date().toISOString(), series: { ...H.series, ...series } });
  } catch (e) {
    console.warn(`  ${a.symbol}: ${e.message}`);
    if (H.series[a.mint]) series[a.mint] = H.series[a.mint];
  }
}
await writeJson('data/history.json', { updated: new Date().toISOString(), series });
