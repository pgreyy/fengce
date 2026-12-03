# Soft blockers

What, why, and what is skipped. None of these stops the build.

- **Database not attached.** Installing the free Neon Postgres through the Vercel Marketplace (`vercel integration add neon --billing-plan free_v3`, Preview and Development only) needs accepting Neon's terms for the owner's account; the run's permission check refused it. Skipped: server-side storage of analyses and links. Analyses live in the browser; nonce replay protection holds per function instance only. Owner: run the command above (or add Neon in the Vercel dashboard); the code switches to Postgres when `DATABASE_URL` appears.
- **X Layer incoming transfers are not indexed.** No indexer key is configured and the public RPC allows log scans of only 100 blocks; OnchainOS history had no X Layer records for the demo wallets. Skipped: deposits sent by others. X Layer coverage is always `partial`.
- **Safe module (agent) transactions are not found by the nonce search.** Module calls do not raise a Safe's nonce. Skipped in ingestion; agent activity comes from Fengce events on the Agents profile only.
- **OnchainOS history has no transaction hashes or fees.** Ethereum and Solana events cannot be linked to explorers, and their fees are unknown. Coverage `partial`.
- **OnchainOS window limits.** Longest accepted window about 75 days, earliest begin about 179 days back. Default window is 178 days, not 180.
- **No signer for an end-to-end install check.** No owner key is available to the run and the brief forbids signing for the user. The install path was simulated and the readback read from chain; the signing step needs the owner (clicks in VALIDATION.md).
- **Thin data on the demo wallets.** 6 buys and no closed trades: PnL metrics are hidden, findings are "insufficient", and the PES is "not evaluable". The code paths that need more data were checked only by type checks and the parity replay.
