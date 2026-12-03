# Decisions

One line each: the decision, then the reason.

## Setup

- `.env.local` holds `VERCEL_OIDC_TOKEN`, `OKX_API_KEY`, `OKX_SECRET_KEY`, `OKX_API_PASSPHRASE`, `OKX_PROJECT_ID`. The four OKX names were added to Vercel **Preview** with the CLI (values piped from the file, never printed). `VERCEL_OIDC_TOKEN` was not added: Vercel issues it per deployment.
- `.env.local` is already git-ignored (root `.gitignore`: `.env`, `.env.*`; `app/.gitignore`: `.env*`); no change needed.
- OnchainOS credential check, 2026-12-03: one signed `GET /api/v6/dex/market/portfolio/supported/chain` returned HTTP 200, code 0, with X Layer (196), Ethereum (1) and Solana (501) among the chains; rate limit header 310 requests per minute.
- Added `INTEL_SESSION_SECRET` (random, 48 characters) to `.env.local` and to Vercel Preview: it signs challenges and sessions. Generated in the shell, never printed.
- The Vercel CLI is called from the npx cache directly (`~/.npm/_npx/.../vercel`), because `npx vercel` hung on this machine.
- The Vercel project is not connected to Git, so pushing the branch does not build a preview. Previews are deployed with `vercel deploy --prebuilt` (no `--prod`); `build-vercel.mjs` reads `VERCEL_TARGET` for the output's target.
- The spec and blueprint were copied from Downloads into `docs/intelligence/` because the brief points there.

## Data

- OnchainOS DEX history windows are 60 days, and the window starts at most 178 days back: the API refused an 89-day window and a begin 180 days back (75 days and a 179-day begin answered). The default 180-day window becomes 178 days for Ethereum and Solana, in three 60-day chunks.
- OnchainOS DEX history returns no transaction hashes, fees or approvals, and returned nothing for the X Layer demo Safe's swaps. X Layer therefore uses the existing activity search (Safe nonce or EOA transaction count probed at past blocks, `fengce/chainActivity.ts`) plus receipts from the public RPC, decoded by `intel/adapters/xlayer.ts`. Two private helpers there were exported, nothing else changed.
- Idempotency key: X Layer `xlayer:<tx hash>:<index>`; OnchainOS records `<chain>:okx:<sha256 of the record>:0` (no hash is available).
- X Layer pacing: 6 requests per second per endpoint (one under the published 7), round robin over both endpoints, retry with backoff on 429, 5xx and network errors. OnchainOS: 4 per second.
- Prices: OnchainOS daily candles (`/api/v6/dex/market/candles`, bar 1D, close). Every USD value from a candle is marked `estimated`. Stablecoins are priced too, so a depeg shows. Native OKB, ETH and SOL use their wrapped token's candles.
- Swap legs in one transaction become one trade; extra legs are kept in metadata and the trade is marked partially classified.
- Fees: attached once per transaction, only when the analysed wallet paid them. Safe transactions are paid by the executing owner, so a Safe shows zero fees (feePaidBy `other`).
- Router decoder: only Uniswap V3 SwapRouter02, the one router seen in the demo data. Other routers' swaps are still classified as swaps from the token movements, named "unknown DEX".
- No bridge decoder: no bridge contract appeared in the validation data. Bridge legs stay token transfers (unresolved).

## Accounting

- Stablecoins and the provider's USD quote leg are treated as cash: no lots, no depeg PnL in trading PnL.
- Inbound transfers create lots with unknown cost; sales matched to them are excluded from realized PnL and listed as unresolved.
- Win rate excludes break-even closes from the denominator; they still count as closed trades.
- Portfolio-value drawdown is not computed (balances and flows are incomplete); the drawdown shown is of cumulative realized PnL and says so.
- Metric minimum sample: 5 observations (spec 9.6), confidence low 5 to 9, medium 10 to 29, high 30 and up.

## Storage and identity

- No database could be attached (see BLOCKERS.md). Analysis state lives in the browser (IndexedDB). `intel/server/db.ts` uses Postgres automatically once `DATABASE_URL` or `POSTGRES_URL` exists.
- Challenges are HMAC-signed tokens (domain, nonce, 10-minute expiry, action, both addresses). Nonces are single use: Postgres when present, otherwise the function instance's memory.
- No LLM: no model key is configured, so all text comes from templates (`intel/explain.ts`).
