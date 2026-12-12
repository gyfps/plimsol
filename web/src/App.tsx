import { useEffect, useMemo, useState } from 'react';
import type { Wallet as StdWallet } from '@wallet-standard/base';
import { LEVEL_NAME, loadBoard, loadHistory, loadLog, loadMarkets, type Assessment, type Board, type History, type LogEvent, type Markets } from './lib/data';
import { checkWallet, loadPrepared, type Prepared } from './lib/check';
import { connect, disconnect, onWallets, type Connected } from './lib/wallet';
import { Logo, Mark } from './ui/Logo';
import { Gauge } from './ui/Gauge';
import { Loan } from './ui/Loan';
import { Watch } from './ui/Watch';

const isAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const syms = (xs: { symbol: string }[]) => (xs.length > 3 ? `${xs.slice(0, 2).map((x) => x.symbol).join(' + ')} + ${xs.length - 2} more` : xs.map((x) => x.symbol).join(' + '));
const usd = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x).toLocaleString('en-US')}`);
const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const hashParams = () => new URLSearchParams(location.hash.slice(1));

export default function App() {
  const [board, setBoard] = useState<Board | null>(null);
  const [log, setLog] = useState<LogEvent[]>([]);
  const [M, setM] = useState<Markets | null>(null);
  const [H, setH] = useState<History | null>(null);
  const [err, setErr] = useState('');
  const [input, setInput] = useState(() => hashParams().get('w') ?? '');
  const [wallet, setWallet] = useState(() => (isAddress(hashParams().get('w') ?? '') ? hashParams().get('w')! : ''));
  const [loans, setLoans] = useState<{ wallet: string; list?: Assessment[]; err?: string; progress?: [number, number] } | null>(null);
  const [wallets, setWallets] = useState<StdWallet[]>([]);
  const [conn, setConn] = useState<Connected | null>(null);
  const [prepared, setPrepared] = useState<Record<string, Prepared>>({});

  useEffect(() => {
    loadBoard().then(setBoard).catch((e) => setErr(String(e.message ?? e)));
    loadLog().then((l) => setLog(l.events));
    loadMarkets().then(setM).catch((e) => setErr(String(e.message ?? e)));
    loadHistory().then(setH).catch(() => setH({ updated: '', series: {} }));
    loadPrepared().then(setPrepared);
    const t = setInterval(() => { loadBoard().then(setBoard).catch(() => {}); loadLog().then((l) => setLog(l.events)); }, 120_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => onWallets(setWallets), []);
  useEffect(() => {
    const on = () => { const w = hashParams().get('w') ?? ''; if (isAddress(w)) { setInput(w); setWallet(w); } };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  // Check the wallet in the browser with the agent's own code.
  useEffect(() => {
    if (!wallet || !M || !H) return;
    let live = true;
    checkWallet(wallet, M, H, board, (d, t) => live && setLoans((s) => (s?.wallet === wallet && !s.list ? { wallet, progress: [d, t] } : s)))
      .then((list) => {
        if (!live) return;
        setLoans({ wallet, list });
        const o = hashParams().get('o');
        if (o) requestAnimationFrame(() => document.getElementById(`o-${o}`)?.scrollIntoView({ block: 'start' }));
      })
      .catch((e) => live && setLoans({ wallet, err: e.message }));
    return () => { live = false; };
    // board is only a price fallback: not a reason to re-check
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet, M, H]);

  const go = (w: string) => {
    if (!isAddress(w)) return;
    if (w.trim() === wallet && loans?.wallet === wallet && loans.list) {
      requestAnimationFrame(() => document.getElementById('wallet')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
      return;
    }
    history.replaceState(null, '', `#w=${w.trim()}`);
    setLoans({ wallet: w.trim(), progress: [0, M?.markets.length ?? 0] });
    setWallet(w.trim());
    requestAnimationFrame(() => document.getElementById('wallet')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  const top = useMemo(() => board?.loans.find((a) => a.debtUsd >= 1000) ?? null, [board]);
  const current = loans?.wallet === wallet ? loans : null;

  return (
    <main className="page">
      <div className="masthead">
        <a href="./" aria-label="Plimsol, home"><Logo height={30} /></a>
        {board && <p className="stamp"><span className="pulse" aria-hidden />Agent checked {board.counts.loans} Kamino loans {ago(board.updated)}</p>}
      </div>

      <header className="hero">
        <h1>Keeps your Kamino loan above its liquidation line.</h1>
        <p className="lede">
          Plimsol is an agent that checks the loans it watches every five minutes, replays every day and every week of
          the past year of CoinGecko prices on them, and messages your phone before a bad day can liquidate one,
          with the rescue transaction ready to sign.
        </p>
        <form className="check" onSubmit={(e) => { e.preventDefault(); go(input); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Paste a Solana wallet address" spellCheck={false} aria-label="Solana wallet address" />
          <button type="submit" disabled={!isAddress(input)}>Check its loans</button>
          {conn ? (
            <button type="button" className="ghost" onClick={() => { disconnect(conn); setConn(null); }}>Disconnect {short(conn.address)}</button>
          ) : wallets.slice(0, 1).map((w) => (
            <button type="button" key={w.name} className="ghost" onClick={async () => { const c = await connect(w); setConn(c); setInput(c.address); go(c.address); }}>
              <img src={w.icon} alt="" width={16} height={16} /> Connect {w.name}
            </button>
          ))}
        </form>
      </header>

      {top && !wallet && (
        <section className="spot" aria-label="The loan closest to its line right now">
          <p className="spot-say">
            Closest to its line among the loans the agent watches, right now: {top.deposits.map((d) => d.symbol).join(' + ')} against{' '}
            {top.borrows.map((b) => b.symbol).join(' + ')}, {usd(top.debtUsd)} of debt on {top.marketName}.{' '}
            <span className={`level ${top.verdict.level}`}>{LEVEL_NAME[top.verdict.level]}</span>
          </p>
          <Gauge a={top} />
          <p className="small muted">The bar is how much of the liquidation limit the debt uses now. The ticks show where the worst single day and the worst week of the past year would have taken it. Past the line, Kamino liquidates.</p>
        </section>
      )}

      {wallet && (
        <section className="block" id="wallet">
          <h2>Loans of {short(wallet)}</h2>
          {err && <p className="bad">{err}</p>}
          {!current?.list && !current?.err && <p className="muted">Reading {current?.progress ? `market ${current.progress[0]} of ${current.progress[1]}` : 'Kamino'}…</p>}
          {current?.err && <p className="bad">{current.err}</p>}
          {current?.list && (current.list.length
            ? <>{current.list.map((a) => <Loan key={a.obligation} a={a} conn={conn} prepared={prepared[a.obligation]} />)}<Watch wallet={wallet} /></>
            : <p>No open Kamino Lend borrowing in this wallet. <button className="ghost" onClick={() => { setWallet(''); setInput(''); history.replaceState(null, '', location.pathname); }}>Clear</button></p>)}
        </section>
      )}

      {board && (
        <section className="block" id="board">
          <h2>What the agent is watching</h2>
          <p className="say">
            Besides the wallets people ask it to watch, the agent finds live Kamino loans on its own by reading Kamino
            transactions on Solana. Now: {board.counts.loans} loans, {usd(board.counts.debtUsd)} of debt.{' '}
            {(['liquidatable', 'act', 'watch', 'calm'] as const).filter((l) => board.levels[l]).map((l) => `${board.levels[l]} ${LEVEL_NAME[l].toLowerCase()}`).join(', ')}.
          </p>
          <div className="scroll-x">
            <table className="board">
              <thead><tr><th className="left">Loan</th><th className="left">Market</th><th className="num">Debt</th><th className="num">Uses of limit</th><th className="num">Cushion</th><th className="num wrap">Past weeks that liquidate</th><th className="left">Level</th></tr></thead>
              <tbody>
                {board.loans.slice(0, 25).map((a) => (
                  <tr key={a.obligation} onClick={() => go(a.owner)}>
                    <td className="left loan-cell"><b>{syms(a.deposits)}</b> against {syms(a.borrows)}<small>{short(a.owner)}</small></td>
                    <td className="left">{a.marketName}</td>
                    <td className="num">{usd(a.debtUsd)}</td>
                    <td className="num">{pct(1 / a.health)}</td>
                    <td className="num">{pct(a.cushion)}</td>
                    <td className="num">{a.week ? `${a.week.liquidated} of ${a.week.windows}` : '—'}</td>
                    <td className="left"><span className={`level ${a.verdict.level}`}>{LEVEL_NAME[a.verdict.level]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {log.length > 0 && (
        <section className="block" id="log">
          <h2>What it did</h2>
          <ol className="log">
            {log.filter((e) => e.kind === 'level').slice(0, 14).map((e, i) => (
              <li key={i}>
                <Mark size={18} level={e.to} />
                <div>
                  <p className="when">{new Date(e.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} {e.owner && <a href={`#w=${e.owner}&o=${e.obligation}`}>{short(e.owner)}</a>} {e.from ? `${LEVEL_NAME[e.from]} to ${LEVEL_NAME[e.to!]}` : LEVEL_NAME[e.to!]}{e.watched ? ', phone alerted' : ''}</p>
                  <p>{e.note}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="block method" id="method">
        <h2>How it decides</h2>
        <p><b>The position.</b> Each loan is read from Kamino's public API: what every collateral and debt is worth now, and the liquidation limit Kamino computes for it. The loan is liquidated when the borrow-factor-adjusted debt reaches that limit.</p>
        <p><b>The past year, replayed.</b> For every day of the last 365 the agent takes how much each asset in the loan moved over the next day, and over the next seven, from CoinGecko's daily prices, and applies those moves to today's loan. A window "liquidates" if the loan ends past its line. Correlated assets move together, as they did, so a JitoSOL loan against SOL is judged on how far the two actually drifted apart.</p>
        <p><b>The call.</b> Act now: a past single day would liquidate it, or less than 8% of cushion is left. Watch: a past week would, or less than 15% is left. Calm: no day or week of the past year reaches the line.</p>
        <p><b>The rescue.</b> The smallest repayment of one debt, or deposit of one collateral, that would have kept the loan above the line through every week of the past year with a 3% margin. Kamino's API builds the transaction; the owner's wallet signs it.</p>
        <p><b>The check on Kamino.</b> Kamino's oracle price for every asset is compared with CoinGecko's; a gap over 0.5% is flagged.</p>
        <p><b>The words.</b> Every alert is written from the loan's facts alone, and checked before it is sent: a note carrying any number that is not one of those facts is stopped. Nothing is guessed, and no language model decides anything: the agent's calls follow these rules, every time.</p>
      </section>

      <footer className="foot">
        <p>Prices and a year of daily price history from the <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a> (on-chain prices via <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">GeckoTerminal</a> for assets CoinGecko does not list). Loans, oracle prices and transactions from the <a href="https://api.kamino.finance" target="_blank" rel="noreferrer">Kamino API</a>; Solana mainnet; alerts by <a href="https://ntfy.sh" target="_blank" rel="noreferrer">ntfy</a>.</p>
        <p><a href="https://github.com/gyfps/plimsol" target="_blank" rel="noreferrer">Source on GitHub</a>. Not financial advice; a past year is not a promise about the next day.</p>
      </footer>
    </main>
  );
}
