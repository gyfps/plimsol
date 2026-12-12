// Records the demo video against the built site with live data (Plimsol). Frames come from Chrome's
// screencast; captions are rendered into their own band below the page and assembled by
// e2e/assemble.sh. The stand-in wallet is a real mainnet address (read-only) and signs nothing.
//
//   npx vite preview --port 4173 &  node e2e/demo.mjs && sh e2e/assemble.sh

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const SITE = process.env.URL || 'http://localhost:4173/';
// The owner of the loan closest to its line, from the agent's board: a real mainnet wallet.
const B = await (await fetch('https://raw.githubusercontent.com/gyfps/plimsol/main/data/board.json')).json();
// The wallet the demo channel below asked the agent to watch, if it is on the board.
const S = await (await fetch('https://raw.githubusercontent.com/gyfps/plimsol/main/data/state.json')).json().catch(() => ({ watched: {} }));
const watchedOwner = Object.keys(S.watched ?? {}).find((w) => B.loans.some((l) => l.owner === w));
const pick = B.loans.find((l) => l.owner === (process.env.DEMO_OWNER || watchedOwner)) ?? B.loans.find((l) => l.verdict.level !== 'calm' && l.debtUsd > 1000) ?? B.loans[0];
const OWNER = pick.owner;
const out = 'e2e/demo';
await mkdir(`${out}/frames`, { recursive: true });

const W = 1280, H = 600; // frames come out at 1920×900; the caption band adds 180 px below
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1.5 });
if (OWNER) {
  await ctx.addInitScript((owner) => {
    const account = { address: owner, publicKey: new Uint8Array(32), chains: ['solana:mainnet'], features: ['solana:signTransaction'] };
    const wallet = {
      version: '1.0.0', name: 'Demo wallet', chains: ['solana:mainnet'], accounts: [account],
      icon: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" rx="2" fill="#5B6B82"/></svg>'),
      features: {
        'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [account] }) },
        'standard:events': { version: '1.0.0', on: () => () => {} },
        'solana:signTransaction': { version: '1.0.0', supportedTransactionVersions: ['legacy', 0], signTransaction: async () => { await new Promise((r) => setTimeout(r, 4000)); throw new Error('Demo wallet: this recording signs nothing'); } },
      },
    };
    const register = (cb) => cb.register(wallet);
    try { window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register })); } catch { /* */ }
    window.addEventListener('wallet-standard:app-ready', (e) => register(e.detail));
  }, OWNER);
}

const page = await ctx.newPage();
const log = [];
page.on('pageerror', (e) => log.push(`[pageerror] ${e.message}`));

const cdp = await ctx.newCDPSession(page);
const frames = [];
cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
  const i = frames.length;
  frames.push(Date.now() / 1000);
  writeFile(`${out}/frames/${String(i).padStart(5, '0')}.jpg`, Buffer.from(data, 'base64'));
  await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});

const MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -860 3706 1028"><defs><linearGradient id="sol" gradientUnits="userSpaceOnUse" x1="1957" y1="0" x2="3666" y2="0"><stop offset="0" stop-color="#9945ff"/><stop offset="1" stop-color="#0fd68e"/></linearGradient></defs><path d="M65 173V-526H166L176 -456H183Q209 -497 251.0 -517.5Q293 -538 344 -538Q409 -538 455.5 -509.0Q502 -480 527.5 -419.0Q553 -358 553 -262Q553 -168 527.0 -107.0Q501 -46 455.5 -17.0Q410 12 351 12Q315 12 285.0 4.0Q255 -4 232.0 -20.5Q209 -37 193 -61H187V173ZM306 -93Q351 -93 377.5 -110.5Q404 -128 415.5 -164.0Q427 -200 427 -255V-269Q427 -325 415.5 -361.5Q404 -398 377.5 -415.5Q351 -433 306 -433Q265 -433 238.5 -414.0Q212 -395 199.5 -358.5Q187 -322 187 -269V-257Q187 -218 194.0 -187.5Q201 -157 215.5 -136.0Q230 -115 252.5 -104.0Q275 -93 306 -93Z M657 0V-723H779V0Z M909 -607V-723H1031V-607ZM909 0V-526H1031V0Z M1161 0V-526H1263L1273 -456H1280Q1297 -480 1319.0 -498.5Q1341 -517 1369.5 -527.5Q1398 -538 1432 -538Q1478 -538 1514.0 -519.0Q1550 -500 1570 -456H1577Q1594 -480 1617.0 -498.5Q1640 -517 1670.0 -527.5Q1700 -538 1735 -538Q1782 -538 1818.0 -521.0Q1854 -504 1875.0 -465.0Q1896 -426 1896 -361V0H1774V-336Q1774 -363 1768.0 -381.5Q1762 -400 1751.5 -410.5Q1741 -421 1725.5 -426.0Q1710 -431 1692 -431Q1663 -431 1640.0 -415.0Q1617 -399 1603.5 -371.0Q1590 -343 1590 -306V0H1468V-336Q1468 -363 1462.0 -381.5Q1456 -400 1445.5 -410.5Q1435 -421 1419.5 -426.0Q1404 -431 1386 -431Q1357 -431 1333.5 -415.0Q1310 -399 1296.5 -371.0Q1283 -343 1283 -306V0Z" fill="#13212e"/><path d="M2227 12Q2170 12 2127.0 -0.5Q2084 -13 2055.0 -35.0Q2026 -57 2011.5 -86.5Q1997 -116 1997 -151Q1997 -156 1997.5 -160.0Q1998 -164 1998 -166H2118V-158Q2119 -131 2135.0 -114.5Q2151 -98 2177.0 -91.0Q2203 -84 2232 -84Q2258 -84 2281.5 -89.5Q2305 -95 2320.5 -107.5Q2336 -120 2336 -140Q2336 -166 2316.0 -180.0Q2296 -194 2263.5 -203.0Q2231 -212 2194 -222Q2161 -231 2128.0 -242.0Q2095 -253 2068.5 -270.0Q2042 -287 2025.5 -314.0Q2009 -341 2009 -381Q2009 -420 2026.0 -449.0Q2043 -478 2073.0 -497.5Q2103 -517 2144.0 -527.0Q2185 -537 2233 -537Q2280 -537 2318.5 -527.0Q2357 -517 2385.5 -498.5Q2414 -480 2429.5 -453.5Q2445 -427 2445 -395Q2445 -388 2444.5 -381.0Q2444 -374 2444 -373H2325V-380Q2325 -399 2313.5 -412.5Q2302 -426 2280.5 -434.0Q2259 -442 2227 -442Q2203 -442 2185.0 -438.0Q2167 -434 2155.5 -427.0Q2144 -420 2138.0 -411.0Q2132 -402 2132 -391Q2132 -372 2147.0 -361.0Q2162 -350 2187.5 -342.0Q2213 -334 2243 -325Q2279 -315 2317.0 -304.5Q2355 -294 2387.5 -278.0Q2420 -262 2440.0 -233.0Q2460 -204 2460 -156Q2460 -110 2442.5 -77.5Q2425 -45 2393.5 -25.5Q2362 -6 2319.5 3.0Q2277 12 2227 12Z M3478.5 0V-723H3600.5V0Z" fill="url(#sol)"/><circle cx="2955.8" cy="-263.0" r="218.9" fill="none" stroke="url(#sol)" stroke-width="112.2"/><rect x="2557.0" y="-285.0" width="797.5" height="43.9" fill="#13212e"/></svg>';
const OVERLAY = `
  #demo-phone{position:fixed;inset:0;z-index:99999;background:rgba(19,33,46,.55);display:flex;align-items:center;justify-content:center}
  #demo-phone .ph{width:400px;height:560px;overflow:hidden;background:#eef1f4;border-radius:38px;border:10px solid #13212e;padding:16px 14px;box-sizing:border-box;font-family:'Archivo',sans-serif}
  #demo-phone .bar{font-size:13px;color:#4a5868;text-align:center;margin:4px 0 14px}
  #demo-phone .n{background:#fff;border-radius:14px;padding:12px 14px;margin-bottom:10px;box-shadow:0 1px 2px rgba(0,0,0,.08)}
  #demo-phone .t{display:flex;justify-content:space-between;gap:8px;font-size:14px;color:#13212e} #demo-phone .t span{color:#7d8896;font-size:12px;white-space:nowrap}
  #demo-phone p{margin:6px 0 0;font-size:13.5px;line-height:1.35;color:#2b3846}
  .demo-ring{outline:3px solid #9945ff !important;outline-offset:6px;border-radius:2px}
  #demo-card{position:fixed;inset:0;z-index:100000;background:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 110px;color:#19212b}
  #demo-card .m{line-height:0;padding-bottom:22px;border-bottom:2px solid #19212b;margin-bottom:44px} #demo-card .m svg{height:44px;width:auto}
  #demo-card h1{font:600 54px/1.06 'Archivo',sans-serif;letter-spacing:-.02em;margin:0 0 26px;max-width:15em}
  #demo-card p{font:400 23px/1.4 'Archivo',sans-serif;color:#4b5562;margin:0}
`;
const captions = [];
const cap = async (html) => { captions.push([Date.now() / 1000, html ?? null]); };
const ring = (sel) => page.evaluate((s) => {
  document.querySelectorAll('.demo-ring').forEach((e) => e.classList.remove('demo-ring'));
  if (s) document.querySelector(s)?.classList.add('demo-ring');
}, sel);
const card = (html) => page.evaluate((h) => {
  let el = document.getElementById('demo-card');
  if (!h) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'demo-card'; document.body.appendChild(el); }
  el.innerHTML = h;
}, html);
const wait = (ms) => page.waitForTimeout(ms);
const scrollTo = (sel, block = 'start') => page.evaluate(([s, b]) => document.querySelector(s)?.scrollIntoView({ behavior: 'smooth', block: b }), [sel, block]);


const DEMO_TOPIC = process.env.DEMO_TOPIC ?? 'plimsol-n72smfv3axu4';
// The messages the agent really sent to the demo channel, shown as a phone would list them.
const phone = (msgs) => page.evaluate((ms) => {
  const el = document.createElement('div'); el.id = 'demo-phone';
  el.innerHTML = `<div class="ph"><div class="bar">ntfy · ${ms.topic}</div>${ms.list.map((m) => `<div class="n"><div class="t"><b>${m.title}</b><span>${m.when}</span></div><p>${m.text}</p></div>`).join('')}</div>`;
  document.body.appendChild(el);
}, msgs);

await page.goto(SITE);
await page.locator('#board tbody tr').first().waitFor({ timeout: 60_000 });
await page.evaluate(() => document.fonts.ready);
await page.addStyleTag({ content: OVERLAY });
await card(`<div class="m">${MARK}</div><h1>Keeps your Kamino loan above its liquidation line.</h1><p>An agent on Solana, grounded in CoinGecko data</p>`);
await wait(1500);

await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
const t0 = Date.now();
const mark = (name) => log.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${name}`);

mark('title');
await cap('Built for the CoinGecko × Superteam <b>Long Tail</b> hackathon: AI Agents');
await wait(4500); await card(null);

mark('problem');
await cap('Kamino is the biggest lender on Solana. When a loan\'s debt reaches its limit, it is <b>liquidated</b>, with a penalty, often at night.');
await wait(7500);
await ring('.stamp');
await cap(`Plimsol is an agent that never sleeps: it checked <b>${B.counts.loans} live loans</b> a few minutes ago, and does it again every five minutes.`);
await wait(7000); await ring(null);

mark('spot');
await scrollTo('.spot', 'center'); await wait(900);
await ring('.spot');
await cap('Each loan on one line. The bar: how much of the liquidation limit the debt uses <b>now</b>. Past the black line, Kamino liquidates.');
await wait(8000);
await cap('The ticks replay the past year from <b>CoinGecko\'s daily prices</b>: where the worst day, and the worst week, would take this loan today.');
await wait(8500); await ring(null);

mark('board');
await scrollTo('#board'); await wait(1000);
await cap('It finds loans by itself, reading Kamino transactions <b>on Solana</b>, and calls each one: calm, watch, act now, liquidatable. By rule, not by vibes.');
await wait(8500);

mark('wallet');
const row = page.locator('#board tbody tr', { hasText: pick.owner.slice(0, 4) }).first();
await (await row.count() ? row : page.locator('#board tbody tr').first()).click();
await page.locator('.loan').first().waitFor({ timeout: 120_000 }); await wait(800);
await scrollTo('.loan', 'start'); await wait(900);
await cap('Any wallet, checked in your browser with the agent\'s own code: Kamino\'s live position, CoinGecko prices now, a year of CoinGecko history.');
await wait(8000);
await ring('.loan .note');
await cap('Every sentence is built from the numbers on this page: where the <b>liquidation price</b> is, and how many past days and weeks would hit it.');
await wait(8000); await ring(null);
await ring('.loan .facts');
await cap('It also checks <b>Kamino\'s oracle against CoinGecko</b> for every asset: a gap there is a liquidation you would not see coming.');
await wait(7500); await ring(null);

mark('rescue');
await ring('.rescue');
await cap('The rescue: the smallest repayment, or extra collateral, that would have survived <b>every week of the past year</b>.');
await wait(7500);
await page.getByRole('button', { name: /Connect Demo wallet/ }).click().catch(() => {});
await wait(1200);
const btn = page.locator('.rescue button').first();
if (await btn.count()) {
  await btn.click();
  await cap('Kamino\'s API builds the transaction, your wallet <b>signs it in one step</b>. Plimsol never holds a key. (This recording signs nothing.)');
  await wait(7000);
} else { await wait(3000); }
await ring(null);

mark('watch');
await scrollTo('#watch', 'center'); await wait(900);
await ring('#watch');
await cap('Ask it to watch your wallet: a private <b>ntfy</b> channel on your phone, no account, no email. It pings you the moment a loan\'s level changes.');
await wait(8500); await ring(null);
if (DEMO_TOPIC) {
  const list = await page.evaluate(async (t) => {
    const txt = await (await fetch(`https://ntfy.sh/${t}/json?poll=1&since=all`)).text();
    return txt.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.event === 'message').reverse().slice(0, 4)
      .map((m) => ({ title: m.title ?? '', text: m.message ?? '', when: new Date(m.time * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }));
  }, DEMO_TOPIC).catch(() => []);
  if (list.length) {
    await phone({ topic: DEMO_TOPIC, list });
    await cap('These are the <b>real messages</b> the agent sent to this channel, on its own, for the wallet above.');
    await wait(9000);
    await page.evaluate(() => document.getElementById('demo-phone')?.remove());
  }
}

mark('log');
await scrollTo('#log'); await wait(1000);
await cap('What it did, in the open: every call it made and every alert it sent. A note carrying a number that is not one of the facts is <b>never sent</b>.');
await wait(8500);

mark('method');
await scrollTo('#method'); await wait(900);
await cap('The rules are on the page and in the code: a year of CoinGecko moves, Kamino\'s limits, one decision per loan, every five minutes.');
await wait(7000);

mark('end');
await cap('Prices and a year of history from the <b>CoinGecko API</b> · loans and transactions on <b>Solana</b> through Kamino · alerts by ntfy');
await card(`<div class="m">${MARK}</div><h1>gyfps.github.io/plimsol</h1><p>Open source: github.com/gyfps/plimsol</p>`);
await wait(5500);
mark('done');

const stop = Date.now() / 1000;
await cdp.send('Page.stopScreencast');
await wait(300);
const lines = [];
for (let i = 0; i < frames.length; i++) {
  const d = (i + 1 < frames.length ? frames[i + 1] : stop) - frames[i];
  lines.push(`file 'frames/${String(i).padStart(5, '0')}.jpg'`, `duration ${Math.max(d, 0.001).toFixed(4)}`);
}
lines.push(`file 'frames/${String(frames.length - 1).padStart(5, '0')}.jpg'`);
await writeFile(`${out}/frames.txt`, lines.join('\n'));

await mkdir(`${out}/caps`, { recursive: true });
const band = await browser.newPage({ viewport: { width: 1920, height: 180 }, deviceScaleFactor: 1 });
await band.setContent(`<html><head><link href="https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@400;600&display=block" rel="stylesheet"><style>
  html,body{margin:0;width:1920px;height:180px;background:#19212b;overflow:hidden}
  div{height:180px;display:flex;align-items:center;justify-content:center;padding:0 150px;box-sizing:border-box}
  span{display:block;text-align:center;color:#fff;font:400 38px/1.3 'Source Sans 3',sans-serif;text-wrap:balance}
  b{color:#9db4ff;font-weight:600}
</style></head><body><div><span id="c"></span></div></body></html>`);
await band.evaluate(() => document.fonts.ready);
const t0c = frames[0] ?? stop;
const capLines = [];
const before = captions.filter(([t]) => t < t0c).at(-1);
const timeline = [[t0c, before ? before[1] : null], ...captions.filter(([t]) => t >= t0c), [stop, null]];
for (let i = 0; i < timeline.length - 1; i++) {
  const [t, html] = timeline[i];
  const d = timeline[i + 1][0] - t;
  if (d <= 0) continue;
  await band.evaluate((h) => { document.getElementById('c').innerHTML = h ?? ''; }, html);
  const f = `caps/${String(i).padStart(3, '0')}.png`;
  await band.screenshot({ path: `${out}/${f}` });
  capLines.push(`file '${f}'`, `duration ${d.toFixed(4)}`);
}
capLines.push(capLines.at(-2));
await writeFile(`${out}/caps.txt`, capLines.join('\n'));
await writeFile(`${out}/log.txt`, log.join('\n'));
console.log(log.join('\n'));
await ctx.close(); await browser.close();
