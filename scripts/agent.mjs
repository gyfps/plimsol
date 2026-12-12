// The agent. Every few minutes it reads each watched Kamino loan, prices it with CoinGecko,
// replays a year of CoinGecko price moves on it, decides calm / watch / act / liquidatable, and
// when a loan's level changes it writes a note and pushes it to the owner's phone (ntfy), with a
// link that opens the rescue already filled in. It also keeps finding live loans on its own, by
// reading Kamino transactions on Solana, so its public board always has real positions on it.
//
//   node scripts/agent.mjs                 one pass
//   node scripts/agent.mjs --loop 340      keep going for 340 minutes (the Actions job)

import { CG, GT, get, rpc, readJson, writeJson, sleep } from './lib.mjs';
import { KLEND, obligations, toPosition, oraclePrices, buildTx } from './kamino.mjs';
import { assess } from './assess.mjs';
import { LEVELS, isStable } from './risk.mjs';
import { write, push } from './note.mjs';

const SITE = 'https://gyfps.github.io/plimsol/';
const SIGNUP = process.env.SIGNUP_TOPIC || 'plimsol-signup-7q2k9x';
const TICK_MIN = Number(process.env.TICK_MIN || 5);
const loopMin = Number(process.argv[process.argv.indexOf('--loop') + 1]) || 0;
const t0 = Date.now();

const M = await readJson('data/markets.json', null);
if (!M) throw new Error('run scripts/daily.mjs first');
const H = await readJson('data/history.json', { series: {} });
const history = Object.fromEntries(Object.entries(H.series).map(([m, s]) => [m, s.d]));
const byMarket = Object.fromEntries(M.markets.map((m) => [m.market, m]));
const S = await readJson('data/state.json', { watched: {}, fleet: {}, levels: {}, seen: {}, signupSince: 'all' });
const LOG = await readJson('data/log.json', { events: [] });

const log = (e) => { LOG.events.unshift({ at: new Date().toISOString(), ...e }); LOG.events = LOG.events.slice(0, 400); };
const TITLE = { calm: 'Calm', watch: 'Watch', act: 'Act now', liquidatable: 'Liquidatable' };
const titleOf = (a) => `${TITLE[a.verdict.level]}: your ${a.marketName.replace(/ market$/i, '')} loan on Kamino`;
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** Which markets a wallet borrows in: all markets the first time, then only those. */
async function locate(wallet, entry) {
  if (entry.markets && Date.now() - (entry.located ?? 0) < 24 * 3600_000) return entry.markets;
  const found = [];
  for (const m of M.markets) {
    try { if ((await obligations(m.market, wallet)).some((o) => Number(o.refreshedStats?.userTotalBorrow) > 0)) found.push(m.market); } catch { /* skip */ }
    await sleep(120);
  }
  entry.markets = found; entry.located = Date.now();
  return found;
}

/** Wallets that asked to be watched, from the signup topic the page posts to. */
async function signups() {
  try {
    const r = await fetch(`https://ntfy.sh/${SIGNUP}/json?poll=1&since=${S.signupSince || 'all'}`);
    const lines = (await r.text()).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.event === 'message');
    for (const m of lines) {
      S.signupSince = m.id;
      let msg; try { msg = JSON.parse(m.message); } catch { continue; }
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(msg.wallet ?? '') || !/^[A-Za-z0-9_-]{12,64}$/.test(msg.topic ?? '')) continue;
      const w = (S.watched[msg.wallet] ??= { since: new Date().toISOString(), topics: [] });
      if (!w.topics.includes(msg.topic)) {
        w.topics.push(msg.topic);
        (w.fresh ??= []).push(msg.topic); // gets the current state of every loan on the next pass
        log({ kind: 'signup', wallet: short(msg.wallet) });
        await push(msg.topic, { title: 'Plimsol is watching your Kamino loans', text: `Wallet ${short(msg.wallet)}. You will get a message here when a loan's risk level changes. Open the link for the live view.`, level: 'calm', click: `${SITE}#w=${msg.wallet}` }).catch(() => {});
      }
    }
  } catch (e) { console.warn('signups', e.message); }
}

/** New borrowers, found by reading Kamino Lend transactions on Solana: the newest ones each pass,
 *  and one older page each pass, walking back in time. A transaction that borrows, repays, moves
 *  collateral or liquidates names its signer and its market, so each find costs one read. */
async function discover(seconds = 75) {
  const until = Date.now() + seconds * 1000;
  const marketSet = new Set(M.markets.map((m) => m.market));
  let added = 0;
  const take = async (sigs) => {
    sigs = sigs.filter((s) => !s.err);
    for (let i = 0; i < sigs.length && Date.now() < until; i += 8) {
      const txs = await Promise.all(sigs.slice(i, i + 8).map((s) => {
        return rpc('getTransaction', [s.signature, { maxSupportedTransactionVersion: 1, encoding: 'json' }]).catch(() => null);
      }));
      for (const tx of txs) {
        const logs = (tx?.meta?.logMessages ?? []).join(' ');
        if (!/Instruction: (Borrow\w*|Repay\w*|\w*ObligationCollateral\w*|Liquidate\w*)/.test(logs)) continue;
        const msg = tx.transaction.message;
        const keys = [...(msg.accountKeys ?? msg.staticAccountKeys ?? []), ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
        const signer = keys[0];
        const market = keys.find((k) => marketSet.has(k));
        if (typeof signer !== 'string' || !market) continue;
        const e = S.watched[signer] ?? S.fleet[signer];
        if (e) { if (e.markets && !e.markets.includes(market)) e.markets.push(market); continue; }
        S.fleet[signer] = { found: new Date().toISOString(), markets: [market], located: Date.now() };
        added++;
      }
    }
  };
  try {
    // newest first, down to where the last pass stopped
    const fresh = await rpc('getSignaturesForAddress', [KLEND, { limit: 1000, ...(S.newest ? { until: S.newest } : {}) }]);
    if (fresh.length) S.newest = fresh[0].signature;
    await take(fresh);
    if (Date.now() < until) {
      const older = await rpc('getSignaturesForAddress', [KLEND, { limit: 1000, ...(S.back ? { before: S.back } : {}) }]);
      if (older.length) S.back = older[older.length - 1].signature;
      await take(older);
    }
  } catch (e) { console.warn('discover', e.message); }
  delete S.seen; // older state kept every signature read; the two cursors above replace it
  console.log(`  discovered ${added} borrowers (fleet ${Object.keys(S.fleet).length})`);
}

/** CoinGecko prices now: by coin id where listed, else on-chain token price. */
async function livePrices(mints) {
  const out = {};
  const idOf = Object.fromEntries(Object.values(M.assets).filter((a) => a.cg).map((a) => [a.mint, a.cg.id]));
  const listed = mints.filter((m) => idOf[m]);
  for (let i = 0; i < listed.length; i += 100) {
    const chunk = listed.slice(i, i + 100);
    const j = await get(`${CG}/simple/price?ids=${[...new Set(chunk.map((m) => idOf[m]))].join(',')}&vs_currencies=usd&include_last_updated_at=true`);
    for (const m of chunk) if (j[idOf[m]]?.usd) out[m] = { usd: j[idOf[m]].usd, at: j[idOf[m]].last_updated_at, src: 'coingecko' };
  }
  const rest = mints.filter((m) => !out[m]);
  for (let i = 0; i < rest.length; i += 30) {
    try {
      const j = await get(`${GT}/simple/networks/solana/token_price/${rest.slice(i, i + 30).join(',')}`);
      for (const [m, v] of Object.entries(j.data?.attributes?.token_prices ?? {})) if (Number(v) > 0) out[m] = { usd: Number(v), src: 'geckoterminal' };
    } catch (e) { console.warn('onchain prices', e.message); }
  }
  return out;
}

async function pass(n) {
  const started = Date.now();
  await signups();
  await discover();
  console.log(`pass ${n}: ${Object.keys(S.watched).length} watched, ${Object.keys(S.fleet).length} in the fleet`);

  // Read every position, four wallets at a time: watched wallets first, then the fleet.
  const positions = [];
  const wallets = [...Object.keys(S.watched).map((w) => [w, S.watched[w], true]), ...Object.keys(S.fleet).filter((w) => !S.watched[w]).map((w) => [w, S.fleet[w], false])];
  const seenObl = new Set();
  const read = async ([wallet, entry, watched]) => {
    let borrows = false;
    for (const market of await locate(wallet, entry)) {
      const mk = byMarket[market];
      if (!mk) continue;
      try {
        for (const o of await obligations(market, wallet)) {
          if (!(Number(o.refreshedStats?.userTotalBorrow) > 1)) continue;
          borrows = true;
          if (seenObl.has(o.obligationAddress)) continue;
          seenObl.add(o.obligationAddress);
          positions.push({ pos: toPosition(o, mk, mk.terms), watched });
        }
      } catch (e) { console.warn(`  ${short(wallet)} ${mk.name}: ${e.message}`); borrows = true; }
    }
    if (!borrows && !watched) delete S.fleet[wallet]; // a lender, or a loan since repaid
  };
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < wallets.length && Date.now() - started < (TICK_MIN - 1.5) * 60_000) await read(wallets[next++]);
  }));

  const mints = [...new Set(positions.flatMap(({ pos }) => [...pos.deposits, ...pos.borrows].map((x) => x.mint)))];
  const [live, oracle] = await Promise.all([livePrices(mints), oraclePrices()]);
  for (const m of mints) if (isStable(m) && !live[m]) live[m] = { usd: 1, src: 'peg' };

  const assessed = positions.map(({ pos, watched }) => ({ ...assess(pos, history, live, oracle), watched }));
  assessed.sort((a, b) => LEVELS.indexOf(b.verdict.level) - LEVELS.indexOf(a.verdict.level) || a.cushion - b.cushion);

  // A wallet that just signed up hears about every loan once, whatever its level.
  for (const [wallet, w] of Object.entries(S.watched)) {
    if (!w.fresh?.length) continue;
    const mine = assessed.filter((a) => a.owner === wallet);
    for (const a of mine) {
      const note = write(a);
      for (const topic of w.fresh) await push(topic, { title: titleOf(a), text: note.text, level: a.verdict.level, click: `${SITE}#w=${a.owner}&o=${a.obligation}` }).catch((e) => console.warn('push', e.message));
      log({ kind: 'level', obligation: a.obligation, owner: a.owner, market: a.marketName, from: null, to: a.verdict.level, note: note.text, cushion: a.cushion, debtUsd: a.debtUsd, watched: true, first: true });
      S.levels[a.obligation] = a.verdict.level;
    }
    if (mine.length || !w.markets?.length) delete w.fresh;
  }

  // Act on changes: a note, and a push to every phone watching that wallet.
  for (const a of assessed) {
    const was = S.levels[a.obligation];
    const now = a.verdict.level;
    S.calmer ??= {};
    if (was === now) { delete S.calmer[a.obligation]; continue; }
    // Worse news goes out at once; better news only once it has held for two passes, so a loan
    // sitting on a threshold does not ring the phone every five minutes.
    if (was && LEVELS.indexOf(now) < LEVELS.indexOf(was) && (S.calmer[a.obligation] = (S.calmer[a.obligation] ?? 0) + 1) < 2) continue;
    delete S.calmer[a.obligation];
    S.levels[a.obligation] = now;
    if (!was && !a.watched && now === 'calm') continue; // a new calm fleet loan is not news
    const note = write(a);
    const click = `${SITE}#w=${a.owner}&o=${a.obligation}`;
    log({ kind: 'level', obligation: a.obligation, owner: a.owner, market: a.marketName, from: was ?? null, to: now, note: note.text, cushion: a.cushion, debtUsd: a.debtUsd, watched: a.watched });
    for (const topic of S.watched[a.owner]?.topics ?? []) {
      try { await push(topic, { title: titleOf(a), text: note.text, level: now, click }); } catch (e) { console.warn('push', e.message); }
    }
  }

  // Rescue transactions, built now by Kamino's API for each owner to sign later. Browsers cannot
  // call that API (no CORS), so the agent prepares them; the page refreshes the blockhash.
  const TX = await readJson('data/tx.json', {});
  const keep = new Set();
  for (const [i, a] of assessed.entries()) {
    if (a.verdict.level === 'calm' || (!a.watched && i >= 30) || Date.now() - started > (TICK_MIN - 0.5) * 60_000) continue;
    keep.add(a.obligation);
    const prev = TX[a.obligation];
    const entry = { built: new Date().toISOString(), owner: a.owner, market: a.market };
    for (const [kind, opt, legs] of [['repay', a.rescue.repay[0], a.borrows], ['deposit', a.rescue.deposit[0], a.deposits]]) {
      if (!opt) continue;
      const leg = legs.find((x) => x.mint === opt.mint);
      const px = live[opt.mint]?.usd ?? oracle[opt.mint]?.usd;
      if (!leg || !px) continue;
      const amount = Number(((opt.usd / px) * 1.01).toPrecision(6));
      const same = prev?.[kind] && prev[kind].reserve === leg.reserve && Math.abs(prev[kind].amount / amount - 1) < 0.02 && Date.now() - Date.parse(prev.built) < 6 * 3600_000;
      if (same) { entry[kind] = prev[kind]; continue; }
      try {
        const tx = await buildTx(kind, { wallet: a.owner, market: a.market, reserve: leg.reserve, amount });
        entry[kind] = { reserve: leg.reserve, mint: opt.mint, symbol: opt.symbol, amount, usd: opt.usd, tx };
      } catch (e) { console.warn(`  ${kind} tx ${short(a.owner)}: ${e.message}`); }
    }
    if (entry.repay || entry.deposit) TX[a.obligation] = entry;
  }
  for (const k of Object.keys(TX)) if (!keep.has(k)) delete TX[k];
  await writeJson('data/tx.json', TX);

  S.updated = new Date().toISOString();
  S.passes = (S.passes ?? 0) + 1;
  const board = assessed.filter((a) => a.debtUsd >= 100);
  await writeJson('data/board.json', {
    updated: S.updated, pass: S.passes,
    counts: { fleet: Object.keys(S.fleet).length, watched: Object.keys(S.watched).length, loans: board.length, debtUsd: Math.round(board.reduce((x, a) => x + a.debtUsd, 0)) },
    levels: Object.fromEntries(LEVELS.map((l) => [l, board.filter((a) => a.verdict.level === l).length])),
    loans: board.slice(0, 60).map(({ watched, ...a }) => ({ ...a, watched: !!watched })),
    prices: live,
  });
  await writeJson('data/state.json', S);
  await writeJson('data/log.json', LOG);
  console.log(`pass ${S.passes}: ${assessed.length} loans, ${board.filter((a) => a.verdict.level !== 'calm').length} not calm, ${((Date.now() - started) / 1000).toFixed(0)}s`);
}

let n = 0;
do {
  const t = Date.now();
  try { await pass(n++); } catch (e) { console.error('pass failed:', e.message); }
  if (process.env.COMMIT_EVERY && (n === 1 || n % Number(process.env.COMMIT_EVERY) === 0)) {
    const { execSync } = await import('node:child_process');
    try { execSync('sh scripts/commit.sh', { stdio: 'inherit' }); } catch { /* next time */ }
  }
  const wait = TICK_MIN * 60_000 - (Date.now() - t);
  if (loopMin && Date.now() - t0 + wait < loopMin * 60_000 && wait > 0) await sleep(wait);
} while (loopMin && Date.now() - t0 < loopMin * 60_000 - TICK_MIN * 60_000);
