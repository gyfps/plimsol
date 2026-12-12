// The words the agent sends. A language model drafts them from the assessment's facts; a checker
// then refuses any number in the draft that is not in those facts, and the agent falls back to its
// own template. Nothing the model invents reaches a phone.

const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const usd = (x) => (x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e4 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x).toLocaleString('en-US')}`);
const money = (x) => (x >= 100 ? `$${Math.round(x).toLocaleString('en-US')}` : x >= 1 ? `$${x.toFixed(2)}` : `$${x.toPrecision(3)}`);

/** The facts a note may use, already formatted the way they may appear. */
export function facts(a) {
  const f = {
    loan: a.marketName,
    collateral: usd(a.collateralUsd), debt: usd(a.debtUsd),
    level: a.verdict.level, reason: a.verdict.why,
    cushion: pct(a.cushion), health: a.health?.toFixed(3),
    ltv: pct(a.kamino.ltv), liquidation_ltv: pct(a.kamino.liquidationLtv),
  };
  const main = a.lines.find((l) => l.side === 'collateral') ?? a.lines[0];
  if (main) Object.assign(f, { asset: main.symbol, price_now: money(main.price), liquidation_price: money(main.at), move_to_liquidation: pct(Math.abs(main.move)) });
  if (a.day1) Object.assign(f, { one_day_windows: String(a.day1.windows), one_day_liquidations: String(a.day1.liquidated) });
  if (a.week) Object.assign(f, { seven_day_windows: String(a.week.windows), seven_day_liquidations: String(a.week.liquidated) });
  const rep = a.rescue.repay[0], dep = a.rescue.deposit[0];
  if (rep) Object.assign(f, { repay_asset: rep.symbol, repay_usd: usd(rep.usd) });
  if (dep) Object.assign(f, { deposit_asset: dep.symbol, deposit_usd: usd(dep.usd) });
  return f;
}

/** The agent's own wording, used whenever the model is unavailable or fails the check. */
export function template(a) {
  const f = facts(a);
  const on = `Your loan on ${f.loan}`;
  const head = {
    liquidatable: `${on} can be liquidated now.`,
    act: a.day1?.liquidated ? `${on} is one bad day from liquidation.` : `${on} has only ${f.cushion} of cushion left.`,
    watch: a.week?.liquidated ? `${on} is within reach of a bad week.` : `${on} has ${f.cushion} of cushion left.`,
    calm: `${on} is clear of its liquidation line.`,
  }[a.verdict.level];
  const parts = [head];
  if (f.asset) parts.push(`${f.asset} at ${f.price_now}; liquidation at ${f.liquidation_price}, ${f.move_to_liquidation} away.`);
  else parts.push(`Collateral can lose ${f.cushion} against the debt before liquidation.`);
  if (f.seven_day_windows) parts.push(`${f.seven_day_liquidations} of the last ${f.seven_day_windows} seven-day moves would have liquidated it.`);
  if (a.verdict.level !== 'calm' && f.repay_usd) parts.push(`Repaying ${f.repay_usd} of ${f.repay_asset} would have survived all of them.`);
  return parts.join(' ');
}

/** Every number in a text, as it is written ("$12k", "4.5%", "1,234"). */
export const numbersIn = (s) => (s.match(/\$?\d[\d,]*(?:\.\d+)?[kKM%]?/g) ?? []).map((x) => x.replace(/,/g, ''));

/** True when every number in the draft appears among the facts' values. */
export function grounded(text, f) {
  const allowed = new Set(Object.values(f).flatMap((v) => numbersIn(String(v))));
  const bad = numbersIn(text).filter((n) => !allowed.has(n));
  return { ok: bad.length === 0, bad };
}

/**
 * Drafts the note with GitHub Models (free inside GitHub Actions with the workflow's token);
 * returns { text, by } where by is 'model' or 'template'.
 */
export async function write(a, { token = process.env.GITHUB_TOKEN, model = process.env.NOTE_MODEL || 'openai/gpt-4.1-mini' } = {}) {
  const f = facts(a);
  const fallback = { text: template(a), by: 'template' };
  if (!token) return fallback;
  try {
    const r = await fetch('https://models.github.ai/inference/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        model, temperature: 0.2, max_tokens: 160,
        messages: [
          { role: 'system', content: 'You write push notifications for a borrower on Kamino Lend (Solana). Two or three short plain sentences, under 280 characters. Use only the facts given, with numbers written exactly as they appear there. No advice beyond the repay figure, no emojis, no greetings.' },
          { role: 'user', content: JSON.stringify(f) },
        ],
      }),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 120)}`);
    const text = (await r.json()).choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('empty reply');
    const g = grounded(text, f);
    if (!g.ok) { console.warn(`  model note rejected, unsupported numbers: ${g.bad.join(' ')}`); return { ...fallback, why: `unsupported numbers ${g.bad.join(' ')}`, rejected: text }; }
    return { text, by: 'model' };
  } catch (e) {
    console.warn(`  model unavailable (${e.message}); template note`);
    return { ...fallback, why: e.message };
  }
}

/** Sends a push to an ntfy topic: the phone app (or browser) subscribed to it rings. */
export async function push(topic, { title, text, level, click }) {
  const r = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
    method: 'POST',
    headers: {
      title, tags: { liquidatable: 'rotating_light', act: 'warning', watch: 'eyes', calm: 'white_check_mark' }[level] ?? 'anchor',
      priority: { liquidatable: '5', act: '5', watch: '4', calm: '3' }[level] ?? '3',
      ...(click ? { click, actions: `view, Open in Plimsol, ${click}` } : {}),
    },
    body: text,
  });
  if (!r.ok) throw new Error(`ntfy: HTTP ${r.status}`);
}
