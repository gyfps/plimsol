import { describe, expect, it } from 'vitest';
import { align, cushion, health, liquidationPrice, replay, rescue, verdict } from '../../../scripts/risk.mjs';
import { toPosition } from '../../../scripts/kamino.mjs';
import { facts, grounded, numbersIn, template } from '../../../scripts/note.mjs';
import { assess } from '../../../scripts/assess.mjs';

const SOL = 'So11111111111111111111111111111111111111112';
const JITO = 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const loan = (debt: number) => ({
  deposits: [{ mint: SOL, symbol: 'SOL', usd: 10_000, liq: 0.8 }],
  borrows: [{ mint: USDC, symbol: 'USDC', usd: debt, bf: 1 }],
});
// A year of SOL swinging ±30% around $100.
const days = [...Array(366).keys()];
const solYear = days.map((d) => [d, 100 * (1 + 0.3 * Math.sin(d / 9))] as [number, number]);

describe('the line', () => {
  it('measures health, cushion and the liquidation price', () => {
    const p = loan(6000);
    expect(health(p)).toBeCloseTo(8000 / 6000, 10);
    expect(cushion(p)).toBeCloseTo(0.25, 10);
    expect(liquidationPrice(p, SOL, 100)).toBeCloseTo(75, 8);
  });
  it('prices the debt side too: a SOL debt against USDC is liquidated when SOL rises', () => {
    const p = { deposits: [{ mint: USDC, symbol: 'USDC', usd: 10_000, liq: 0.85 }], borrows: [{ mint: SOL, symbol: 'SOL', usd: 5000, bf: 1 }] };
    expect(liquidationPrice(p, SOL, 100)).toBeCloseTo(170, 8);
  });
});

describe('the replay', () => {
  it('counts the past windows that would liquidate today\'s loan', () => {
    const al = align({ [SOL]: solYear }, [SOL, USDC]);
    const safe = replay(loan(6000), al, 7)!;
    const risky = replay(loan(7000), al, 7)!;
    expect(safe.liquidated).toBe(0);
    expect(risky.liquidated).toBeGreaterThan(50);
    expect(risky.worst.health).toBeLessThan(1);
  });
  it('moves correlated assets together: JitoSOL against SOL only cares about their drift', () => {
    const jito = solYear.map(([d, v]) => [d, v * 1.3 * (1 + d * 0.00015)] as [number, number]); // accrues against SOL
    const p = { deposits: [{ mint: JITO, symbol: 'JitoSOL', usd: 10_000, liq: 0.92 }], borrows: [{ mint: SOL, symbol: 'SOL', usd: 9000, bf: 1 }] };
    const w = replay(p, align({ [SOL]: solYear, [JITO]: jito }, [SOL, JITO]), 7)!;
    expect(w.liquidated).toBe(0); // a ±30% SOL year does nothing to a SOL-on-SOL loan
  });
  it('finds the smallest rescue that survives every window, with margin', () => {
    const al = align({ [SOL]: solYear }, [SOL, USDC]);
    const p = loan(7000);
    const r = rescue(p, replay(p, al, 7));
    const repaid = { ...p, borrows: [{ ...p.borrows[0], usd: 7000 - r.repay[0].usd }] };
    const after = replay(repaid, al, 7)!;
    expect(after.liquidated).toBe(0);
    expect(after.worst.health).toBeCloseTo(1.03, 6);
    const added = { ...p, deposits: [{ ...p.deposits[0], usd: 10_000 + r.deposit[0].usd }] };
    expect(replay(added, al, 7)!.worst.health).toBeCloseTo(1.03, 6);
  });
  it('calls the level by rule', () => {
    const al = align({ [SOL]: solYear }, [SOL, USDC]);
    const v = (debt: number) => verdict(loan(debt), replay(loan(debt), al, 1), replay(loan(debt), al, 7)).level;
    expect(v(4000)).toBe('calm');
    expect(v(7000)).toBe('watch');
    expect(v(7500)).toBe('act');
    expect(v(8100)).toBe('liquidatable');
  });
});

describe('a Kamino obligation', () => {
  // Shape of GET /kamino-market/{market}/users/{wallet}/obligations, trimmed; values are 2^60 fixed point.
  const SF = 2 ** 60;
  const o = {
    obligationAddress: 'Obl1gation1111111111111111111111111111111111', humanTag: 'Vanilla',
    state: {
      owner: 'Owner11111111111111111111111111111111111111', elevationGroup: '0', lastUpdate: { slot: '1' },
      deposits: [{ depositReserve: 'ResSol', marketValueSf: String(9000 * SF) }, { depositReserve: '11111111111111111111111111111111', marketValueSf: '0' }],
      borrows: [{ borrowReserve: 'ResUsdc', marketValueSf: String(5000 * SF), borrowFactorAdjustedMarketValueSf: String(5000 * SF) }],
    },
    refreshedStats: { userTotalDeposit: '10000', userTotalBorrow: '5000', userTotalBorrowBorrowFactorAdjusted: '5000', borrowLiquidationLimit: '8000', loanToValue: '0.5', liquidationLtv: '0.8' },
  };
  const mk = { market: 'Mkt', name: 'Main', reserves: { ResSol: { mint: SOL, symbol: 'SOL' }, ResUsdc: { mint: USDC, symbol: 'USDC' } } };
  it('becomes a position sized to what Kamino reports now', () => {
    const p = toPosition(o, mk, { ResSol: { 0: { liq: 0.75, ltv: 0.7, bf: {} } } });
    expect(p.deposits).toHaveLength(1);
    expect(p.deposits[0].usd).toBeCloseTo(10_000, 6); // repriced from the stored 9000
    expect(p.deposits[0].liq).toBeCloseTo(0.8, 10); // calibrated to Kamino's own limit
    expect(health(p)).toBeCloseTo(1.6, 10);
  });
});

describe('the words', () => {
  const al = { [SOL]: solYear };
  const a = assess({ ...loan(7500), obligation: 'O', owner: 'W', market: 'M', marketName: 'Main', kind: 'Vanilla', group: 0, kamino: { ltv: 0.75, liquidationLtv: 0.8 } },
    al, { [SOL]: { usd: 100 } }, { [SOL]: { usd: 100 }, [USDC]: { usd: 1 } });
  it('writes a note from the facts only', () => {
    const t = template(a);
    expect(grounded(t, facts(a)).ok).toBe(true);
    expect(t).toMatch(/liquidation at \$93\.75/);
  });
  it('rejects a draft with a number that is not in the facts', () => {
    expect(numbersIn('Repay $1,234 now, 12.5% left')).toEqual(['$1234', '12.5%']);
    expect(grounded('SOL could fall 40% tomorrow.', facts(a)).ok).toBe(false);
  });
});
