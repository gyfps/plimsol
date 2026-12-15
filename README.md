<h1><img src="docs/logo.svg" alt="plimsol" height="54"></h1>

**An agent that keeps Kamino loans on Solana above their liquidation line.**

Live: **https://gyfps.github.io/plimsol/** · Demo video (2 min): https://x.com/edklwdjagio/status/2131830407716851951 · Track: CoinGecko × Superteam Long Tail, **AI Agents**

Kamino is the largest lender on Solana. When a loan's borrow-factor-adjusted debt reaches the
liquidation limit of its collateral, liquidators repay part of it and take collateral plus a
penalty, usually on the worst day of the month and often at night. Plimsol watches loans so their
owners do not have to:

1. **Reads** every watched loan from Kamino every five minutes, all day, in GitHub Actions.
2. **Replays** every day and every week of the past year of **CoinGecko** prices on today's loan
   (each asset moving as it really moved, so correlated assets move together).
3. **Decides**, by fixed rules: *calm*, *watch*, *act now* or *liquidatable*.
4. **Acts** when a loan's level changes: writes a note from the loan's facts (checked: a note with
   any number that is not a fact is stopped), pushes it to the owner's phone through ntfy, and prepares the rescue
   transaction (Kamino builds it, the owner signs it in one step; Plimsol never holds a key).
5. **Finds loans on its own** by reading Kamino transactions on Solana, so its public board always
   has real positions on it, and keeps a public log of every decision.

**So far** (15 December 2026, 13:53 UTC): it has found 1,261 borrowers on its own and watches
**1,411 live Kamino loans holding $112M of debt**: 230 at *act now*, 360 at *watch*, 821 *calm*, with 23 rescue
transactions built and ready for their owners to sign. The numbers on the live page are from its latest pass.

![Home](docs/1-home.png)

## For judges: 60 seconds

1. Open https://gyfps.github.io/plimsol/. The stamp at the top says when the agent last checked its
   loans (every five minutes). The highlighted loan is the one closest to its line right now.
2. Click any row of **What the agent is watching**: the page checks that wallet in your browser
   with the agent's own code (Kamino API, CoinGecko prices, the agent's year of CoinGecko history).
3. Each loan shows the line: how much of its liquidation limit the debt uses now, and where the
   worst day and the worst week of the past year would take it today; the liquidation price of each
   asset; how many past days and weeks would have liquidated it; Kamino's oracle against CoinGecko;
   and the rescue (the smallest repayment or deposit that would have survived every week).
4. **Have the agent watch this wallet**: subscribe to the private ntfy channel the page gives you
   (phone app or browser, no account) and press *Start watching*. Within five minutes the agent
   adds the wallet and sends the current state of each loan to that channel.
5. **What it did**: the agent's log, with the note it sent each time.

![A loan](docs/2-loan.png)

## How it meets the judging criteria

| Criterion | In Plimsol |
|---|---|
| Does real work, on its own | Runs around the clock in GitHub Actions with no one at the keyboard: discovers borrowers from Kamino transactions on Solana, reads 1,400+ loans every five minutes, decides a level for each, pushes alerts when a level changes and prepares the rescue transaction. Every call is in the public log. |
| Grounded in data | Levels come from fixed rules over Kamino's own position data and a year of CoinGecko daily prices replayed on today's loan; every alert is written from the loan's facts and stopped if it carries a number that is not one of them. No language model makes a call. |
| CoinGecko data at work | The year it replays (market_chart, daily), prices now (simple/price), Kamino's oracle checked against CoinGecko on every asset, GeckoTerminal for assets CoinGecko does not list. |
| Execution | Runnable from this README (Node 22, no dependencies for the agent); 9 unit tests on the line, the replay, the rescue and the grounding check; an end-to-end run against the live page, including a simulation of a prepared rescue on mainnet. |
| Solana integration | Kamino Lend on mainnet is the subject; on-chain discovery through the KLend program; one-signature rescues built by Kamino, refreshed with a new blockhash, signed by the owner's wallet and sent from the page. |
| Design and demo | One bar shows the line, where the loan is, and where the worst day and week of the past year would take it; 2-minute demo linked above, including the real alerts the agent sent to a phone. |

## How CoinGecko's API is used

| Endpoint | What for |
| --- | --- |
| `/coins/list?include_platform=true` | Map every asset Kamino lends or accepts (by Solana mint) to its CoinGecko id |
| `/coins/markets?ids=…` | Name, image and size, to pick the right id when several share a mint |
| `/coins/{id}/market_chart?days=365&interval=daily` | **The year the agent replays**: daily prices for every asset loans are made of |
| `/simple/price?ids=…` | Prices now, every five minutes: liquidation prices, and the check on Kamino's oracle |
| GeckoTerminal `/simple/networks/solana/token_price/{mints}` | Prices now for assets CoinGecko does not list (CoinGecko's on-chain API) |
| GeckoTerminal `/networks/solana/tokens/{mint}/pools`, `/pools/{pool}/ohlcv/day` | A year of daily candles from the deepest pool, for assets CoinGecko does not list |

Every decision rests on CoinGecko data: the replay that decides the level is a year of CoinGecko
daily prices, and the liquidation prices and the oracle check use CoinGecko's price now. The page
attributes CoinGecko wherever its data appears. The agent runs on the keyless API; set
`COINGECKO_API_KEY` (Demo or Pro, detected automatically) for higher limits.

## How Solana is used

- **Kamino Lend on mainnet** is the subject: every obligation is read through Kamino's public API
  (deposits, borrows, the liquidation limit Kamino computes), with the market's terms
  (liquidation threshold of each collateral, borrow factor of each debt, per elevation group).
- **On-chain discovery**: the agent reads recent Kamino Lend transactions (`getSignaturesForAddress`,
  `getTransaction` on the KLend program) to find live borrowers by itself.
- **One-signature rescue**: Kamino's transaction API builds the repay or deposit transaction for the
  owner's wallet; the agent prepares it on every pass for loans that need it (the API does not
  allow browser calls); the page replaces its recent blockhash with a fresh one
  (`getLatestBlockhash`), the owner's Wallet Standard wallet (Phantom, Solflare, Backpack…) signs it,
  and the page sends it (`sendTransaction`) and confirms it (`getSignatureStatuses`).
- **Kamino's oracle** (Scope) prices are checked against CoinGecko for every asset in every loan.

![Watch](docs/3-watch.png)

<img src="docs/4-phone.jpg" alt="The messages the agent sent to a watched wallet's ntfy channel" width="640">

## How it decides

| Step | Rule |
| --- | --- |
| Position | Kamino's deposits and borrows, in USD now; thresholds from the market's terms, calibrated to Kamino's own liquidation limit |
| Health | liquidation limit ÷ borrow-factor-adjusted debt; liquidated at 1 |
| Cushion | how much the collateral can lose against the debt: 1 − 1/health |
| Replay | for each day of the last 365, every asset moves as it did over the next 1 (or 7) days; the window liquidates if health ends ≤ 1 |
| Level | **liquidatable**: health ≤ 1 now. **act now**: a past day would liquidate it, or cushion < 8%. **watch**: a past week would, or cushion < 15%. **calm**: none would |
| Rescue | the smallest repayment of one debt (or deposit of one collateral) that keeps health ≥ 1.03 in every week of the replay |
| Oracle check | Kamino's oracle against CoinGecko, flagged over 0.5% |
| Words | written from the facts only; a note carrying any number that is not a fact is stopped. No language model makes a call: the same loan always gets the same verdict |

## Run it

```sh
git clone https://github.com/gyfps/plimsol && cd plimsol
cp .env.example .env            # all optional
node scripts/daily.mjs          # markets, terms, a year of CoinGecko prices (Node 22, no dependencies)
node scripts/agent.mjs          # one pass; --loop 330 keeps watching for 330 minutes

cd web && npm ci
npm test                        # the line, the replay, the rescue, a Kamino obligation, the grounding check
npm run dev                     # http://localhost:5173
```

`.github/workflows/agent.yml` runs the agent all day (a run watches for five and a half hours, then
starts the next); `web.yml` deploys the page; `e2e.yml` drives the live page in Chromium (board,
a real wallet, Kamino building a rescue, phone layout) and publishes screenshots to the `e2e`
branch; `demo.yml` records the demo video.

```
scripts/
  risk.mjs     health, cushion, liquidation prices, the replay, the rescue, the level (tested)
  kamino.mjs   Kamino API: markets, terms, obligations, oracle prices, transactions
  assess.mjs   one loan, assessed; shared by the agent and the page
  note.mjs     notes from the facts, the grounding check, ntfy pushes
  agent.mjs    the loop: sign-ups, discovery, assessment, decisions, pushes, prepared rescues
  daily.mjs    markets, terms, CoinGecko mapping, a year of daily prices
web/src/       the page (React): board, wallet check, loan view, rescue, watch sign-up, log
data/          what the agent commits: board.json, log.json, tx.json, markets.json, history.json
```

## Attribution

Prices and a year of daily history: **[CoinGecko API](https://www.coingecko.com/en/api)**
(on-chain prices and candles via [GeckoTerminal](https://www.geckoterminal.com)). Loans, oracle
prices and transactions: [Kamino API](https://api.kamino.finance). Solana mainnet. Alerts:
[ntfy](https://ntfy.sh).

Built for the CoinGecko × Superteam Long Tail hackathon, from 12 December 2026. MIT licensed.
Not financial advice: a past year is not a promise about the next day.
