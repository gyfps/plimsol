// What the agent commits (data/*.json), and the shapes the page works with.

export type Level = 'calm' | 'watch' | 'act' | 'liquidatable';
export interface Leg { reserve: string; mint: string; symbol: string; usd: number; liq?: number; bf?: number }
export interface Window { windows: number; liquidated: number; share: number; worst: { day: number; health: number } }
export interface Assessment {
  obligation: string; owner: string; market: string; marketName: string; kind: string; group: number;
  deposits: Leg[]; borrows: Leg[]; collateralUsd: number; debtUsd: number;
  kamino: { ltv: number; liquidationLtv: number; deposit: number; borrow: number; adjustedBorrow: number; liquidationLimit: number; updatedSlot: number };
  health: number; cushion: number;
  lines: { mint: string; symbol: string; price: number; at: number; move: number; side: 'collateral' | 'debt' }[];
  oracle: { mint: string; symbol: string; kamino: number | null; coingecko: number | null; gap: number | null }[];
  history: { from: number | null; to: number | null; days: number; assets: number };
  day1: Window | null; week: Window | null;
  rescue: { repay: { mint: string; symbol: string; usd: number; all: boolean }[]; deposit: { mint: string; symbol: string; usd: number }[] };
  verdict: { level: Level; why: string };
  watched?: boolean;
}
export interface Board {
  updated: string; pass: number;
  counts: { fleet: number; watched: number; loans: number; debtUsd: number };
  levels: Record<Level, number>;
  loans: Assessment[];
  prices: Record<string, { usd: number; src: string }>;
}
export interface LogEvent { at: string; kind: 'level' | 'signup'; obligation?: string; owner?: string; wallet?: string; market?: string; from?: Level | null; to?: Level; note?: string; by?: string; cushion?: number; debtUsd?: number; watched?: boolean }
export interface Market { market: string; name: string; primary: boolean; borrowUsd: number; reserves: Record<string, { mint: string; symbol: string; borrowApy: number; supplyApy: number }>; terms: Record<string, Record<string, { liq: number; ltv: number; bf: Record<string, number> }>> }
export interface Asset { mint: string; symbol: string; oracle: number | null; cg: { id: string; name: string; image: string; usd: number } | null }
export interface Markets { updated: string; markets: Market[]; assets: Record<string, Asset> }
export interface History { updated: string; series: Record<string, { src: string; id?: string; pool?: string; d: [number, number][] }> }

const RAW = 'https://raw.githubusercontent.com/gyfps/plimsol/main/data';
async function getJson<T>(name: string): Promise<T> {
  const local = import.meta.env.DEV || new URLSearchParams(location.search).has('local');
  const url = local ? `./data/${name}` : `${RAW}/${name}?t=${Math.floor(Date.now() / 60_000)}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}
export const loadBoard = () => getJson<Board>('board.json');
export const loadLog = () => getJson<{ events: LogEvent[] }>('log.json').catch(() => ({ events: [] as LogEvent[] }));
export const loadMarkets = () => getJson<Markets>('markets.json');
export const loadHistory = () => getJson<History>('history.json');
export const LEVEL_NAME = { calm: 'Calm', watch: 'Watch', act: 'Act now', liquidatable: 'Liquidatable' } as const;
