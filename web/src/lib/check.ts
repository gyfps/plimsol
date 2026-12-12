// Checking a wallet in the browser with the agent's own code: Kamino obligations, CoinGecko
// prices now, the agent's year of CoinGecko history, and the same assessment.

import { obligations, oraclePrices, toPosition } from '../../../scripts/kamino.mjs';
import { assess } from '../../../scripts/assess.mjs';
import { isStable } from '../../../scripts/risk.mjs';
import type { Assessment, Board, History, Markets } from './data';

const CG = 'https://api.coingecko.com/api/v3';
export const RPCS = ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'];

/** CoinGecko price now for each mint, by coin id; the agent's last prices fill any gap. */
async function livePrices(mints: string[], M: Markets, board: Board | null) {
  const out: Record<string, { usd: number; src: string }> = {};
  const idOf: Record<string, string> = {};
  for (const m of mints) { const id = M.assets[m]?.cg?.id; if (id) idOf[m] = id; }
  const ids = [...new Set(Object.values(idOf))];
  if (ids.length) {
    try {
      const j = await (await fetch(`${CG}/simple/price?ids=${ids.join(',')}&vs_currencies=usd`)).json();
      for (const [m, id] of Object.entries(idOf)) if (j[id]?.usd) out[m] = { usd: j[id].usd, src: 'coingecko' };
    } catch { /* fall back below */ }
  }
  for (const m of mints) {
    if (!out[m] && board?.prices[m]) out[m] = board.prices[m];
    if (!out[m] && isStable(m)) out[m] = { usd: 1, src: 'peg' };
  }
  return out;
}

export async function checkWallet(wallet: string, M: Markets, H: History, board: Board | null, onProgress?: (done: number, total: number) => void): Promise<Assessment[]> {
  const raw: { o: unknown; mk: Markets['markets'][number] }[] = [];
  let done = 0;
  const queue = [...M.markets];
  const worker = async () => {
    for (let mk = queue.shift(); mk; mk = queue.shift()) {
      try { for (const o of await obligations(mk.market, wallet)) raw.push({ o, mk }); } catch { /* skip market */ }
      onProgress?.(++done, M.markets.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const positions = raw
    .filter(({ o }) => Number((o as { refreshedStats?: { userTotalBorrow?: string } }).refreshedStats?.userTotalBorrow) > 0)
    .map(({ o, mk }) => toPosition(o, mk, mk.terms));
  if (!positions.length) return [];
  const mints = [...new Set(positions.flatMap((p: { deposits: { mint: string }[]; borrows: { mint: string }[] }) => [...p.deposits, ...p.borrows].map((x) => x.mint)))] as string[];
  const [live, oracle] = await Promise.all([livePrices(mints, M, board), oraclePrices().catch(() => ({}))]);
  const history = Object.fromEntries(Object.entries(H.series).map(([m, s]) => [m, s.d]));
  return positions.map((p: unknown) => assess(p, history, live, oracle) as Assessment)
    .sort((a, b) => a.cushion - b.cushion);
}


export async function send(signedB64: string): Promise<string> {
  let last: unknown;
  for (const url of RPCS) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: [signedB64, { encoding: 'base64', skipPreflight: false, maxRetries: 5 }] }) });
      const j = await r.json();
      if (j.result) return j.result;
      throw new Error(j.error?.message ?? 'not sent');
    } catch (e) { last = e; }
  }
  throw last instanceof Error ? last : new Error('not sent');
}

export async function confirm(sig: string, timeoutMs = 60_000): Promise<'confirmed' | 'failed' | 'unknown'> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(RPCS[0], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSignatureStatuses', params: [[sig]] }) });
      const s = (await r.json()).result?.value?.[0];
      if (s?.err) return 'failed';
      if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return 'confirmed';
    } catch { /* retry */ }
    await new Promise((res) => setTimeout(res, 2000));
  }
  return 'unknown';
}

/**
 * A transaction Kamino built earlier, made signable now: its recent blockhash is replaced with a
 * fresh one. Nothing else changes, and nothing is signed yet, so the swap is safe.
 */
export async function withFreshBlockhash(txB64: string): Promise<Uint8Array> {
  const tx = Uint8Array.from(atob(txB64), (c) => c.charCodeAt(0));
  const r = await fetch(RPCS[0], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [{ commitment: 'confirmed' }] }) });
  const hash = base58(( await r.json()).result.value.blockhash);
  const cu16 = (at: number): [number, number] => { let v = 0, s = 0, i = at; for (;;) { const b = tx[i++]; v |= (b & 0x7f) << s; if (!(b & 0x80)) return [v, i]; s += 7; } };
  let [sigs, o] = cu16(0);
  o += sigs * 64;
  if (tx[o] & 0x80) o += 1; // versioned message
  o += 3; // header
  const [keys, k] = cu16(o);
  const at = k + keys * 32;
  tx.set(hash, at);
  return tx;
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(ALPHABET.indexOf(c));
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) { out[i] = Number(n & 255n); n >>= 8n; }
  return out;
}

export interface Prepared { built: string; owner: string; market: string; repay?: Leg; deposit?: Leg }
interface Leg { reserve: string; mint: string; symbol: string; amount: number; usd: number; tx: string }
export const loadPrepared = async (): Promise<Record<string, Prepared>> => {
  try { return await (await fetch(`https://raw.githubusercontent.com/gyfps/plimsol/main/data/tx.json?t=${Math.floor(Date.now() / 60_000)}`)).json(); } catch { return {}; }
};
