// Asking the agent to watch a wallet. The page posts the wallet and a private alert channel to the
// agent's signup channel on ntfy; on its next pass the agent adds the wallet and sends a first
// message to that channel. No account, no email, no keys.

import { useState } from 'react';

export const SIGNUP = 'plimsol-signup-7q2k9x';
const newTopic = () => `plimsol-${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('')}`;

export function Watch({ wallet }: { wallet: string }) {
  const [topic] = useState(() => {
    try { return localStorage.getItem(`plimsol:${wallet}`) || newTopic(); } catch { return newTopic(); }
  });
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const start = async () => {
    setState('sending');
    try {
      const r = await fetch(`https://ntfy.sh/${SIGNUP}`, { method: 'POST', body: JSON.stringify({ wallet, topic }) });
      if (!r.ok) throw new Error();
      try { localStorage.setItem(`plimsol:${wallet}`, topic); } catch { /* private mode */ }
      setState('sent');
    } catch { setState('error'); }
  };
  return (
    <section className="watch-box" id="watch">
      <h3>Have the agent watch this wallet</h3>
      <ol>
        <li>Install <a href="https://ntfy.sh" target="_blank" rel="noreferrer">ntfy</a> on your phone (free, no account), or keep{' '}
          <a href={`https://ntfy.sh/${topic}`} target="_blank" rel="noreferrer">this page</a> open in a browser.</li>
        <li>Subscribe to your private channel: <code>{topic}</code>{' '}
          <a className="small" href={`ntfy://ntfy.sh/${topic}`}>open in the app</a></li>
        <li>
          <button onClick={start} disabled={state === 'sending' || state === 'sent'}>{state === 'sent' ? 'Watching' : 'Start watching'}</button>{' '}
          {state === 'sent' && <span className="small">The agent picks it up within five minutes and sends a first message to confirm.</span>}
          {state === 'error' && <span className="small bad">ntfy did not take the request; try again.</span>}
        </li>
      </ol>
      <p className="small muted">The agent messages you when a loan's level changes (calm, watch, act, liquidatable), with a link that opens the rescue ready to sign. Anyone who knows the channel name can read it, so keep it to yourself.</p>
    </section>
  );
}
