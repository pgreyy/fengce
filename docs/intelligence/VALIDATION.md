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
