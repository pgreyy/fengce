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

## Batch B: policy, replay, scoring

- One installable policy type, `fengce.v3.trader_limits` (max per buy plus Tilt-shield), schema `fengce-intel-policy/1`. The compiler emits exactly what the existing app sends (`createSafeV3Calldata`, `v3InstallCalls`, `v3ChangeCalls`); no new contract or circuit was needed.
- The validator rejects any policy that needs another chain, PnL or prices, or an external dependency. Rolling spend cap, recipient allowlist and combined policies are listed as "Not enforceable yet"; admin key guard, Vault and unlisted circuits as "Tested on a mainnet copy only"; a loss cooldown is "Analysis only" (Tilt-shield counts buys, it does not know profit or loss).
- Changing Tilt-shield's buy count after install is rejected: the current change flow keeps it. Loosening a limit is scheduled (1-day wait), tightening applies at once, as the guard does it.
- The replay follows guard v3: a refused transaction changes no state; the counter is per fixed UTC half hour; the buy that reaches the count is allowed and trips the latch; swaps through other routers and undecodable calls are "unevaluable", not refused.
- Parity check: the demo Safe's 8 real guard v3 decisions on X Layer (allowed swaps, a code 1 refusal, 4 buys with the 4th tripping, a code 5 pause, a buy after the cooldown) all match the replay. Exposed as `GET /api/intelligence/parity` and a button on Backtesting.
- The deployments file's `tiltTrippedAt` (1795771817) differs from the on-chain Alarm (1795772016, which the replay reproduces). The JSON is stale; it was not edited (deployments are frozen).
- PES weights in `app/src/intel/pes.config.json`: risk coverage 25, legitimate activity kept 25, evidence 20, robustness 15, enforceability 15. If any component cannot be computed, the score is "not evaluable" rather than a partial number.
- Recommendations: caps at the 75th, 90th and 95th percentile of X Layer USDT0 buys (all chains, marked illustrative, when there are fewer than 5); identical caps are merged into one candidate. Tilt-shield count is the 95th percentile of buys per half hour plus one; cooldown 6 hours.
- Lifecycle: "active" only when every value read back from X Layer matches the approved policy; "triggered" when Tilt-shield is tripped now; a scheduled loosening shows "change pending".
- Monitoring and profiles are thin: counts, a 7-day versus prior-30-day drift of buy size, and suggestions that are never applied.

## Deploy and validation

- The Vercel project is not connected to Git, so the preview is a prebuilt CLI deploy (`VERCEL_TARGET=preview`), not a Git build.
- No demo signer: the app has no owner key configured (the MCP agent key is not an owner), so nothing was signed. Install and readback were validated read-only against the demo Safe; the owner's clicks are in VALIDATION.md.

## Readback incident and server storage (2026-12-03)

- A readback showed "expected 1 and 4, on chain 110 and 3" for Safe `0x6280476ae7554c8923Bf31eE5C5c5e747B4e7b2f` (owner `0x2AA5…8084`, created in tx `0x994a9f7d982d440c9fb56add39b4ab008a31e19b2d3f2b8b7ef6b49cf74ab849` through the Protection create flow). That transaction encoded 110,000,000 base units (110 USDT0) and a Tilt-shield count of 3, and the chain holds exactly that (readback with those values: every row matches, state active; Safe nonce 0, no later change). Units were right. The cause was the "expected" side: after creation the page switched to the new, empty Safe, the recommendation disappeared and the form fell back to its draft values (1 and 4), and "Check now" compared against the form. Fixed in the intelligence module: the approved policy is stored per Safe and the readback compares with it, and says which values it used; a review is dropped as soon as the form's values change, so nothing stale can be signed.
- The Neon Postgres the owner attached (`DATABASE_URL` in Preview; also present in Production and Development, set by the owner) now also keeps analyses: `POST /api/intelligence/analysis/save` and `/analysis/load`, behind the signed EVM session. The page saves after each analysis and restores when the browser has no copy. Verified once on preview `dpl_4UVfphu3sDw1gYDAJ7tKW4ocZbgU` with a throwaway key: 43 events saved, read back in a separate request, `stored: "database"`. Not verified in a real browser with a wallet. Snapshots above Vercel's 4.5 MB request limit are not saved; the page says so in its log.
- The EVM session is kept in localStorage (24 hours, checked by the server) so the server copy works across tabs.
