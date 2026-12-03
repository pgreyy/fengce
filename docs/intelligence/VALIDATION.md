# Validation

## Batch A (ingestion, normalization, accounting, findings), 2026-12-03

Wallet: the demo Safe `0x637A7BEe8a71A750923Cd023d4666eb89A2a5208` on X Layer, and its owner `0x6eAC9821430aCa193a717a7C17D68f8033D46087` on Ethereum through OnchainOS.

Run (scratch runner, not committed): discovery found 13 executed Safe transactions in 44 s; they became 43 events after the decoder fix (25 configuration changes, 6 swaps, 6 approvals granted, 6 revoked); OnchainOS returned 0 Ethereum events for the owner over 178 days. 6 buys priced (median 0.1998 USD), 0 closed trades, so every PnL metric is hidden and all three findings say "insufficient evidence", as designed.

Hand check of three transactions. Our values against the raw receipt read independently with `cast receipt` and `cast call decimals()` on the public RPC. Explorer links are given for a visual check; the OKLink page itself was not fetched (it redirects and renders in the browser).

| Transaction | Field | Ours | Chain | Result |
|---|---|---|---|---|
| [`0xafb795f9…17b6`](https://www.oklink.com/x-layer/tx/0xafb795f9f4c86f301734f61e6f282bf3cc528125b8351c0858c6bfce2af217b6) | classification | SWAP (one trade, 2 legs) | Transfer USDT0 Safe to pool, WOKB pool to Safe | match |
| | amount out | 0.2 USDT0 (raw 200000) | 200000 | match |
| | decimals | 6 | `decimals()` = 6 | match |
| | amount in | 0.002368880586321029 OKB | 2368880586321029 wei | match |
| | fee | none for the Safe (feePaidBy other) | paid by owner `0x6eac…7087`: 37718501885925 wei | match |
| | router | "unknown DEX" | SwapRouter02 called inside MultiSend | **mismatch, fixed**: router now named when its address is in the calldata |
| [`0x26baa17c…0f70`](https://www.oklink.com/x-layer/tx/0x26baa17ca5b743fdaefc6c2df186f96e8aa1eb738ec5b7b5f3126a5894fd0f70) | classification | SWAP + approval granted + revoked + guard Alarm | Transfers as above, Tilt-shield trip Alarm from guard v3 | match ("guard event" became "Alarm" after adding the event to the decoder) |
| | amounts | 0.2 USDT0 out, 0.002368541267632012 OKB in | 200000 and 2368541267632012 | match |
| [`0xf3dfa64b…7fc8`](https://www.oklink.com/x-layer/tx/0xf3dfa64beb16a5a7674e52f1bd6622e306b9373bf7fdde25a25c065939a37fc8) | classification | 12 smart-account configuration changes (EnabledModule, ChangedGuard, ChangedModuleGuard x2, Configured, DecoderSet x4, TickConfigured, RulesSet, AgentCapSet) | 22 logs from the Safe, guard v3, AgentExecutorV3 and Tick | match (Tick and executor logs are not about the Safe and are not events) |

First run showed 6 Safe executions as UNKNOWN; the decoder now reads Fengce guard events and Safe `execTransaction` targets (decoder version 2).

## Batch B (replay, recommendation, install readback), 2026-12-03

Same demo Safe. Ingestion re-run after the router fix: 13 transactions, 43 events, 6 X Layer buys through SwapRouter02.

Replay with the installed values (max per buy 2 USDT0, Tilt-shield 4 buys per half hour, 6 h cooldown): 6 checked, 6 allowed, 0 refused, 1 trip, 7 not checked (configuration and approvals only). Recommendation: one candidate (the 75th, 90th and 95th percentile caps are all 0.2 USDT0, merged), Tilt-shield at 5 buys per half hour, 6 h; score "not evaluable" (6 buys, no target pattern), shown with that note.

Hand check of three transactions: replay against the receipt read with `cast receipt` on the public RPC (guard v3 `0x8f2Bee582260dF363AAfaE77cb2e1cdB63110941`).

| Transaction | Replay | Chain | Result |
|---|---|---|---|
| [`0xf700d23e…1f7e`](https://www.oklink.com/x-layer/tx/0xf700d23ea538721ce771b2953ac76c340ec5e9ad8d701181a2e87fcb2c9d1f7e) (09:33:26 UTC, 1st buy in the 09:30 half hour) | allowed, count 1, no trip | status 1, no guard log | match |
| [`0x26baa17c…0f70`](https://www.oklink.com/x-layer/tx/0x26baa17ca5b743fdaefc6c2df186f96e8aa1eb738ec5b7b5f3126a5894fd0f70) (09:33:36, 4th buy) | allowed, trips Tilt-shield | status 1, guard `Alarm` with ref 1795793616 = trip time 1795772016 + 21600 s | match |
| [`0xf0125acc…9f81`](https://www.oklink.com/x-layer/tx/0xf0125accabbfb3b57adb4a3151ed30f814ee4c100b90acf77818cef6f9199f81) (15:37:46, 0.05 USDT0) | allowed: cooldown over, latch cleared | status 1 at 1795793866, after 1795793616 | match |

Parity check on the preview (`GET /api/intelligence/parity`): all 8 recorded decisions match (`allMatch: true`), including the code 1 refusal and the code 5 pause.

Install readback on the preview (`GET /api/intelligence/installed`) against the demo Safe: guard, Tilt-shield on, 4 per half hour and 6 h all match; a policy with 0.15 USDT0 reports the on-chain 2 and state `failed`, as it should.

Not run: a signed install or change. No owner key is available and the product never signs for the user. To finish it, the owner:

1. Opens `/intelligence/` on the preview, connects the owner wallet `0x6eAC…7087`, chooses the demo Safe `0x637A…5208` in the header.
2. Clicks **Analyse this wallet** and waits for "Analysis updated".
3. Opens **Protection**, sets Max per buy to `1.5` (tighter than 2, so it applies at once), keeps Tilt-shield on, 4, 6 h.
4. Clicks **Validate and simulate**: the review must show "Simulation passes" and one direct call.
5. Ticks the approval box and clicks **Sign in my wallet**; signs one transaction (gas only, no funds move).
6. Waits for the readback table: every row "match", state "Active". Optional: set the cap back to 2 the same way (a loosening, shown as "scheduled, 1 day").
