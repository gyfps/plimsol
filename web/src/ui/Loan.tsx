// One loan, the way the agent sees it: what it holds and owes, how close the line is, what a year
// of CoinGecko price moves would have done to it, whether Kamino's oracle agrees with CoinGecko,
// and the rescue, built by Kamino and signed by the owner's wallet.

import { useState } from 'react';
import type { Assessment } from '../lib/data';
import { Gauge } from './Gauge';
import { buildTx, confirm, send } from '../lib/check';
import { b64ToBytes, bytesToB64, signAll, type Connected } from '../lib/wallet';
import { template } from '../../../scripts/note.mjs';

const pct = (x: number | null | undefined, d = 1) => (x == null || !isFinite(x) ? '—' : `${(x * 100).toFixed(d)}%`);
const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e4 ? `$${(x / 1e3).toFixed(1)}k` : `$${x.toLocaleString('en-US', { maximumFractionDigits: x < 100 ? 2 : 0 })}`);
const price = (x: number) => (x >= 100 ? `$${x.toFixed(2)}` : x >= 1 ? `$${x.toFixed(3)}` : `$${x.toPrecision(4)}`);
const date = (day: number) => new Date(day * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const LEVEL_NAME = { calm: 'Calm', watch: 'Watch', act: 'Act now', liquidatable: 'Liquidatable' } as const;

export function Loan({ a, conn }: { a: Assessment; conn: Connected | null }) {
  const legs = (xs: Assessment['deposits']) => xs.map((x) => `${usd(x.usd)} ${x.symbol}`).join(' + ');
  const gaps = a.oracle.filter((o) => o.gap != null && Math.abs(o.gap) > 0.005);
  return (
    <article className={`loan ${a.verdict.level}`} id={`o-${a.obligation}`}>
      <header className="loan-head">
        <div>
          <h3>{legs(a.deposits)} <span className="against">against</span> {legs(a.borrows)}</h3>
          <p className="sub">{a.marketName} market, {a.kind?.toLowerCase() ?? 'vanilla'} position, obligation{' '}
            <a href={`https://solscan.io/account/${a.obligation}`} target="_blank" rel="noreferrer">{a.obligation.slice(0, 4)}…{a.obligation.slice(-4)}</a></p>
        </div>
        <span className={`level ${a.verdict.level}`}>{LEVEL_NAME[a.verdict.level]}</span>
      </header>
      <p className="note">{template(a)}</p>
      <Gauge a={a} />
      <div className="loan-grid">
        <dl className="facts">
          <dt>Debt uses</dt><dd>{pct(1 / a.health)} of the liquidation limit (Kamino LTV {pct(a.kamino.ltv)}, liquidated at {pct(a.kamino.liquidationLtv)})</dd>
          <dt>Cushion</dt><dd>collateral can lose {pct(a.cushion)} against the debt</dd>
          {a.lines.map((l) => (
            <span key={l.mint} className="contents">
              <dt>{l.symbol}</dt><dd>{price(l.price)} now, liquidation at <b>{price(l.at)}</b> ({l.move > 0 ? '+' : ''}{pct(l.move)})</dd>
            </span>
          ))}
          <dt>Past year, 1 day</dt><dd>{a.day1 ? <>{a.day1.liquidated} of {a.day1.windows} moves would liquidate it; worst from {date(a.day1.worst.day)}</> : 'no history'}</dd>
          <dt>Past year, 7 days</dt><dd>{a.week ? <>{a.week.liquidated} of {a.week.windows} moves would liquidate it; worst from {date(a.week.worst.day)}</> : 'no history'}</dd>
          <dt>Oracle check</dt>
          <dd>{gaps.length ? gaps.map((o) => <span key={o.mint} className="bad">{o.symbol}: Kamino {price(o.kamino!)} vs CoinGecko {price(o.coingecko!)} ({o.gap! > 0 ? '+' : ''}{pct(o.gap, 2)}). </span>)
            : 'Kamino\'s oracle agrees with CoinGecko within 0.5% on every asset.'}</dd>
        </dl>
        <Rescue a={a} conn={conn} />
      </div>
    </article>
  );
}

function Rescue({ a, conn }: { a: Assessment; conn: Connected | null }) {
  const [state, setState] = useState<{ step: 'idle' | 'building' | 'signing' | 'sending' | 'done' | 'error'; msg?: string; sig?: string }>({ step: 'idle' });
  const options = [
    ...a.rescue.repay.slice(0, 2).map((r) => ({ kind: 'repay' as const, ...r, reserve: a.borrows.find((b) => b.mint === r.mint)!.reserve })),
    ...a.rescue.deposit.slice(0, 1).map((d) => ({ kind: 'deposit' as const, all: false, ...d, reserve: a.deposits.find((x) => x.mint === d.mint)!.reserve })),
  ];
  const owner = conn?.address === a.owner;
  const go = async (o: (typeof options)[number]) => {
    if (!conn) return;
    try {
      setState({ step: 'building' });
      const legs = o.kind === 'repay' ? a.borrows : a.deposits;
      const leg = legs.find((x) => x.mint === o.mint)!;
      const px = a.lines.find((l) => l.mint === o.mint)?.price ?? a.oracle.find((x) => x.mint === o.mint)?.kamino ?? 1;
      const amount = (o.usd / px) * 1.01; // a little over, prices move while you sign
      const tx = await buildTx(o.kind, { wallet: conn.address, market: a.market, reserve: leg.reserve, amount: amount.toPrecision(8) });
      setState({ step: 'signing' });
      const [signed] = await signAll(conn, [b64ToBytes(tx)]);
      setState({ step: 'sending' });
      const sig = await send(bytesToB64(signed));
      const c = await confirm(sig);
      setState({ step: c === 'failed' ? 'error' : 'done', sig, msg: c === 'failed' ? 'The transaction failed on chain.' : undefined });
    } catch (e) { setState({ step: 'error', msg: (e as Error).message }); }
  };
  return (
    <aside className="rescue">
      <h4>Rescue</h4>
      {options.length ? (
        <>
          <p className="small">Smallest change that would have kept this loan above the line through every week of the past year, with a 3% margin:</p>
          <ul>
            {options.map((o) => (
              <li key={o.kind + o.mint}>
                <span>{o.kind === 'repay' ? 'Repay' : 'Add'} <b>{usd(o.usd)}</b> of {o.symbol}{o.kind === 'repay' && o.all ? ' (all of it)' : ''}</span>
                {owner && <button onClick={() => go(o)} disabled={state.step !== 'idle' && state.step !== 'error' && state.step !== 'done'}>{o.kind === 'repay' ? 'Repay' : 'Add collateral'}</button>}
              </li>
            ))}
          </ul>
          {!conn && <p className="small muted">Connect the owner's wallet to sign it. Kamino builds the transaction; Plimsol never holds keys.</p>}
          {conn && !owner && <p className="small muted">The connected wallet does not own this loan.</p>}
          {state.step !== 'idle' && (
            <p className={`small ${state.step === 'error' ? 'bad' : ''}`}>
              {{ building: 'Kamino is building the transaction…', signing: 'Waiting for your wallet…', sending: 'Sending to Solana…', done: 'Done.', error: state.msg ?? 'Something went wrong.' }[state.step]}
              {state.sig && <> <a href={`https://solscan.io/tx/${state.sig}`} target="_blank" rel="noreferrer">View the transaction</a></>}
            </p>
          )}
        </>
      ) : <p className="small">Nothing to do: no week of the past year takes this loan to its line.</p>}
    </aside>
  );
}
