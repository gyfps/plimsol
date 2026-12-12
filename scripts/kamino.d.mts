export const KAMINO: string;
export const KLEND: string;
export const MAIN_MARKET: string;
export function markets(): Promise<any[]>;
export function terms(market: string): Promise<any>;
export function oraclePrices(): Promise<Record<string, { usd: number; symbol: string; status: string }>>;
export function obligations(market: string, wallet: string, opts?: { tries?: number; signal?: AbortSignal }): Promise<any[]>;
export function toPosition(o: any, mk: any, terms: any): any;
export function buildTx(kind: 'repay' | 'deposit', args: { wallet: string; market: string; reserve: string; amount: string | number }): Promise<string>;
