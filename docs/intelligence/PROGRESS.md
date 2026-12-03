# Progress

Branch `intelligence`. Brief: `AUDIT.md` (ground truth) and `FENGCE_SPEC.md`. Decisions: `DECISIONS.md`; blockers:
`BLOCKERS.md`; checks: `VALIDATION.md`.

## Done

- Batch A: OnchainOS keys in Vercel Preview; session secret; adapters (X Layer receipts, X Layer discovery through the
  activity search, OnchainOS history and candles); canonical events; resumable ingestion (IndexedDB, cursor per chain,
  cap 5,000); FIFO ledger; metrics for 7, 30, 90, 180 days and all; three findings; template text; challenges and
  Solana linking; `/api/intelligence` (history, prices, xlayer/tx, challenge, verify, link, unlink, analyze); Batch A
  validation.

- Batch B: policy schema and compiler, replay, parity check (8/8), PES, recommendations, install and readback,
  monitoring, agent and treasury profiles, UI at `/intelligence/` (six tabs, finding detail), nav link, Postman
  collection, Batch B validation, preview deploy and smoke pass.

- Nav (Intelligence, Protection, Wallets, Simulator, Docs), Simulator route with /try redirect, readback fix, server
  copy of analyses in Postgres.

## Next (owner)

- Signed install check (clicks in VALIDATION.md), review the preview, then decide on a merge.

## Code map

- `app/src/intel/`: shared deterministic modules (types, num, limiter, accounting, metrics, findings, explain,
  pipeline, ingest, store, policy, replay, parity, pes, recommend, monitor, profiles, verify); `ui/` (App, panels,
  intel.css); `adapters/` (xlayer, xlayerDiscover); `server/` (okx, auth, db, routesB).
- `app/api-src/intelligence.ts`: one Vercel function for `/api/intelligence/*` (routed in `scripts/build-vercel.mjs`).
