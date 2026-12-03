# Fengce: blueprint and rundown

**Limits your wallet keeps, even on you.**
Live at [fengce.greyy.cc](https://fengce.greyy.cc) · code at [github.com/pgreyy/fengce](https://github.com/pgreyy/fengce) · built for the OKX X Layer TapeOut hackathon (Dec 2026).

---

## 1. The idea in one paragraph

Crypto wallets will sign anything that carries a valid signature. That is how Binance lost $6.3B in October 2026 (its own signing system was hijacked), how Bybit lost $1.5B (signers approved a hidden upgrade) and how an attacker made the AIXBT agent send away 55.5 ETH. A signature says **who** approved something; it never says **whether it should happen**. Fengce adds that missing "whether": rules that live **inside the wallet itself**, so every app, every AI agent and even the owner get the same answer, and nobody can switch the rules off in a hurry.

## 2. What Fengce is

**For anyone:** you set limits once, such as "never more than 30 USDT0 per buy" or "pause buying after 4 buys in half an hour". Your wallet then refuses anything outside them, whichever app or agent asks. Making limits stricter is instant. Making them looser waits a day, so a thief, a scam or a bad night can't undo them on the spot.

**For developers:** Fengce is a **Safe transaction guard** that enforces **pinned TapeOut circuits** as a wallet's policy.
- Before every Safe transaction (owner, module, agent or batch), the guard asks a TapeOut circuit on X Layer for allow or refuse.
- Refusals carry a reason code (`MAX_PER_BUY`, `TILT_SHIELD`, `AGENT_CAP`…).
- Each circuit is pinned by the code fingerprint of its processor and dependencies, so an upgraded circuit fails closed instead of silently changing the rule.
- Tighten instantly, loosen after 1 day, remove the guard after 2 days.

## 3. How we got here

1. **Studying TapeOut.** TapeOut circuits are small logic blocks stored on X Layer that nobody can edit or own. Their real strength is "a public rule nobody can change", but on their own they enforce nothing: anyone can ignore a circuit's answer.
2. **Spotting the gap.** Most hackathon entries used circuits to *advise* (agent spending checks, pre-flight tools). Nobody made a wallet *obey* a circuit. Even TapeOut's own draft standard for policy circuits (TAP-draft #84) says it is "not a signing guard" and leaves the on-chain gatekeeper open.
3. **Choosing the wallet layer.** Putting the check inside the wallet is what makes a rule hold everywhere. Safe was the natural home: it's the most-used smart wallet, it's live on X Layer, and its guard slot can be locked with timelocks.
4. **Narrowing the scope.** We tried and dropped a prediction market (Verdict) and a separate consumer brand (Okun). One clear product, under one name, beat three half-products.
5. **Opening it up.** Rather than only our own rules, any of the ~12,000 circuits on X Layer can become a wallet limit.

## 4. What's built (all live on X Layer mainnet)

| Piece | What it does |
|---|---|
| **The app** | Create a Safe with limits in one signature, set rules without code, test a trade, see every allowed and refused action |
| **Guard v3** | Max per buy, trades per hour, quiet hours, hold lock, Tilt-shield, per-agent caps, optional partner approval, timelocks |
| **Templates** | Admin key guard (blocks the Bybit-style hidden upgrade) and Vault (small sends now, big ones tomorrow) |
| **Any circuit as a rule** | Search, test, map and pin any TapeOut circuit; unlisted ones carry a clear warning |
| **Catalog + Build your own** | Install reviewed circuits (designers earn 80% of fees) or design a new circuit and tape it out from the app |
| **Inside Safe{Wallet}** | Opens as an app inside app.safe.global; `/install` gives a one-click install file for existing Safes |
| **Agents** | OKX Agentic Wallet acts through the Safe with its own budget; an MCP server lets any AI agent check or pay through Fengce |
| **Developer tools** | `@fengce/sdk` (`check()`), `@fengce/mcp`, an agent skill, API docs |
| **On-chain copy of the site** | The whole site is also stored on X Layer as `6.2.180.tape` |

**Proof:** real mainnet transactions show allowed and refused swaps, a Tilt-shield trip, an agent stopped at its cap and a payment by an AI agent through MCP. The contracts are verified on Sourcify. Everything is listed on the For judges page.

## 5. Who it's for

| Who | What Fengce gives them |
|---|---|
| **Traders** | Guardrails against their worst moments: Tilt-shield, trades per hour, quiet hours, hold lock |
| **AI agent builders** | A budget the agent can't talk its way past, enforced by the chain, not by a prompt |
| **Teams, DAOs, protocols** | Admin keys that can't be quietly upgraded or handed over; slow, visible changes |
| **Savers** | A vault where big withdrawals wait a day |
| **Apps and wallets** | Card-style limits for their users that even the app itself can't bypass |

## 6. Why use Fengce instead of something else

- **It binds the owner too.** Other tools restrict helpers (delegates, session keys, operators) or only warn. Fengce's limits hold against everyone, you included.
- **Loosening is slow and public.** A stolen key or a bad night can't undo your limits on the spot.
- **The rules are public and fixed.** Every rule is a pinned TapeOut circuit anyone can read, not a vendor's private server.
- **It works on the wallet you already use.** No new wallet, no migration: install it on a Safe, or use it inside Safe{Wallet}.
- **Humans and agents, one rule set.** The owner's limits and each agent's budget sit in the same wallet.

Nearest alternatives: Hypernative Guardian (off-chain risk engine), Safe's Policy Engine (a developer framework), Brahma (limits operators, not owners), Zodiac Roles, session-key providers, and Fusebox (a new agent-only wallet with four fixed rules).

## 7. Business model

- **Core limits: free.**
- **Catalog install fees:** circuit designers set a fee; 80% to the designer, 20% to Fengce (free during launch).
- **Per-check fees for apps and agents** (paid per call, x402) once volume exists.
- **Integrations:** wallets and embedded-wallet providers paying to offer Fengce limits to their users.

## 8. Honest limits today

- **Not audited.** Small amounts only until an independent review.
- **Permanent only on Safe.** Other smart wallets (Coinbase Smart Wallet, EIP-7702, ERC-6900) get a removable hook.
- **X Layer only** for now.
- **Guard v3 runs one policy circuit plus one stateful circuit,** so a full treasury setup (daily amount cap + recipient allowlist together) isn't possible yet.
- **Existing Safes on the older guard** need a 2-day recovery to move to v3.

## 9. What's next

| Next | Why it matters |
|---|---|
| **Security audit** | Required before real money and partnerships |
| **Alerts** (Telegram or email when a change is scheduled or something is refused) | The 1-day wait only protects you if you notice |
| **Embedded-wallet partnerships** (Privy, Particle, OKX's wallet SDK) | Limits built into wallets at creation; the biggest distribution channel |
| **Safe App listing** (when Safe reopens submissions) and Safe grants | Discovery inside the wallet people already use |
| **TAP "Wallet Gate" proposal** with the author of TAP-draft #84 | Makes Fengce the standard gatekeeper for TapeOut policy circuits |
| **Treasury template** (amount caps + allowlists together) | Serves DAOs and teams properly |
| **Bound tokens** (parked) | Tokens that only Fengce-protected wallets can receive; a launchpad angle |
| **ElizaOS and other agent-framework plugins** | More agent builders, beyond MCP |
| **More chains** (e.g. BNB, the busiest agent chain) | More users, once X Layer is solid |

## 10. Links

- App: [fengce.greyy.cc](https://fengce.greyy.cc) · on-chain copy: [6.2.180.tape](https://6-2-180.tapekit.org/)
- Code: [github.com/pgreyy/fengce](https://github.com/pgreyy/fengce) · For judges: [docs/judges.md](https://github.com/pgreyy/fengce/blob/main/docs/judges.md)
- SDK: [@fengce/sdk](https://www.npmjs.com/package/@fengce/sdk) · MCP: [@fengce/mcp](https://www.npmjs.com/package/@fengce/mcp)
