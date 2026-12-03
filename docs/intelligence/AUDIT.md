# Fengce intelligence: repository audit

Audit of the Fengce repository against `FENGCE_SPEC.md` (AI wallet intelligence and adaptive protection) sections 15 and 26,
and against `FENGCE_BLUEPRINT.md`. Branch `intelligence`, from `main` at `91cd6eb`. No code, contract,
config or dependency was changed.

Statuses: **CONFIRMED** (code read, plus a mainnet manifest entry or a recorded mainnet transaction), **PARTIAL** (code
read, but evidence is fork-only, or the capability is narrower than its name), **CLAIMED ONLY** (in docs, not found in
code), **MISSING**.

## Assumptions

- The two documents are not in `docs/intelligence/` or the repo root. They were found in the Windows Downloads folder
  (`FENGCE_BLUEPRINT.md` and `fengce_ai_wallet_intelligence_adaptive_protection_spec.md`, referred to here as the spec).
  They were not copied into the repo, because this run creates only this file.
- "Configured provider" means one named in repo config, code or env names. The OnchainOS CLI counts: the MCP server uses it
  as a signer, and it is installed on the owner's machine.
- Mainnet evidence comes from `deployments/m2-demo-xlayer-196.json` (guard v3 run) and `deployments/xlayer-196-v2.json`
  plus its manifest (v2). Evidence that exists only on a fork is recorded as PARTIAL.
- The analysed wallet and the protected wallet differ. The user's history is usually on an EOA (a plain key wallet), while
  Fengce enforces on a Safe. The first slice analyses the EOA and protects a Safe owned by that EOA.
- The code freeze (tag `v1.0.1`) stays in force for `main`. Intelligence work stays on this branch and preview deploys
  until the owner lifts the freeze.

## Repo map

| Area | What is there |
|---|---|
| Language | TypeScript (app, SDK, MCP), Solidity 0.8.28 (Foundry, via_ir, cancun), a few bash and Python scripts |
| `app/` | Vite + React 18 multi-page static site, viem for chain reads. Pages are listed in `app/vite.config.ts` `PAGES` (index, start, limits, wallet, tilt-shield, try, agents, docs, install, onboard). Fengce logic lives in `app/src/fengce/*`, chain access in `app/src/lib/*` |
| `app/api-src/` | Vercel Node functions: `safe`, `circuit`, `catalog`, `install`, `simulate`, `preflight` (read-only, build calldata or simulate) |
| Deploy | Prebuilt: `vite build` then `app/scripts/build-vercel.mjs` writes `.vercel/output` (static files, functions, routes, the getokun 308 redirect); `npx vercel deploy --prebuilt --prod`. Domain fengce.greyy.cc. A copy of the site is on TapeOut DeWeb (`6.2.180.tape`) |
| `sdk/` | `@fengce/sdk` 0.2.0 (published): schema, install builder (v2 guard), `check()` (v2 and v3 reason codes), local circuit evaluation, `quote()`, Catalog reads |
| `mcp/` | `@fengce/mcp` 0.2.0 (published): MCP server with `check`, `explain_refusal`, `pay_through_safe` |
| `contracts/` | `src/core` (PinRegistry, PolicyEngine, Schema, TxFacts, Tick, Catalog, FengceFloors, Netlist, ApprovalScan), `src/safe` (FengceGuard v2, FengceGuardV3, FengceRulesV3, FengceSetupV3, AgentExecutor(V3), Inspector, SafeAdmin, FengceLimits), `src/decoders` (Uniswap V2/V3, Aave V3), `src/erc6900`, `src/erc7579`, `src/agent`, `src/binding`, `src/sim` |
| Storage | **No database.** Committed JSON: `app/public/events-snapshot.json` (Fengce events since the v2 deploy block, refreshed every 2 h by `.github/workflows/snapshot.yml`) and `app/public/circuits-index.json` (12,290 circuits). Browser `localStorage`: chosen Safe, remembered Safes, attempts made from this browser, event cache |
| CI | `.github/workflows/ci.yml` (forge and SDK tests), `slither.yml`, `snapshot.yml` |
| Env var names | `XLAYER_RPC`, `XLAYER_RPC_URL` (CI secret), `AGENT_EXECUTOR`, `CATALOG_ADDRESS`, `DEMO_AGENT`, `FENGCE_AGENT_PRIVATE_KEY` (MCP signer), `ONCHAINOS_BIN`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_OUTPUT`, `GIT_COMMIT`, `FOUNDRY_VERSION`; script-only: `PHASE`, `PLAN`, `MAX_CHUNKS`, `HOME_FILES`, `STATE`, `STEP`, `FUND`, `AGENT` |

## Contracts and deployments

| Item | Where | Mainnet |
|---|---|---|
| FengceGuardV3 | `contracts/src/safe/FengceGuardV3.sol` | `0x8f2Bee582260dF363AAfaE77cb2e1cdB63110941` (`m2-demo-xlayer-196.json` `guard`) |
| FengceRulesV3 (library) | `contracts/src/safe/FengceRulesV3.sol` | `0xbc07773b7a19b2a8e8f89adc97bde9d7752b1c2c` |
| AgentExecutorV3 | `contracts/src/safe/AgentExecutorV3.sol` | `0x3FFd99E3E2386C863fbcC16362aF233648D6695A` |
| FengceSetupV3 (create Safe + guard in one signature) | `contracts/src/safe/FengceSetupV3.sol` | `0x591E804770b0819AF1d3Ce14289215d1c3dC8dA3` |
| v2 set (18 contracts: PinRegistry, PolicyEngine, Catalog, Tick, FengceFloors, FengceGuard, decoders, FengceHook6900, FengceHook (7579), FengceAgentOwner, binding) | `deployments/xlayer-196-v2.json`, `manifest-xlayer-196-v2.json` | addresses in `AGENTS.md`; Sourcify exact match |
| Max per buy, trades per hour pins | `deployments/limits-xlayer-196.json` | NAND circuit #2 on processor `0x839b…`, counter circuit #7 on processor #180 |
| Tilt latch, Build-your-own circuit #9 | `m2-demo-xlayer-196.json` `tiltLatchPin`, `buildPin` | yes |

Key mechanics read in code:

- **Pinning, fails closed:** `PinRegistry` records the processor code hash, the beacon implementation and the REF closure.
  `PolicyEngine._evaluate` reverts `EngineNotPinned` if any of them changes. `contracts/test/fork/PinFailClosedV3.t.sol` shows this on a
  fork of mainnet state.
- **Timelocks:** `FengceLimits.sol:8-14` sets admin delay min 1 day, recovery min 2 days, recovery window min 1 day.
  `FengceGuardV3.sol:142` `PARTNER_FALLBACK = 7 days`: with a partner set, loosening waits 7 days unless the partner approves
  (`partnerApprove`). Tightening applies at once (`_tightens`, `FengceRulesV3.rulesTighten`, `capTightens`, `configTightens`).
  Guard removal only by recovery, signed by every owner (`_requireAllOwners`).
- **One policy slot:** `Config` (`FengceGuardV3.sol:57`) holds one `pinId` (stateless policy circuit), its schema and bindings,
  and one optional Tick group (`tick`, `tickGroup`). Quiet hours, hold lock and agent caps are built in and decided by the
  immutable `nandPin` (NAND #2). Tilt-shield uses the immutable `tiltTick` with two per-Safe groups.
- **Default deny:** `TxFacts.decode` reverts `TxUnsupportedCall` for any call it cannot decode unless `(target, selector)`
  is allowlisted by the Safe (`setAllowlisted`, timelocked after the first configuration). Delegatecall is allowed only to
  MultiSendCallOnly, checked by code hash (`_checkBatch`).

## Capability matrix

Columns: contract support / circuit used / SDK exposure / X Layer deployment / evidence / limits.

| Policy | Status | Contract | Circuit | SDK | Deployed | Evidence | Limits |
|---|---|---|---|---|---|---|---|
| Max per buy | CONFIRMED | GuardV3 `_policy` (CIRCUIT code 1) | NAND #2 (in0 = AmountGt cap, in1 = TokenIs USDT0) | `MAX_BUY_PIN`, `check()` maps it to `MAX_PER_BUY`; v3 install only in app (`app/src/fengce/v3.ts`) | yes | refuse tx `0x78dd364b25…` (3 USDT0 over 2 USDT0, code 1); allowed swap `0xafb795f9f4…` | USDT0 only; per transaction; occupies the single policy slot |
| Trades per hour | CONFIRMED (install), no recorded refusal | GuardV3 `_advanceTick` (code 2) | counter #7 on #180 via Tick, N fixed per pin (15 pins) | schema in app `engine.ts`; Tick artifact in SDK | yes | v3 install `0xf3dfa64b…` sets 5 per hour | Fixed UTC clock hours (`Tick.sol:22`, `period` epoch aligned), not rolling; counts swaps, not amounts; occupies the single Tick slot |
| Quiet hours | CONFIRMED | `FengceRulesV3.facts` quietA/B, NAND #2 (code 3) | NAND #2 | reason code only | yes | M2b `quiet` txs, refusedCode 3 | Swaps only; UTC hours; one window |
| Hold lock | CONFIRMED | `facts` holdA/B from `lastBuy[safe,token]` (code 4) | NAND #2 | reason code only | yes | M2b `hold` txs, holdSeconds 21600, refusedCode 4 | Blocks selling a token bought less than N seconds ago; swaps only |
| Tilt-shield | CONFIRMED | `FengceRulesV3.tilt` (code 5) | counter #7 (period 1800 s) + tilt latch, via immutable `tiltTick` | reason code only | yes | 4 buys `tilt` txs, refusal `0x52fa8d40…` code 5 | See Runtime inputs: buy count per fixed half hour plus size vs usual buy; **no profit or loss** |
| Per-agent caps | CONFIRMED | `setAgentCap`, `facts` capA/B (code 6), key (Safe, module, agent) | NAND #2 | `pay_through_safe` in MCP | yes | `agent` txs: 0.3 allowed, denied code 6, cap 0.5 per day | Amount per **UTC day** (fixed), quote token only, only for calls through a module (AgentExecutorV3) |
| Partner approval | CONFIRMED | `Rules.partner`, `partnerApprove`, `partnerClearTilt`, `PARTNER_FALLBACK` | none (timelock) | none | yes | `partner`, `partner2` txs (scheduled, approved early, applied) | Partner change itself counts as loosening |
| Admin key guard (template) | PARTIAL | GuardV3 admin selectors timelocked, delegatecall only to MultiSendCallOnly | NAND #2 cap | none | guard yes, template install not on mainnet | fork only: `app/scripts/templates-fork.mts`, `PinFailClosedV3.t.sol` delegatecall test | Delegatecall allowlist fixed to MultiSendCallOnly (template `gap`) |
| Vault (template) | PARTIAL | Same as max per buy, applied to USDT0 sends; cap raise waits 1 day (7 with partner) | NAND #2 | none | template install not on mainnet | fork only (`templates-fork.mts`) | Big sends are refused, not queued; USDT0 only |
| Treasury (template, hidden) | PARTIAL | cap + Catalog Periodic Spending Budget #18 via Tick | NAND #2 + #18 | none | not on mainnet | fork only | Budget counts transactions, not amounts (template `gap`) |
| Any circuit as a rule | PARTIAL | `configure` with any pin and schema; Catalog listing and Build-your-own | any pinned circuit | `buildInstall` (v2), schema tools, `quote()` | yes for Catalog and Build-your-own | `catalog` and `build` txs (code 1 refusals); unlisted import fork only (`import-fork.mts`) | Replaces max per buy; stateful import uses the Tick slot |
| Rolling spend cap (amount) | MISSING | No amount-summing state for owner transactions. Agent caps sum amounts per UTC day, agents only | none | none | no | none | Needs a new stateful adder circuit in the Tick slot, or a guard change |
| Recipient allowlist | PARTIAL | TxFacts sources `To`, `ToIs`, `Recipient`, `RecipientIsForeign` can feed a policy circuit | none shipped | schema `BINDING_SOURCES` | no | none | Size bounded by circuit inputs; takes the policy slot (replaces max per buy unless one combined circuit is built) |
| Contract allowlist | PARTIAL | Default deny of undecodable calls + `allowlisted[safe][target][selector]` | none | `buildInstall` options | guard yes | `TxUnsupportedCall` shown in fork tests | Only covers calls the decoder does not understand; transfers, approvals and decoded swaps are not limited by it |
| Cooldown after a loss | MISSING | No price or PnL input anywhere on chain | none | none | no | none | Not possible in v1 (see conflict a) |
| Token approval restrictions | PARTIAL | Approvals decoded as `Kind.Approval` with allowance amount; NFT approve and setApprovalForAll denied unless allowlisted; existing approvals found at install (`preflightTokens`) | policy circuit sees them | `buildInstall` preflight | guard yes | claim `approvals` fork-tested (v2) | No shipped "max approval" rule in v3 UI |
| Treasury caps | PARTIAL | see Treasury template | | | | fork only | No amount budget |
| Session key scope | PARTIAL | AgentExecutorV3: agent key, optional `expiresAt`, plain calls only, same guard checks plus per-agent cap; `ActorIs` source exists | none for scope | MCP | yes | `agent` txs | No per-agent target or token scope beyond what the one policy circuit encodes |
| Other wallet adapters | PARTIAL | FengceHook6900, FengceAgentOwner, FengceHook (7579) | v2 engine | none | deployed (v2) | fork only (`docs/WALLETS.md`) | Coinbase and EIP-7702 are agent-only; the owner key is not bound |

## Runtime inputs

What a check can see at execution time (guard v3, pre-execution):

| Input | Source |
|---|---|
| Transaction facts | `TxFacts.Facts` (`TxFacts.sol:68`): kind (Native, Transfer, Approval, Call, Swap, Lending), to, value, token, amount, selector, actor, tokenOut, minAmountOut, recipient, deadline, lending action |
| Bindings into the policy circuit | `TxFacts.Source` (`TxFacts.sol:41`): raw fields above plus comparisons `AmountGt`, `ToIs`, `TokenIs`, `ActorIs`, `RecipientIsForeign` |
| Decoded protocols | Uniswap V2 and V3 routers (swaps), Aave V3 pool (lending), via per-Safe decoders |
| Time | `block.timestamp`: quiet-hours UTC hour, hold-lock age, agent UTC day, Tick period index |
| Stored per-Safe state (FengceRulesV3) | last buy time per token, usual buy size (moving average: 3/4 old + 1/4 new) and buy count, Tilt trip time, agent spend per UTC day |
| Tick state | per group, reset each fixed period (`floor(timestamp / period)`); counter #7 counts calls |
| Outcome facts | `Outflow`, `AllowanceIncrease` exist as sources but are set only by the v2 post-execution Inspector. Guard v3 `checkAfterExecution` only rolls back the Tick and finishes the journal (`FengceGuardV3.sol:358`) |

Not visible: token prices, USD values, portfolio balances, profit and loss, positions, any history beyond the counters
above, activity on other chains, and anything off chain.

**Does Tilt-shield count buys or track PnL? It counts buys.** From `FengceRulesV3.tilt` (`FengceRulesV3.sol:317`) and
`facts`/`record`: a "buy" is a decoded swap paying the quote token (`_isBuy`). Each buy advances counter #7 in the Safe's
count group (period 1800 s, fixed UTC half hours); when the counter refuses (more than N buys in that half hour) or the
buy is at least `tiltMultX10/10` times the usual buy size (after 3 buys of history), the latch trips and buys are refused
(code 5) for `tiltCooldown` seconds, unless the partner clears it. No price, sale proceeds or PnL is read.

## Install flow

| Step | Where |
|---|---|
| Encode | Rules: `FengceRulesV3.Rules` built by `rulesFor` (`app/src/fengce/v3.ts:90`) from `V3Settings` (maxPerBuy, tradesPerHour, tilt, quiet, hold, partner). Policy: `ConfigInput` (pinId, schema layout, bindings, delays, preflight lists) by `configureInput` (`engine.ts:111`) or a Catalog or imported circuit (`catalogInstall.ts`, `importInstall.ts`) |
| New Safe | `createSafeV3Calldata` (`v3.ts:209`): one factory call through FengceSetupV3 |
| Existing Safe (no guard) | `v3InstallCalls` (`v3.ts:109`) or `templateCalls`, packed by `multiSend`, guard set last; `/install` builds a Safe Transaction Builder file (`installFile.ts`) |
| Changes | `v3ChangeCalls` (`v3.ts:182`): tightening sent directly, loosening wrapped in `scheduleAdmin` |
| Pre-send check | `simulateSafeTx` (`wallet.ts:261`) simulates `execTransaction` from the owner; `reasonOf` turns revert data into a reason |
| Readback | `readInstalled` (`reads.ts:74`: `configOf` plus bindings read from guard storage), `readV3` (`v3.ts:155`: rules, caps, spend, Tilt state from the ERC-7201 slot). Called after install (`TemplatesPanel` `onDone`) |
| Verification | PARTIAL: values are read back and shown; there is no compare of intended config against installed config, no policy hash or manifest per Safe |
| SDK | `buildInstall` targets the v2 guard only; no v3 install builder in the SDK. `check()` simulates against either guard |
| Quote and gas | `sdk quote()` (`sdk/src/quote.ts:204`) writes certificates with gas measured on the Safe path on a fork; app reads stored ones (`app/src/lib/quotes.ts`). `PolicyEngine.evalGasCap` is immutable per engine |
| Local evaluation | `evaluateLocally`, `evaluateTrace`, `localFacts` (`sdk/src/evaluate.ts`) run a circuit on facts in TypeScript, same result as on chain (claim `trace-equals-eval`). Built-in v3 rules (quiet, hold, Tilt, agent caps) have no TypeScript model |

## Wallet connection, users and the activity view

- Connection: EIP-6963 injected wallets plus `window.ethereum` fallback, X Layer network switch (`app/src/fengce/wallet.ts`);
  Safe{Wallet} Safe Apps SDK when opened inside app.safe.global (`safeApp.ts`). Nothing holds keys.
- Users and sessions: **none stored server side**. No accounts, no sign-in message, no nonce challenge. Per browser
  `localStorage` only: last wallet, chosen Safe, remembered Safes per owner, attempts.
- "Every allowed and refused action" (`app/src/fengce/chainActivity.ts`), sources in order:
  1. `events-snapshot.json` `activity` rows (4 Safes) and Fengce events (v2 guard, AgentExecutor, Catalog, guard v3).
  2. Executed Safe transactions found by binary search over historical `nonce()` reads, then the block's logs and the
     receipt's token transfers (decoded as swap or send).
  3. Owner refusals: reverted owner transactions to the Safe, found by the owner's own nonce, and v3 `Refused` events
     written by `recordRefusal`.
  4. Agent calls and `Denied` events from the event history (live `eth_getLogs` scan in 101-block windows).
  5. This browser's simulated or sent attempts (`activity.ts`).
- Reuse for ingestion: (2) and (4) are X Layer readers that need no indexer, but they are slow (about 25 calls per Safe
  transaction) and work per Safe, not per EOA. They suit verification and Fengce events, not full EOA trade history.

## Data sources and providers

| Chain | Provider | Configured as | Live call (one each) | History depth | Rate limit | Prices |
|---|---|---|---|---|---|---|
| X Layer | `rpc.xlayer.tech` | default RPC (`app/src/lib/chain.ts:9`) | `eth_getBalance` at block 16,777,216: answered (archive state reads work) | full via archive reads; no address history API | 7 requests per second (headers) | no |
| X Layer | `xlayerrpc.okx.com` | second RPC | `eth_getLogs` on guard v3 over 101 blocks: answered `[]` | `eth_getLogs` max about 100 blocks per request | 7 per second | no |
| X Layer | private RPC | `XLAYER_RPC_URL` (CI secret) | not called (value not available here) | unknown | unknown | no |
| X Layer, Ethereum, Solana | OnchainOS CLI (OKX Web3) | used by MCP as signer (`ONCHAINOS_BIN`); also offers `market price/prices/kline`, `market portfolio-overview` (realized and unrealized PnL, win rate), `portfolio-dex-history`, `portfolio-recent-pnl`, `portfolio all-balances`, `security tx-scan` | `market portfolio-dex-history` for the demo Safe on xlayer with `--since 30d`: API error 51000 "query time range must be within the last 6 months" (the CLI's `--since` looks mishandled; not retried, per the one-call limit) | **6 months** for DEX history (from the error) | unknown | yes (`market price`, `kline`) |
| X Layer | OKLink | explorer links only | none | | | |
| Ethereum | none in repo | | | | | |
| Solana | none in repo | | | | | |
| Any | price feed | none in repo | | | | |

Not verified: whether OnchainOS portfolio and PnL endpoints cover xlayer (its own chain list names ethereum and solana),
the API's rate limits, and whether server-side use (a Vercel function) has its own API key path.

## Claims versus code

| Blueprint says | Code says |
|---|---|
| "Refusals carry a reason code (`MAX_PER_BUY`, …)" | Guard v3 emits code 1 `CIRCUIT` for max per buy. `MAX_PER_BUY` is an SDK label (`check.ts:9`) applied when the pin is NAND #2 |
| "Pause buying after 4 buys in half an hour" | Fixed UTC half hours (`TILT_WINDOW = 1800`, Tick epoch periods). 4 buys across a boundary do not trip. A size trip (3x usual) also exists |
| "Loosen after 1 day" | 1 day without a partner; 7 days with a partner unless the partner approves earlier |
| "Vault (small sends now, big ones tomorrow)", "big withdrawals wait a day" | Big sends are refused. The owner schedules a cap raise (1 day) and then sends. No queued or delayed transfer exists |
| "Other smart wallets (Coinbase Smart Wallet, EIP-7702, ERC-6900) get a removable hook" | ERC-6900 is a hook whose uninstall waits 2 days. Coinbase and EIP-7702 are agent-only (an extra owner); the owner key is not bound (`docs/WALLETS.md`) |
| Templates and "any circuit" listed under "all live on X Layer mainnet" | Admin key guard, Vault and unlisted import are fork-tested only (claims `templates`, `import-any-circuit`). Catalog install and Build-your-own have mainnet txs |
| "See every allowed and refused action" | Owner refusals revert and leave no log; the app shows them only if recorded with `recordRefusal` or sent or simulated in this browser |
| "Developer tools: `@fengce/sdk` (`check()`)" | True, but the SDK install builder is v2 only; guard v3 install exists only in the app |
| "Guard v3 runs one policy circuit plus one stateful circuit" | Accurate for user-chosen circuits; the built-in rules use the fixed NAND #2 and the Tilt Tick in addition |
| "Tighten instantly, loosen after 1 day, remove guard after 2 days" | Matches (`FengceLimits.sol`); removal also needs every owner and runs inside the recovery window |

No CLAIMED ONLY capability was found: every blueprint feature has code. The gaps above are scope and wording.

## Spec versus shipped

| Spec section | Tag | Reason |
|---|---|---|
| 2 Networks and enforcement boundary | REUSABLE | Enforcement is X Layer only already; nothing on chain reads other chains |
| 4 UX journey | NEEDS BUILD | No analysis pages; install, change and readback screens exist to reuse |
| 6 Identity, linking, ownership proof | NEEDS BUILD | No accounts, sessions or signed challenges today; wallet connection reusable |
| 7 Ingestion and normalization | NEEDS BUILD | X Layer RPC readers exist per Safe; no EOA history, no Ethereum or Solana. OnchainOS DEX history is the likely source |
| 7.3 Canonical event, decoders | REUSABLE (partly) | `TxFacts` and the Uniswap/Aave decoders define swap, transfer, approval, lending kinds for X Layer; spec categories beyond that need building |
| 8 Accounting (FIFO, PnL, fees) | NEEDS BUILD | Nothing exists; prices needed (OnchainOS `market`). OnchainOS PnL can cross-check, not replace, own accounting |
| 9 Behaviour detectors | NEEDS BUILD | None exist; Tilt-shield is the on-chain analogue of overtrading and size escalation |
| 10 Risk scoring | NEEDS BUILD | None exist |
| 11 Historical policy replay | NEEDS BUILD on REUSABLE parts | SDK `evaluateLocally`/`localFacts` replay stateless circuits exactly; v3 built-in rules and Tick need a TypeScript model (or a fork replay with the existing `app/scripts/*-fork.mts` pattern) |
| 11.2 Counterfactual PnL | NOT POSSIBLE IN V1 | Spec itself forbids exact claims; keep to allowed, refused counts |
| 12/17 PES | NEEDS BUILD | Pure computation over replay output; enforceability input can come from the matrix above |
| 13 Policy catalogue | CONFLICTS (partly) | Rolling amount cap, loss cooldown and allowlist-plus-cap-plus-budget are not enforceable today; v1 catalogue must be the CONFIRMED rows |
| 14 Schema and compiler | REUSABLE | Compile to `V3Settings` + optional `{pinId, schema, bindings}` + `setAgentCap`; reject the rest (conflict c) |
| 15 Enforcement, install, readback | REUSABLE | `v3InstallCalls`, `createSafeV3Calldata`, `v3ChangeCalls`, `simulateSafeTx`, `readInstalled`, `readV3`; add an intended-versus-installed compare |
| 15.3 Lifecycle states | NEEDS BUILD | No stored state; derive from chain (Configured, scheduled, applied events) plus local drafts |
| 15.5 Owner and EOA limits | REUSABLE | Already documented in `docs/WALLETS.md` and `docs/THREAT-MODEL.md` |
| 16 Adaptive learning | NEEDS BUILD | Later phase; auto-tightening still needs an owner signature per change (no delegate path) |
| 18.1 Trader profile | NEEDS BUILD | First slice |
| 18.2 Agent profile | REUSABLE (partly) | Agent caps, expiry, Denied events exist; analysis missing |
| 18.3 Treasury profile | CONFLICTS (partly) | Amount budgets and allowlist-plus-cap are not enforceable together today |
| 19 Data model | NEEDS BUILD | No database; first slice can run without one |
| 21 Security (prompt injection, schema validation) | NEEDS BUILD | No LLM in the product today; MCP already avoids prompt input in policy decisions (claim `no-prompt-input`) |
| 23 Testing | REUSABLE pattern | Fork scripts and forge fork tests are the pattern for compiler and install tests |

Suspected conflicts:

- **(a) Loss cooldown: CONFIRMED conflict.** Tilt-shield counts buys and compares size; no price or PnL reaches the
  guard (Runtime inputs). A loss-triggered cooldown is NOT POSSIBLE IN V1 on chain. Use losses off chain to calibrate
  static settings (lower max per buy, lower Tilt N, longer Tilt cooldown, hold lock, quiet hours).
- **(b) One policy circuit plus one stateful circuit: CONFIRMED, with a nuance.** `Config` has one `pinId` and one Tick
  group (`FengceGuardV3.sol:57`). A cap and a recipient allowlist can share one stateless circuit if a combined circuit is
  built (Build-your-own makes NAND circuits), but it then replaces max per buy. The real blocker is that no stateful
  circuit sums amounts for owner transactions, so a rolling amount cap is MISSING whatever it is combined with, and the
  Tick slot is shared with trades per hour.
- **(c) Compiler must emit what install already accepts: CONFIRMED.** The accepted inputs are `V3Settings` (`v3.ts:74`),
  one `ConfigInput` (pin, layout, bindings, delays), `configureTick`, `setAllowlisted`, `setDecoder` and `setAgentCap`.
  The policy schema should be a thin typed layer over these, with a capability check that rejects anything else.

## Recommended first slice

1. **Profile:** Trader, X Layer only for analysis in step one; add Ethereum through the same provider after it works.
2. **Policy:** max per buy (USDT0) plus Tilt-shield settings (N buys per half hour, size multiple, cooldown), all
   CONFIRMED on mainnet. Calibrate from the user's buy-size distribution (for example the 90th percentile of past buy
   sizes) and buy bursts per half hour. No new circuit.
3. **Provider:** OnchainOS `market portfolio-dex-history` and `market price`/`kline` for swaps and prices, X Layer public RPC
   for verification and Fengce events. Cap the window at the 6-month limit and show it as coverage.
4. **Replay:** TypeScript port of the v3 rule checks for max per buy and Tilt-shield (fixed half-hour count, usual-size
   average, cooldown), checked against `evaluateLocally` for NAND #2 and against a fork run of the same sequence.
5. **Compile and install:** typed schema to `V3Settings`; install on a new Safe with `createSafeV3Calldata`, or change an
   existing v3 Safe with `v3ChangeCalls`; then compare `readV3`/`readInstalled` with the intended values.
6. **Demonstrate:** one allowed and one refused buy on the new Safe, as in the M2 run.
7. **Where code lives:** pure modules in `app/src/intel/` (mirrors `app/src/fengce/`), page `app/src/pages/intelligence.tsx`
   with `app/intelligence/index.html` added to `PAGES`, provider calls in `app/api-src/intel-*.ts` so keys stay server side.
8. **Isolation:** work only on branch `intelligence`; deploy as Vercel preview (no `--prod`); page not linked from the nav,
   `noindex` until launch; no change to `main`, the live site or `6.2.180.tape` during the freeze.

## Things I need from the owner

- OKX Web3 / OnchainOS API credentials usable from a server (key, secret, passphrase, project id), and its rate limits.
- Confirmation that the OnchainOS portfolio and DEX-history endpoints cover X Layer (or a choice of another X Layer
  history source).
- A wallet (EOA) with real X Layer swap history to analyse, and permission to use it as a test subject.
- An Ethereum data source decision: OnchainOS, or an Etherscan v2 API key.
- A Solana data source decision (OnchainOS lists Solana) for the later optional step.
- An LLM API key for the explanation layer, when that step starts.
- A database choice and account (for example Vercel Postgres or Neon) when stored analyses are needed; not needed for the
  first slice.
- Go-ahead to create Vercel preview deployments from the `intelligence` branch.
- Decision on when the code freeze ends for `main`.
