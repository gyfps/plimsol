// End-to-end run against the built site with live data: the agent's committed board and log, a
// real wallet's Kamino loans checked in the browser (Kamino API, CoinGecko), the rescue
// transaction built by Kamino for the owner, and the phone layout. Screenshots to e2e/out.
//
//   npx vite preview --port 4173 &  node e2e/run.mjs

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const URL = process.env.URL || 'http://localhost:4173/';
const out = 'e2e/out';
await mkdir(out, { recursive: true });

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const log = [];
page.on('pageerror', (e) => log.push(`[pageerror] ${e.message}`));

let fail = false;
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); log.push(`ok   ${name} (${Date.now() - t} ms)`); }
  catch (e) { fail = true; log.push(`FAIL ${name}: ${e.message}`); await page.screenshot({ path: `${out}/FAIL-${name.replace(/\W+/g, '-')}.png` }).catch(() => {}); }
};

{
  const og = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await og.goto(new globalThis.URL('./og.html', import.meta.url).href);
  await og.evaluate(() => document.fonts.ready);
  await og.waitForTimeout(400);
  await og.screenshot({ path: `${out}/og.png` });
  await og.close();
}

let owner = '';
await step('loads the agent board', async () => {
  await page.goto(URL);
  await page.locator('#board tbody tr').first().waitFor({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/1-home.png` });
  owner = await page.evaluate(async () => {
    const b = await (await fetch('https://raw.githubusercontent.com/gyfps/plimsol/main/data/board.json')).json();
    return (b.loans.find((l) => l.verdict.level !== 'calm' && l.debtUsd > 1000) ?? b.loans[0]).owner;
  });
});

await step('checks a real wallet in the browser', async () => {
  await page.getByLabel('Solana wallet address').fill(owner);
  await page.getByRole('button', { name: 'Check its loans' }).click();
  await page.locator('.loan').first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(600);
  await page.locator('.loan').first().screenshot({ path: `${out}/2-loan.png` });
});

await step('Kamino builds the rescue transaction for the owner', async () => {
  const a = await page.evaluate(async (w) => {
    const b = await (await fetch('https://raw.githubusercontent.com/gyfps/plimsol/main/data/board.json')).json();
    return b.loans.find((l) => l.owner === w);
  }, owner);
  const leg = a.borrows[0];
  const r = await page.evaluate(async ({ w, m, res }) => {
    const x = await fetch('https://api.kamino.finance/ktx/klend/repay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet: w, market: m, reserve: res, amount: '0.01' }) });
    const j = await x.json();
    return { status: x.status, len: (j.transaction ?? '').length };
  }, { w: owner, m: a.market, res: leg.reserve });
  if (r.status !== 200 || r.len < 200) throw new Error(`ktx ${r.status} ${r.len}`);
});

await step('has the watch sign-up and the log', async () => {
  await page.locator('#watch').scrollIntoViewIfNeeded();
  await page.locator('#watch').screenshot({ path: `${out}/3-watch.png` });
  await page.locator('#log').scrollIntoViewIfNeeded();
  await page.locator('#log').screenshot({ path: `${out}/4-log.png` }).catch(() => {});
});

await step('works on a phone', async () => {
  const m = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await m.goto(URL);
  await m.locator('#board').waitFor({ timeout: 60_000 });
  await m.evaluate(() => document.fonts.ready);
  await m.screenshot({ path: `${out}/5-phone.png` });
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (overflow > 1) throw new Error(`page scrolls sideways by ${overflow}px`);
  await m.close();
});

await writeFile(`${out}/log.txt`, log.join('\n') + '\n');
console.log(log.join('\n'));
await browser.close();
process.exit(fail ? 1 : 0);
