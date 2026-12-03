# Fengce: final blueprint

Limits your wallet keeps, even on you. Live at [fengce.greyy.cc](https://fengce.greyy.cc), on X Layer mainnet.

## 1. What Fengce is

Fengce puts limits inside a Safe wallet on X Layer, so the wallet itself refuses anything outside them.
A Safe is a smart contract wallet; X Layer is OKX's blockchain, where Fengce runs.
The limits hold for every app, every agent and the owner too, and loosening them is slow and public.
An intelligence layer reads a wallet's history, finds patterns and suggests limits before you sign anything.

## 2. What is live today

| Feature | Where in the nav | Status |
|---|---|---|
| Max per buy | Protection, Max per buy | Live on mainnet |
| Trades per hour | Protection, Trades per hour | Live on mainnet |
| Tilt-shield | Protection, Tilt-shield | Live on mainnet |
| Recommended limits from your history | Protection, Recommended | Live; the limits it suggests are enforced on X Layer |
| Templates: Admin key guard, Vault | Protection, Templates | Tested on a mainnet copy only |
| Custom circuits from the Catalog | Protection, Custom circuits | Live on mainnet for listed circuits; unlisted ones tested on a mainnet copy only |
| Wallet analysis, findings, metrics | Intelligence | Live; X Layer observed, Ethereum and Solana analysis only |
| Backtesting and the parity check | Intelligence, Backtesting tab | Live |
| Connected wallets, Solana link | Wallets, Connected wallets | Live; Solana is analysis only |
| Per agent daily cap, OKX Agentic Wallet | Wallets, Agents | Live on mainnet |
| MCP server for AI agents | Wallets, MCP server | Live on mainnet |
| Install file for any X Layer Safe | Wallets, Safe{Wallet} setup | Live on mainnet |
| Simulator (was Try) | Simulator | Live on mainnet |
| Docs and proof for judges | Docs | Live |

A circuit is a small public logic block stored on X Layer by TapeOut; nobody can edit it once it is there.
A mainnet copy is a local fork: a private replica of the real chain used for testing, where no real money moves.

## 3. How to use it

### Intelligence

1. Connect your wallet with Connect wallet at the top right, and pick your Safe if you have one.
2. Open Intelligence and press Analyse this wallet. It reads X Layer and Ethereum, and Solana if linked, up to 180 days back.
3. Read Overview for coverage and totals, then the Intelligence tab for findings. Each finding shows its evidence, sample size and limits.
4. Open Backtesting, enter a max per buy and Tilt-shield values, and press Run replay.
5. The replay shows what each past buy would have done under that rule, plus a Policy Effectiveness Score.

A replay replays your own history in order under the guard's real rules.
The score (PES) rates a rule from 0 to 100 on risk caught, normal activity kept, evidence, robustness and whether it can be enforced.

### Protection

1. Open Protection, Recommended. Fengce proposes limits from your own buys, or you type your own.
2. Press Validate and simulate. The review shows every change, the policy hash and whether the simulation passes.
3. Tick the approval box and press Sign in my wallet. You sign one transaction in your own wallet; Fengce never signs for you.
4. The readback table reads your Safe from X Layer and shows Active only when every value matches what you approved.

A policy hash is a fingerprint of the exact limits you approved, so a later change is easy to spot.
You can also set limits directly on Limits and Tilt-shield, as before.

### Wallets

1. Connect your EVM wallet. Your Safe is chosen in the wallet menu at the top right.
2. Under Wallets, Connected wallets, press Prove the EVM wallet and sign a short message. It moves nothing.
3. With ownership proved, your analyses are saved to the database and come back on another visit.
4. Press Link a Solana wallet and sign a second message in Phantom, Solflare or Backpack. Solana is analysis only.

EVM wallet means an Ethereum style wallet such as MetaMask or OKX Wallet.

### Simulator

1. Open Simulator and connect the Safe that has limits.
2. Try a swap under your cap: it goes through on Uniswap V3.
3. Try a swap over your cap: your Safe refuses it with the reason, before any money moves.

### Agents

1. Open Wallets, Agents.
2. Add an agent key and give it a daily cap. The agent then pays through your Safe under your limits plus its own cap.
3. Use the OKX Agentic Wallet as the agent key, or connect any AI agent through the MCP server.

MCP is a standard way for AI agents to call tools; Fengce's MCP server lets an agent check a payment, then pay through the Safe.

## 4. How enforcement works

A guard is a contract a Safe asks before every transaction; Fengce's guard v3 refuses anything outside your limits.
Max per buy is checked by a pinned TapeOut circuit; Tilt-shield and trades per hour use counter circuits that reset each period.
Pinned means the guard records the circuit's exact code, so if the circuit ever changes, the guard refuses instead of trusting it.
Tightening a limit applies at once. Loosening it waits one day. Removing the guard waits two days.

## 5. How intelligence and Tilt-shield differ

Intelligence advises off chain: it reads history in your browser and on our server, and only suggests.
Tilt-shield enforces on chain: the guard counts your buys per half hour and pauses buying when you go past your number.
Tilt-shield counts buys and their size; it does not know prices, profit or loss.

## 6. What it cannot do yet, and why

- No independent security review yet. Use small amounts only.
- Cooldown after a loss: the guard sees no prices or profit and loss, so this stays analysis only.
- Rolling spend cap by amount: no shipped circuit adds up amounts over time for owner transactions.
- Recipient allowlist, and an allowlist plus a cap together: guard v3 holds one policy circuit and one counter per Safe.
- Rules triggered by Ethereum or Solana activity: a guard on X Layer cannot see other chains.
- X Layer incoming transfers and agent (module) calls are not indexed, so X Layer coverage always shows partial.
- Ethereum and Solana history from OnchainOS has no transaction hashes or fees, and reaches about 178 days back.
- Tilt-shield's buy count is fixed at install. Changing it means a new Safe.
- Safes on the older guard need a two day recovery before moving to guard v3.
- Analyses bigger than about 4.5 MB are not saved to the database; they stay in the browser.
- A signed install from the Recommended flow has been checked read only, not yet signed end to end by the owner on the demo Safe.

OnchainOS is OKX's data service for wallet history and prices, used here for Ethereum and Solana.

## 7. What comes next

1. Owner signs one install from Recommended on the demo Safe and records it in VALIDATION.md.
2. Independent security review, before real money.
3. Alerts by email or Telegram when a change is scheduled or a buy is refused, so the one day wait protects you.
4. A circuit that adds up amounts, for a real rolling spend cap and a Treasury template.
5. Indexing for X Layer incoming transfers and agent calls, so coverage can reach complete.
6. More chains, once X Layer is solid.

## 8. Links

- App: [fengce.greyy.cc](https://fengce.greyy.cc). On chain copy of the site: [6.2.180.tape](https://6-2-180.tapekit.org/)
- Repo: [github.com/pgreyy/fengce](https://github.com/pgreyy/fengce). Proof for judges: [docs/judges.md](judges.md)
- SDK: [@fengce/sdk](https://www.npmjs.com/package/@fengce/sdk), see [sdk/README.md](../sdk/README.md)
- MCP: [@fengce/mcp](https://www.npmjs.com/package/@fengce/mcp), see [mcp/README.md](../mcp/README.md)
- API collection for Postman: [docs/intelligence/fengce_intelligence.postman_collection.json](intelligence/fengce_intelligence.postman_collection.json)
- Decisions, blockers and checks: [docs/intelligence/](intelligence/)
