// One loan, the way the agent sees it: what it holds and owes, how close the line is, what a year
// of CoinGecko price moves would have done to it, whether Kamino's oracle agrees with CoinGecko,
// and the rescue, built by Kamino and signed by the owner's wallet.

import { useState } from 'react';
import { LEVEL_NAME, type Assessment } from '../lib/data';
import { Gauge } from './Gauge';
import { confirm, send, withFreshBlockhash, type Prepared } from '../lib/check';
import { bytesToB64, signAll, type Connected } from '../lib/wallet';
import { template } from '../../../scripts/note.mjs';

const pct = (x: number | null | undefined, d = 1) => (x == null || !isFinite(x) ? '—' : `${(x * 100).toFixed(d)}%`);
const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e4 ? `$${(x / 1e3).toFixed(1)}k` : `$${x.toLocaleString('en-US', { maximumFractionDigits: x < 100 ? 2 : 0 })}`);
const price = (x: number) => (x >= 1000 ? `$${Math.round(x).toLocaleString('en-US')}` : x >= 1 ? `$${x.toFixed(2)}` : `$${x.toPrecision(3)}`);
const date = (day: number) => new Date(day * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function Loan({ a, conn, prepared }: { a: Assessment; conn: Connected | null; prepared?: Prepared }) {
  const legs = (xs: Assessment['deposits']) => xs.map((x) => `${usd(x.usd)} ${x.symbol}`).join(' + ');
  const gaps = a.oracle.filter((o) => o.gap != null && Math.abs(o.gap) > 0.005);
  return (
    <article className={`loan ${a.verdict.level}`} id={`o-${a.obligation}`}>
      <header className="loan-head">
        <div>
          <h3>{legs(a.deposits)} <span className="against">against</span> {legs(a.borrows)}</h3>
          <p className="sub">{a.marketName}{/market$/i.test(a.marketName) ? '' : ' market'}, {a.kind?.toLowerCase() ?? 'vanilla'} position, obligation{' '}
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
        <Rescue a={a} conn={conn} prepared={prepared} />
      </div>
    </article>
  );
}

function Rescue({ a, conn, prepared }: { a: Assessment; conn: Connected | null; prepared?: Prepared }) {
  const [state, setState] = useState<{ step: 'idle' | 'signing' | 'sending' | 'done' | 'error'; msg?: string; sig?: string }>({ step: 'idle' });
  const owner = conn?.address === a.owner;
  const opts = [
    a.rescue.repay[0] && { kind: 'repay' as const, ...a.rescue.repay[0], ready: prepared?.repay },
    a.rescue.deposit[0] && { kind: 'deposit' as const, all: false, ...a.rescue.deposit[0], ready: prepared?.deposit },
  ].filter(Boolean) as { kind: 'repay' | 'deposit'; symbol: string; usd: number; all: boolean; ready?: Prepared['repay'] }[];
  const go = async (txB64: string) => {
    if (!conn) return;
    try {
      setState({ step: 'signing' });
      const tx = await withFreshBlockhash(txB64);
      const [signed] = await signAll(conn, [tx]);
      setState({ step: 'sending' });
      const sig = await send(bytesToB64(signed));
      const c = await confirm(sig);
      setState({ step: c === 'failed' ? 'error' : 'done', sig, msg: c === 'failed' ? 'The transaction failed on chain.' : undefined });
    } catch (e) { setState({ step: 'error', msg: (e as Error).message }); }
  };
  const built = prepared && new Date(prepared.built).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return (
    <aside className="rescue">
      <h4>Rescue</h4>
      {opts.length ? (
        <>
          <p className="small">Smallest change that would have kept this loan above the line through every week of the past year, with a 3% margin:</p>
          <ul>
            {opts.map((o) => (
              <li key={o.kind}>
                <span>{o.kind === 'repay' ? 'Repay' : 'Add'} <b>{usd(o.usd)}</b> of {o.symbol}{o.kind === 'repay' && o.all ? ' (all of it)' : ''}
                  {o.ready && <small className="muted"> {o.ready.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })} {o.ready.symbol}</small>}</span>
                {o.ready && owner && <button onClick={() => go(o.ready!.tx)} disabled={state.step === 'signing' || state.step === 'sending'}>{o.kind === 'repay' ? 'Sign repayment' : 'Sign deposit'}</button>}
              </li>
            ))}
          </ul>
          {prepared
            ? <p className="small muted">Built by Kamino's API for this wallet at {built}; the page puts a fresh blockhash on it and your wallet signs. Plimsol never holds a key.{!conn && ' Connect the owner\'s wallet to sign.'}{conn && !owner && ' The connected wallet does not own this loan.'}</p>
            : <p className="small muted">The agent prepares the transaction for loans it watches. Have it watch this wallet below, or repay in <a href="https://app.kamino.finance" target="_blank" rel="noreferrer">Kamino</a>.</p>}
          {state.step !== 'idle' && (
            <p className={`small ${state.step === 'error' ? 'bad' : ''}`}>
              {{ signing: 'Waiting for your wallet…', sending: 'Sending to Solana…', done: 'Done.', error: state.msg ?? 'Something went wrong.' }[state.step]}
              {state.sig && <> <a href={`https://solscan.io/tx/${state.sig}`} target="_blank" rel="noreferrer">View the transaction</a></>}
            </p>
          )}
        </>
      ) : <p className="small">Nothing to do: no week of the past year takes this loan to its line.</p>}
    </aside>
  );
}
