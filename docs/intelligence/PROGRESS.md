# Progress

Branch `intelligence`. Brief: `AUDIT.md` (ground truth) and `FENGCE_SPEC.md`. Decisions: `DECISIONS.md`; blockers:
`BLOCKERS.md`; checks: `VALIDATION.md`.

## Done

- Batch A: OnchainOS keys in Vercel Preview; session secret; adapters (X Layer receipts, X Layer discovery through the
  activity search, OnchainOS history and candles); canonical events; resumable ingestion (IndexedDB, cursor per chain,
  cap 5,000); FIFO ledger; metrics for 7, 30, 90, 180 days and all; three findings; template text; challenges and
  Solana linking; `/api/intelligence` (history, prices, xlayer/tx, challenge, verify, link, unlink, analyze); Batch A
  validation.

## In progress

- Batch B: policy schema and compiler, replay, parity check, PES, recommendations, install and readback, monitoring,
  agent and treasury profiles, UI.

## Next

- Postman collection, production build once, preview deploy, smoke pass, final report.

## Code map

- `app/src/intel/`: shared deterministic modules (types, num, limiter, accounting, metrics, findings, explain,
  pipeline, ingest, store); `adapters/` (xlayer, xlayerDiscover); `server/` (okx, auth, db, routesB).
- `app/api-src/intelligence.ts`: one Vercel function for `/api/intelligence/*` (routed in `scripts/build-vercel.mjs`).
