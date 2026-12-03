# Fengce: AI Wallet Intelligence & Adaptive Protection

## Product, Quantitative Research, Technical Architecture, and Implementation Specification

**Document status:** Product and engineering blueprint\
**Product name:** Fengce\
**Primary product category:** AI-powered Wallet Intelligence and
Adaptive Protection\
**Enforcement infrastructure:** Fengce policy engine, circuits, and
supported smart-wallet adapters\
**Initial analysis networks:** X Layer, Ethereum, and optionally Solana\
**Initial enforcement network:** X Layer only\
**Intended audience:** Claude Code, product/engineering collaborators,
technical reviewers\
**Implementation posture:** Build a narrow, end-to-end vertical slice
first; expand only after the accounting and enforcement foundations are
reliable.

------------------------------------------------------------------------

# 1. Executive Summary

Fengce is evolving from a programmable wallet-policy enforcement
framework into an AI-powered wallet intelligence and adaptive protection
product.

The product analyses how a wallet is used, reconstructs its financial
and operational activity, identifies recurring patterns and risks, tests
possible protections against historical activity, and converts approved
recommendations into deterministic policies that can be enforced by
supported smart wallets.

The central product loop is:

1.  **Connect:** A user connects their EVM wallet on X Layer. Fengce
    analyses that address on X Layer and Ethereum. The user may
    optionally connect a separate Solana wallet.
2.  **Reconstruct:** Fengce indexes and normalizes relevant onchain
    activity, reconstructs trades, positions, transfers, balances, and
    wallet operations, and calculates financial metrics where the
    available data supports them.
3.  **Understand:** Quantitative and behavioural models identify
    performance drivers, risk patterns, anomalies, and operational
    vulnerabilities.
4.  **Recommend:** Fengce proposes personalized protection policies and
    explains the evidence behind each recommendation.
5.  **Simulate:** The proposed policy is replayed against historical
    wallet activity. The user sees which historical actions would have
    passed, been restricted, or been blocked, alongside limitations and
    uncertainty.
6.  **Approve:** The user reviews and explicitly approves a policy. AI
    does not receive authority to independently install, weaken, or
    remove wallet protections.
7.  **Compile and enforce:** Fengce converts the approved policy into a
    validated, supported policy configuration and installs/enforces it
    on the user's supported X Layer smart wallet.
8.  **Monitor and learn:** Fengce measures subsequent activity and
    policy outcomes, detects changes in behaviour, and recommends policy
    adjustments. Changes to enforcement remain subject to explicit
    authorization and the wallet's security controls.

**Core differentiation:** Fengce connects wallet intelligence to
deterministic enforcement. It does not stop at analytics, dashboards, or
AI-generated advice.

## 1.1 Product positioning

**Recommended category:** AI-powered Wallet Intelligence and Adaptive
Protection.

**One-line description:**

> Fengce understands how your wallet behaves, identifies financial and
> operational risks, and turns approved recommendations into protection
> rules your wallet can enforce.

**Short product proposition:**

> Understand your wallet. Discover your risks. Simulate protection.
> Enforce the rules.

Fengce is not primarily a trading bot, investment adviser, portfolio
manager, or autonomous wallet operator. It is an intelligence and
protection system. It should help users understand activity and control
how their wallets and agents are allowed to operate.

## 1.2 Three wallet intelligence profiles

Fengce should not be built only for traders. It should support three
distinct profiles on shared infrastructure:

1.  **Trader Intelligence:** trading performance, position
    reconstruction, PnL, drawdown, trading behaviour, tilt indicators,
    exposure, and trading-specific protection.
2.  **Agent Intelligence:** agent spending, permissions, transaction
    patterns, contract interactions, session-key scope, abnormal
    activity, and agent-specific restrictions.
3.  **Personal, Business, and Treasury Wallet Intelligence:** spending
    patterns, recipient and contract risk, approvals, treasury exposure,
    unusual transfers, operational controls, and configuration
    monitoring.

The profiles share the ingestion, normalization, identity, policy, and
enforcement foundations. They must not be forced into one generic
scoring model. Each profile needs its own features, risk models,
recommendations, and policy templates.

------------------------------------------------------------------------

# 2. Scope, Networks, and Explicit Boundaries

## 2.1 Initial network scope

The initial product supports analysis across three networks:

  -----------------------------------------------------------------------
  Network           Wallet input      Analysis          Initial
                                                        enforcement
  ----------------- ----------------- ----------------- -----------------
  X Layer           Primary connected Yes               **Yes, for
                    EVM wallet                          supported smart
                                                        wallets and
                                                        policies**

  Ethereum          Same EVM address  Yes               No
                    as the connected                    
                    X Layer wallet                      

  Solana            Optional,         Yes               No
                    separately                          
                    connected Solana                    
                    wallet                              
  -----------------------------------------------------------------------

### EVM wallet behaviour

The user connects an EVM wallet in the X Layer experience. Fengce uses
the connected address to inspect activity on:

-   X Layer
-   Ethereum

The address is the same EVM address on both networks, but the chain
histories, balances, contracts, assets, and transaction state are
independent.

Do not assume that a wallet's X Layer history is its complete Ethereum
history, or vice versa. Query and display chain-specific coverage.

### Optional Solana wallet

The user may optionally add a Solana wallet address and prove control of
it using an appropriate wallet signature challenge.

Do not infer that a Solana address belongs to the EVM wallet owner. Do
not silently cluster wallets based on transfer relationships. The user
explicitly links the Solana address to their Fengce account.

Solana support should be modular. If the chosen indexing provider cannot
supply reliable historical transaction, token, swap, and account data,
show coverage limitations instead of pretending that the data is
complete.

## 2.2 Enforcement boundary: X Layer only

The first enforcement implementation is X Layer only.

Fengce can use Ethereum and Solana observations to inform the user's
overall risk profile and recommend a more suitable X Layer policy.
However:

**An X Layer circuit cannot automatically observe current Ethereum or
Solana activity merely because Fengce's offchain analytics system can
query those chains.**

For example:

-   Fengce may discover that a trader increased position size after
    losses on Ethereum and Solana.
-   It may use that evidence to recommend a conservative X Layer
    transaction cap.
-   An X Layer circuit cannot know that a new loss occurred on Ethereum
    or Solana in real time unless a separate cross-chain
    data/attestation mechanism is designed and trusted.
-   Therefore, a policy such as "block the next X Layer trade whenever
    the user has just lost twice on any supported chain" is not
    enforceable in v1 without a reliable cross-chain state mechanism.

### V1 policy distinction

Every policy must declare its data and enforcement scope:

-   `analysis_scope`: which chains and wallet addresses informed the
    recommendation.
-   `enforcement_scope`: which chain, wallet, and transaction paths the
    installed policy actually controls.
-   `runtime_inputs`: which values are available to the enforcement
    circuit at execution time.
-   `external_dependencies`: any oracle, relayer, indexer, attestation,
    or offchain service required.
-   `limitations`: what the policy cannot observe or restrict.

For v1, use cross-chain data for analysis and static policy calibration,
but only enforce rules that can be correctly evaluated using X Layer
wallet state and supported transaction context.

## 2.3 What v1 does not claim

Do not claim:

-   Universal protection across all chains.
-   Protection of a normal EOA's owner key against the owner.
-   Complete reconstruction of every financial position on every
    protocol.
-   Complete account-level profitability when some wallets, exchanges,
    bridges, or custodians are not connected.
-   Real-time cross-chain enforcement.
-   That an AI can reliably infer emotions or intent.
-   That a historical replay proves what would have happened in an
    alternate trading history.
-   That an AI-generated policy is guaranteed to improve profitability.
-   That every policy can be represented by an existing Fengce circuit
    primitive.
-   That the system is audited unless a genuine independent audit has
    occurred.

The UI must distinguish **observed**, **estimated**, **inferred**,
**unsupported**, and **unknown** information.

------------------------------------------------------------------------

# 3. Product Principles

These principles should guide every product and engineering decision.

## 3.1 Intelligence recommends; deterministic rules enforce

AI can: - Interpret normalized data. - Identify patterns. - Explain
findings. - Propose policy parameters. - Compare candidate policies. -
Recommend changes.

AI must not: - Generate arbitrary executable Solidity and deploy it
without validation. - Hold or request seed phrases or private keys. -
Sign wallet transactions on behalf of the user. - Silently change
installed protection. - Silently weaken, disable, or remove
protection. - Present speculative financial outcomes as facts.

The enforcement path must be deterministic, inspectable, versioned, and
constrained to supported policy primitives.

## 3.2 Evidence before conclusions

Every important finding must have: - A clear definition. - Supporting
observations. - A time window. - A sample size. - A data coverage
statement. - A confidence or evidence-strength indicator. - Known
caveats. - A reproducible calculation or query where practical.

Avoid unsupported claims such as "you are a revenge trader." Prefer:

> "In 8 of 13 observed losing sequences, your next position was larger
> than your preceding position. The median increase was 1.7x."

The latter is testable and does not claim to know the user's mental
state.

## 3.3 Separate accounting from AI

Financial reconstruction and core risk calculations must be
deterministic and testable. AI should explain and synthesize outputs,
not invent accounting figures.

A language model must never be the source of truth for: - Transaction
amounts. - Token decimals. - Entry or exit prices. - Fees. - PnL. -
Drawdown. - Position size. - Policy trigger counts. - Backtest results.

## 3.4 Preserve user control

The user: - Chooses which wallets to connect. - Can remove an optional
linked wallet. - Reviews findings. - Chooses which policy to test. -
Reviews the policy configuration and simulation. - Approves
installation. - Controls authorized changes and recovery procedures.

The system may recommend a tighter policy. It must not silently loosen
an existing policy.

## 3.5 Be explicit about uncertainty

An analysis with incomplete data must not be displayed with false
precision.

Show: - Chains covered. - Wallet addresses covered. - Historical period
covered. - Protocols supported. - Missing transaction ranges. -
Unsupported activity categories. - Pricing coverage. - Accounting
method. - Whether PnL is realized, unrealized, or estimated. - Whether
external exchange accounts are excluded.

------------------------------------------------------------------------

# 4. User Experience and Main Product Journey

## 4.1 Initial onboarding

1.  User opens Fengce.
2.  User connects an EVM wallet on X Layer.
3.  Fengce obtains the connected address and chain context.
4.  User signs a non-transactional message to prove wallet control if
    required by the account-linking design.
5.  Fengce starts analysis of that EVM address on X Layer and Ethereum.
6.  Fengce offers an optional "Add Solana wallet" action.
7.  User connects a Solana wallet and signs a separate ownership
    challenge.
8.  User selects or confirms a primary intelligence profile:
    -   Trader
    -   Agent
    -   Personal / Business / Treasury
    -   More than one profile, if the product supports it
9.  Fengce displays analysis coverage and begins
    indexing/reconstruction.
10. User sees an analysis status with transparent progress and data
    limitations.

Do not make the optional Solana wallet a blocking onboarding step.

## 4.2 Analysis dashboard

The dashboard should answer five questions quickly:

1.  What did Fengce analyse?
2.  What does the wallet's activity look like?
3.  What are the most important risks or behavioural patterns?
4.  What does Fengce recommend?
5.  What can Fengce actually enforce on X Layer?

Suggested dashboard sections:

-   Wallet and chain coverage.
-   Portfolio overview.
-   Performance summary (Trader profile).
-   Wallet activity summary.
-   Behavioural findings.
-   Risk findings.
-   Policy recommendations.
-   Historical policy simulation.
-   Installed protection status.
-   Recent policy triggers and outcomes.
-   Learning and change recommendations.

## 4.3 Findings detail

Each finding should open into a detail view containing:

-   Finding title.
-   Plain-language explanation.
-   Technical definition.
-   Evidence window.
-   Relevant transactions or event references.
-   Metric values.
-   Sample size.
-   Confidence/evidence strength.
-   Data coverage and exclusions.
-   Why the pattern matters.
-   Recommended response.
-   Whether the response can be enforced on X Layer.
-   Whether the response depends on external data.

## 4.4 Policy journey

1.  User selects a recommendation.
2.  Fengce shows the exact proposed policy parameters.
3.  User can adjust parameters within allowed ranges.
4.  Fengce validates the policy against supported primitives.
5.  Fengce replays the policy against historical activity.
6.  Fengce displays policy effectiveness and trade-offs.
7.  User reviews enforcement scope and limitations.
8.  User approves installation.
9.  Fengce prepares the supported wallet installation transaction.
10. The user signs through their wallet's normal authorization flow.
11. Fengce reads back the installed configuration and verifies it.
12. The dashboard shows the installed policy version and status.

A generated recommendation is not an installed policy. Keep these states
distinct.

------------------------------------------------------------------------

# 5. System Architecture

## 5.1 Logical architecture

The system should be divided into the following logical components. For
an initial spike, these may live in a modular monolith rather than
separate microservices.

1.  **Wallet Identity and Connection Layer**
2.  **Chain Data Ingestion Layer**
3.  **Transaction Normalization Layer**
4.  **Financial Reconstruction and Accounting Engine**
5.  **Portfolio and Risk Metrics Engine**
6.  **Behavioural Intelligence Engine**
7.  **Policy Research and Backtesting Engine**
8.  **Recommendation and Explanation Layer**
9.  **Policy Schema and Compiler**
10. **Fengce Enforcement Integration**
11. **Monitoring and Adaptive Learning Layer**
12. **User Interface and API Layer**

## 5.2 Data flow

``` text
X Layer EVM wallet
       |
       +---- same EVM address on Ethereum
       |
Optional Solana wallet
       |
       v
Wallet identity and ownership verification
       |
       v
Chain-specific data ingestion and indexing
       |
       v
Normalized transaction/event model
       |
       +------------------------------+
       |                              |
       v                              v
Financial reconstruction        Wallet operations model
       |                              |
       v                              v
Portfolio and trading metrics   Agent / treasury / wallet metrics
       |                              |
       +---------------+--------------+
                       |
                       v
             Behavioural intelligence
                       |
                       v
           Findings, risk factors, evidence
                       |
                       v
           Policy recommendation engine
                       |
                       v
              Historical policy replay
                       |
                       v
            Effectiveness and trade-offs
                       |
                       v
             User review and approval
                       |
                       v
             Policy schema validation
                       |
                       v
                 Policy compiler
                       |
                       v
          Fengce circuit / wallet adapter
                       |
                       v
              X Layer installation
                       |
                       v
             Onchain monitoring
                       |
                       v
        Outcome measurement and learning
```

## 5.3 Suggested engineering boundaries

### Chain adapters

One adapter per chain: - X Layer EVM adapter. - Ethereum EVM adapter. -
Solana adapter.

Each adapter should expose a common interface for: - Address
validation. - Ownership verification support. - Historical activity
retrieval. - Transaction detail retrieval. - Token metadata. - Balance
snapshots. - Event/log retrieval where relevant. - Pagination and cursor
management. - Coverage and provider health.

Do not leak chain-specific RPC or provider formats into the accounting
engine.

### Normalization

Convert chain-specific data into a canonical event schema. Preserve raw
source references and original payload identifiers so calculations can
be audited and replayed.

### Accounting

Build a deterministic accounting engine over normalized events. It must
not depend on an LLM.

### Intelligence

Use deterministic features, statistical models, and optional
machine-learning models. The AI explanation layer consumes structured
findings.

### Policy compiler

Translate only supported, validated policy schemas into existing Fengce
policy/circuit structures. The compiler must know what the deployed X
Layer contracts and wallet adapters actually support.

------------------------------------------------------------------------

# 6. Wallet Identity, Linking, and Data Coverage

## 6.1 Wallet identity model

A Fengce user may have: - One EVM address analysed on X Layer. - The
same EVM address analysed on Ethereum. - Zero or one optional Solana
address initially. - More addresses in future versions.

Do not assume one address equals one person, or that every address
connected by transfers is owned by the same person.

Use explicit wallet linking.

## 6.2 Ownership verification

For EVM: - Use a standard signed message challenge or the existing
authenticated wallet connection. - Bind the challenge to the Fengce
domain, nonce, expiry, and intended action. - Prevent replay. - Never
request a private key or seed phrase.

For Solana: - Use a chain-appropriate signed message challenge. - Verify
the signature and bind it to the Fengce account and nonce. - Do not
accept a pasted address as proof of ownership.

Ownership proof for analytics does not automatically grant authority to
install a policy. Installation requires the wallet's normal transaction
authorization.

## 6.3 Coverage record

Every analysis job should produce a coverage object similar to:

``` json
{
  "wallet_id": "wallet_123",
  "chains": [
    {
      "chain": "xlayer",
      "address": "0x...",
      "status": "complete",
      "from_timestamp": 0,
      "to_timestamp": 0,
      "last_indexed_block": 0,
      "provider": "provider_identifier",
      "missing_ranges": []
    },
    {
      "chain": "ethereum",
      "address": "0x...",
      "status": "partial",
      "from_timestamp": 0,
      "to_timestamp": 0,
      "missing_ranges": [],
      "limitations": ["Some historical protocol position data unavailable"]
    },
    {
      "chain": "solana",
      "address": "...",
      "status": "not_connected",
      "limitations": []
    }
  ]
}
```

The values above are schema examples, not real data.

Coverage statuses should include: - `pending` - `indexing` -
`complete` - `partial` - `failed` - `not_connected` - `unsupported`

Never display a global "complete analysis" label if one of the connected
chains has material missing data.

------------------------------------------------------------------------

# 7. Chain Data Ingestion and Transaction Normalization

## 7.1 Data ingestion requirements

For each connected address, collect as much of the following as the
provider and chain support:

-   Transaction hash/signature.
-   Block/slot number.
-   Timestamp.
-   Sender and recipient.
-   Native asset value.
-   Token transfers.
-   Token contract/mint address.
-   Token decimals.
-   Logs and program instructions.
-   Swap details.
-   Protocol and contract identifiers.
-   Gas/transaction fee.
-   Execution status.
-   Internal calls or traces where available.
-   NFT transfers where relevant.
-   Approval changes.
-   Smart-account execution details.
-   Bridge deposits and withdrawals.
-   Lending, staking, liquidity, and derivatives events where supported.

Use provider APIs/indexers where appropriate, but retain a
provider-independent internal model.

## 7.2 Canonical event categories

At minimum, normalize events into:

-   `NATIVE_TRANSFER`
-   `TOKEN_TRANSFER`
-   `SWAP`
-   `BRIDGE_DEPOSIT`
-   `BRIDGE_WITHDRAWAL`
-   `APPROVAL_GRANTED`
-   `APPROVAL_REVOKED`
-   `CONTRACT_INTERACTION`
-   `NFT_TRANSFER`
-   `LENDING_DEPOSIT`
-   `LENDING_WITHDRAWAL`
-   `BORROW`
-   `REPAY`
-   `LIQUIDITY_ADD`
-   `LIQUIDITY_REMOVE`
-   `STAKE`
-   `UNSTAKE`
-   `PERP_OPEN`
-   `PERP_INCREASE`
-   `PERP_REDUCE`
-   `PERP_CLOSE`
-   `FUNDING_PAYMENT`
-   `LIQUIDATION`
-   `SMART_ACCOUNT_CONFIG_CHANGE`
-   `OWNER_CHANGE`
-   `MODULE_INSTALL`
-   `MODULE_UNINSTALL`
-   `SESSION_KEY_CHANGE`
-   `UNKNOWN`

These categories are not a claim that every provider or chain exposes
all event types. Unsupported events must remain explicitly unknown
rather than being guessed.

## 7.3 Canonical normalized event

Suggested schema:

``` typescript
type NormalizedEvent = {
  id: string;
  userId: string;
  walletId: string;

  chain: "xlayer" | "ethereum" | "solana";
  chainId?: number;

  txHash: string;
  blockNumber?: number;
  slot?: number;
  blockTimestamp: string;

  eventIndex?: number;
  instructionIndex?: number;
  logIndex?: number;

  eventType: string;
  status: "success" | "failed" | "unknown";

  fromAddress?: string;
  toAddress?: string;
  counterparty?: string;

  assetIn?: AssetAmount;
  assetOut?: AssetAmount;
  fee?: AssetAmount;

  protocolId?: string;
  protocolName?: string;
  contractOrProgram?: string;

  rawReference: string;
  decoderName?: string;
  decoderVersion?: string;

  confidence: "high" | "medium" | "low";
  classificationStatus: "classified" | "partially_classified" | "unknown";

  metadata: Record<string, unknown>;
};

type AssetAmount = {
  assetId: string;
  symbol?: string;
  decimals: number;
  rawAmount: string;
  normalizedAmount: string;
  usdValue?: string;
  priceTimestamp?: string;
  priceSource?: string;
  valuationStatus: "priced" | "unpriced" | "estimated";
};
```

Use decimal-safe arithmetic. Do not use JavaScript floating-point
numbers for token amounts, balances, or accounting calculations. Store
raw integer units and use a decimal/big-number library for normalized
calculations.

## 7.4 Event classification and decoding

Transaction classification should use: 1. Known protocol/program
decoders. 2. Contract ABI or program instruction data. 3. Transfer/event
patterns. 4. Known router and aggregator metadata. 5. Heuristic
classification only as a lower-confidence fallback.

Every decoder must be versioned. A decoder update should not silently
rewrite old results without recording which decoder version produced the
result.

## 7.5 Deduplication and reorganization handling

-   Use chain + transaction hash/signature + event index/instruction
    index as an idempotency key.
-   Handle pagination and provider retries.
-   Detect and reconcile EVM reorganizations where applicable.
-   Confirm finality according to the chain's conventions.
-   Do not double count an event retrieved from multiple data sources.
-   Retain source provenance and indexing timestamps.

------------------------------------------------------------------------

# 8. Financial Reconstruction and Accounting Engine

This is one of the most important components. Incorrect accounting
destroys the credibility of every downstream insight.

The engine must reconstruct what happened financially before trying to
explain why it happened.

## 8.1 Separate the accounting concepts

The system must distinguish:

-   Wallet balance.
-   Portfolio value.
-   Asset transfer.
-   Deposit.
-   Withdrawal.
-   Trade execution.
-   Position.
-   Realized PnL.
-   Unrealized PnL.
-   Trading fee.
-   Network fee.
-   Funding payment.
-   Lending yield.
-   Staking reward.
-   Liquidation loss.
-   Bridge movement.
-   Internal movement between linked wallets.

A transfer is not automatically income, profit, or a trade.

## 8.2 Asset identity

An asset must be identified by chain and canonical token identifier, not
symbol alone.

Suggested key:

`chain + token_contract_or_mint`

Do not treat two tokens with the same ticker as identical. Wrapped
assets, bridged assets, and native assets may have different risk and
redemption properties.

Asset metadata should include: - Chain. - Contract or mint address. -
Symbol. - Name. - Decimals. - Native/wrapped/bridged status where
known. - Price source. - Price confidence. - Metadata source and update
time.

## 8.3 Price and valuation engine

For each asset event: - Use a price at or as close as possible to the
event timestamp. - Record the source and timestamp of the price. -
Record whether the price is observed, interpolated, or estimated. -
Handle missing prices explicitly. - Detect stale prices. - Avoid using
today's price to value historical activity. - Handle stablecoin depegs
rather than assuming every stablecoin is always \$1. - Use consistent
valuation rules across all metrics.

When exact historical pricing is unavailable, the event may still be
shown in token units, but USD PnL must be marked incomplete or
estimated.

## 8.4 Spot trade reconstruction

A swap normally has: - Input asset. - Output asset. - Input quantity. -
Output quantity. - Execution timestamp. - Fee. - Transaction cost. -
Execution price. - USD value where supported.

One transaction may contain several internal swaps or routing legs.
Avoid treating each routing leg as a separate user trade if it is one
logical execution.

For v1, define a clear grouping rule: - Group related swap legs within
one transaction into one logical trade where the route can be decoded
reliably. - Retain underlying legs for audit. - If grouping is
ambiguous, label the transaction as partially classified.

## 8.5 Position and lot accounting

For spot assets, implement a clearly documented cost-basis method.

Recommended initial method: - FIFO lot accounting for realized PnL. -
Track acquisition lots and disposal lots. - Keep a stable internal lot
ledger. - Make the method explicit in the UI and exported report.

Do not silently switch accounting methods between reports.

For each lot, store: - Asset. - Acquired quantity. - Remaining
quantity. - Acquisition timestamp. - Acquisition value. - Acquisition
fees. - Source event. - Cost basis per unit.

For each disposal: - Quantity disposed. - Matched lots. - Proceeds. -
Disposal fees. - Realized PnL. - Source event.

A transfer between wallets explicitly linked by the user should
generally preserve cost basis rather than create a sale. However, a
transfer's ownership and intent may not be provable. Unmatched transfers
must be classified as unknown/inbound/outbound movements and excluded
from realized trading PnL until resolved.

## 8.6 Deposits and withdrawals

Deposits and withdrawals must not be counted as trading performance.

Rules: - External inbound transfer: classify as deposit or unknown
inflow, not profit. - External outbound transfer: classify as withdrawal
or unknown outflow, not trading loss. - Transfer between linked wallets:
attempt to match and treat as internal movement. - Bridge transfer:
attempt to match source and destination legs using bridge identifiers,
amount, asset mapping, and time window. - Unmatched bridge leg: retain
as pending/unmatched, not a realized loss or gain.

The user must be able to correct or label ambiguous transfers where that
materially affects accounting.

## 8.7 Fees and transaction costs

Separate: - Network gas/transaction fees. - Swap fees. - Protocol
fees. - Aggregator fees. - Funding payments. - Borrow interest. -
Liquidation penalties.

For trader performance, show gross and net results where possible.
Document exactly which fees are included in each metric.

Do not subtract the same fee twice if the provider already includes it
in execution amounts.

## 8.8 Perpetuals and derivatives

Perpetuals require a separate position accounting model.

Where reliable data exists, reconstruct: - Market/instrument. -
Direction. - Entry price. - Average entry price. - Size. - Leverage. -
Margin/collateral. - Realized PnL. - Unrealized PnL. - Funding
payments. - Trading fees. - Liquidation events. - Partial closes and
position increases. - Remaining position.

Do not infer leverage or liquidation price from incomplete data. If the
provider does not expose reliable position state or fills, show the
available observations and mark the position reconstruction incomplete.

## 8.9 Lending, staking, and liquidity positions

These are not ordinary spot trades.

For supported protocols, model: - Deposit. - Withdrawal. - Borrow. -
Repay. - Interest/accrual. - Reward. - Collateral ratio. -
Liquidation. - LP token or position ownership. - Fees. - Impermanent
loss where the required data exists.

For v1, it is acceptable to classify unsupported DeFi positions as
"unreconstructed activity" and exclude them from trading PnL. It is not
acceptable to silently treat deposits or LP movements as profitable
trades.

## 8.10 Portfolio snapshots

Create periodic portfolio snapshots for: - Total valued assets. - Asset
allocation. - Chain allocation. - Stablecoin allocation. - Known
liabilities. - Net portfolio value where liabilities are known. -
Valuation coverage.

Use snapshots to calculate portfolio returns and drawdown only when
deposits and withdrawals can be accounted for consistently.

## 8.11 Core trader metrics

Calculate at minimum:

### Trade-level metrics

-   Total closed trades.
-   Winning trades.
-   Losing trades.
-   Win rate.
-   Gross profit.
-   Gross loss.
-   Net realized PnL.
-   Average win.
-   Average loss.
-   Median win.
-   Median loss.
-   Largest win.
-   Largest loss.
-   Average holding duration.
-   Median holding duration.
-   Profit factor.
-   Expectancy per trade.
-   Fee total.
-   Average fee per trade.

Definitions:

-   `win_rate = winning_closed_trades / total_closed_trades`
-   `profit_factor = gross_profit / abs(gross_loss)` when gross loss is
    non-zero
-   `expectancy = (win_rate * average_win) - (loss_rate * abs(average_loss))`

State how break-even trades are handled. Do not divide by zero. Do not
present a metric when the sample is insufficient.

### Portfolio-level metrics

-   Current portfolio value.
-   Realized PnL.
-   Unrealized PnL.
-   Total return where flows are properly handled.
-   Maximum drawdown.
-   Current drawdown.
-   Volatility where the time series is sufficiently complete.
-   Downside volatility where meaningful.
-   Concentration by asset.
-   Concentration by protocol.
-   Stablecoin exposure.
-   Chain exposure.
-   Largest asset allocation.
-   Known liabilities.
-   Valuation coverage.

### Risk metrics

-   Maximum observed position size.
-   Median position size.
-   Position-size dispersion.
-   Exposure concentration.
-   Correlation/concentration proxy where price data supports it.
-   Leverage distribution where available.
-   Liquidation frequency where applicable.
-   Loss streak distribution.
-   Drawdown duration.
-   Time to recovery.
-   Fee drag.
-   Slippage estimates where reliable.

### Time-window views

Provide: - 7 days. - 30 days. - 90 days. - 180 days. - 1 year, where
data exists. - Full available history.

Always show the actual data start and end dates. Do not imply that a
30-day view has 30 days of complete data if indexing started later.

## 8.12 Accounting quality and confidence

Each metric should carry: - `value` - `unit` - `period` - `method` -
`coverage` - `sample_size` - `confidence` - `limitations`

Example:

``` json
{
  "metric": "net_realized_pnl",
  "value": "125.40",
  "currency": "USD",
  "period": "2026-01-01/2026-06-30",
  "method": "FIFO",
  "coverage": "partial",
  "sample_size": 42,
  "confidence": "medium",
  "limitations": [
    "Some inbound transfers could not be matched to linked wallets",
    "Two assets had incomplete historical price coverage"
  ]
}
```

This is an example schema only.

------------------------------------------------------------------------

# 9. Behavioural and Risk Intelligence Engine

The engine should detect observable patterns, not assign psychological
diagnoses.

It should have separate models for: - Trader behaviour. - Agent
behaviour. - Personal/business/treasury wallet behaviour.

## 9.1 Feature engineering

Build deterministic features from reconstructed events and positions.

### Trader features

-   Position size relative to recent median.
-   Position size relative to portfolio value.
-   Position size after winning trades.
-   Position size after losing trades.
-   Number of consecutive losses.
-   Time between close and next entry.
-   Trading frequency per hour/day.
-   Trade count after a loss.
-   Leverage change after losses.
-   Average holding time for winners vs losers.
-   Percentage of profitable positions closed early.
-   Percentage of losing positions held longer.
-   Asset concentration.
-   Protocol concentration.
-   Drawdown state at trade entry.
-   Volatility regime at trade entry.
-   Fee-to-gross-profit ratio.
-   Slippage relative to expected or historical execution.
-   Repeated entry into the same asset after losses.
-   Exposure changes during drawdowns.

### Agent features

-   Transactions per time window.
-   Total spend per time window.
-   Average and maximum transaction value.
-   Contract interaction distribution.
-   New/unrecognized contract count.
-   Recipient novelty.
-   Approval scope and duration.
-   Session-key permissions.
-   Permission changes.
-   Failed transaction rate.
-   Repeated retries.
-   Deviation from historical activity.
-   Spending velocity.
-   Asset and protocol concentration.
-   Unusual transaction sequences.
-   Attempts to change or bypass configured controls.

### Personal/business/treasury features

-   Typical outgoing value.
-   Spending velocity.
-   Recurring recipients.
-   New recipient frequency.
-   Large transfer frequency.
-   Contract interaction changes.
-   Token approval changes.
-   Asset concentration.
-   Treasury allocation drift.
-   Unusual bridge activity.
-   Owner changes.
-   Module installation/removal.
-   Guard or validator changes.
-   Spending outside configured operating periods.
-   Unexpected transaction batching.
-   Repeated failed operations.

## 9.2 Behavioural patterns to detect for traders

### A. Loss chasing / post-loss escalation

Potential indicators: - Next position size rises after a losing trade. -
Position size rises after consecutive losses. - Leverage rises after
losses. - Time to next entry decreases after losses. - The same asset or
correlated exposure is re-entered quickly.

Example calculation:

`post_loss_size_ratio = median(position_size_after_loss) / median(position_size_after_non_loss)`

Only calculate if both groups have sufficient observations and
comparable market/strategy contexts.

### B. Overtrading

Potential indicators: - Trade frequency increases after losses. - Trade
frequency rises during drawdown. - Many trades have very short holding
periods. - Fee drag increases with trading frequency. - Increased
activity does not correspond to improved performance.

Use a rolling baseline and compare current frequency with the user's own
historical distribution. Do not label high-frequency trading as
inherently bad.

### C. Winner/loser asymmetry

Potential indicators: - Winners are closed significantly faster than
losers. - Average loss magnitude is much larger than average win. -
Losing positions are repeatedly increased. - Winning positions are
reduced quickly while losing exposure remains.

Calculate holding duration distributions and realized outcomes. Do not
infer intent.

### D. Leverage escalation

Potential indicators: - Leverage increases after a loss. - Leverage
increases during drawdown. - Margin buffer declines. - Liquidation
proximity increases. - Position size increases faster than account
equity.

Only use leverage data when the underlying protocol data is reliable.

### E. Concentration and correlated exposure

Potential indicators: - Excessive allocation to one token. - Several
assets with highly correlated price movements. - Exposure concentrated
in one protocol or chain. - Repeatedly using the same underlying risk
factor through different tokens.

Do not claim a precise correlation if there is insufficient aligned
price history.

### F. Timing and regime sensitivity

Potential indicators: - Performance varies across time windows. -
Trading behaviour changes during high-volatility periods. - Performance
degrades in particular market regimes. - User's strategy appears
sensitive to liquidity or volatility conditions.

These findings require adequate historical data and should be treated as
descriptive, not causal.

### G. Strategy instability

Potential indicators: - Large changes in position sizing. - Inconsistent
holding periods. - Frequent asset rotation. - Rapid changes in leverage
or trading frequency. - Performance dispersion increases over time.

## 9.3 Patterns for agent wallets

Detect: - Spending above baseline. - Spending velocity increases. - New
contract interactions. - Unexpected recipients. - Permission
escalation. - Session-key scope expansion. - Repeated failed
execution. - Repeated transaction retries. - Unusual batching. - Large
transfers outside normal activity. - Attempted module or guard
removal. - Behaviour outside configured task scope.

Agent risk should be based on the agent's authorized job and permission
envelope, not merely on whether its activity is unusual.

## 9.4 Patterns for personal, business, and treasury wallets

Detect: - Unusual outgoing transfer. - New high-value recipient. -
Sudden increase in spending. - Unexpected asset conversion. - Unusual
contract interaction. - Large token approval. - Approval to an
unrecognized spender. - Treasury concentration drift. - Unexpected
bridge activity. - Smart-account configuration changes. - Owner,
validator, module, guard, or recovery changes. - Repeated transactions
that bypass normal operating patterns.

## 9.5 Detection methods

Start with explainable, deterministic methods: - Rolling mean and
median. - Median absolute deviation (MAD). - Quantiles and percentile
baselines. - Exponentially weighted moving averages. - Z-scores only
when distribution assumptions are reasonable. - Change-point
detection. - Rule-based sequence detection. - Robust outlier
detection. - Simple clustering only where it adds measurable value.

Do not begin with a black-box deep-learning model. The system first
needs correct data and reliable baselines.

## 9.6 Sample-size safeguards

Every behavioural finding must have minimum sample requirements.

Illustrative starting rules, to be calibrated with actual data: - Fewer
than 5 comparable observations: do not make a strong behavioural
claim. - 5--9 observations: preliminary finding with low evidence
strength. - 10--29 observations: moderate evidence may be possible,
depending on variance. - 30+ observations: stronger descriptive analysis
may be possible, but not proof of causation.

These are product defaults to validate, not universal statistical laws.

Do not compare unlike observations. For example, comparing leveraged
perpetual positions with small spot swaps may produce misleading
position-size conclusions.

## 9.7 Evidence and explanation object

Each finding should be represented as structured data before an LLM
explains it.

``` typescript
type BehaviourFinding = {
  id: string;
  walletId: string;
  profile: "trader" | "agent" | "treasury";

  category: string;
  title: string;
  descriptionKey: string;

  severity: "info" | "low" | "medium" | "high";
  evidenceStrength: "insufficient" | "low" | "medium" | "high";

  periodStart: string;
  periodEnd: string;
  sampleSize: number;

  observedMetrics: Record<string, string | number | boolean>;
  baselineMetrics: Record<string, string | number | boolean>;

  supportingEventIds: string[];
  methodologyVersion: string;
  modelVersion?: string;

  limitations: string[];
  recommendedPolicyTypes: string[];

  createdAt: string;
};
```

The language model may turn this object into a readable explanation. It
must not add facts absent from the object.

------------------------------------------------------------------------

# 10. Risk Scoring

Do not compress every type of wallet risk into one opaque AI score.

Use a risk profile with separate dimensions.

## 10.1 Trader risk dimensions

Potential dimensions: - Position sizing risk. - Drawdown risk. -
Leverage risk. - Concentration risk. - Loss-chasing indicators. -
Overtrading indicators. - Fee drag. - Liquidation exposure. - Data
quality and evidence strength.

## 10.2 Agent risk dimensions

Potential dimensions: - Spending limit exposure. - Permission scope. -
Contract interaction novelty. - Recipient novelty. - Transaction
velocity. - Approval risk. - Configuration-change risk. - Session-key
risk. - Policy coverage.

## 10.3 Treasury/personal wallet dimensions

Potential dimensions: - Outgoing transfer risk. - Recipient risk. -
Contract/approval risk. - Concentration risk. - Spending velocity. -
Configuration risk. - Operational policy coverage. - Data coverage.

## 10.4 Score design

Each dimension should expose: - Raw measurements. - Normalized score. -
Severity band. - Evidence strength. - Calculation version. - Missing
data. - Explanation.

A high score must have an unambiguous meaning. For example, decide
whether higher means greater risk or greater safety and use that
convention everywhere.

Prefer separate dimension scores over a single "wallet health" score.

If a combined score is later shown: - Document the formula. - Show its
component dimensions. - Show coverage and confidence. - Do not imply
that it predicts future losses. - Do not compare wallets with materially
different coverage as if they were equivalent.

------------------------------------------------------------------------

# 11. Policy Research and Historical Backtesting

This should be one of Fengce's signature capabilities.

The product must distinguish **historical policy replay** from
**counterfactual financial backtesting**.

## 11.1 Historical policy replay

Question answered:

> If this policy had been installed, which historical transactions would
> it have allowed, restricted, or blocked based on the state and
> information available at that point?

This is the primary v1 simulation.

It should: 1. Sort relevant events chronologically. 2. Reconstruct the
state available before each event. 3. Evaluate the candidate policy
using only information that would have been available at that time. 4.
Record the policy decision. 5. Update simulated policy state when the
event would have passed. 6. Preserve blocked events as blocked in the
simulated policy state. 7. Continue replaying subsequent events using
the simulated state. 8. Produce a full decision trace.

Do not evaluate a historical transaction using information that occurred
after that transaction. This prevents look-ahead leakage.

## 11.2 Counterfactual financial simulation

Question answered:

> What might the user's financial outcome have been if a blocked trade
> had never happened?

This is much harder.

If a historical trade is blocked, later balances, positions,
opportunities, and decisions may have changed. Simply deleting a losing
trade from the historical ledger and keeping every later trade unchanged
is not a valid reconstruction of what would actually have happened.

Therefore: - Label counterfactual results as estimates. - State
assumptions. - Do not claim exact prevented losses. - Do not claim that
a policy would have made the user profitable. - Prefer reporting
restricted actions and exposure changes over invented profit
improvements. - If a counterfactual model is used, disclose its
assumptions and uncertainty.

## 11.3 Candidate policy replay output

For each candidate policy, report:

-   Historical period tested.
-   Chains included.
-   Wallets included.
-   Transactions/events evaluated.
-   Policy triggers.
-   Allowed events.
-   Restricted events.
-   Blocked events.
-   Events that could not be evaluated.
-   Estimated false-positive proxies.
-   Legitimate activity interrupted.
-   Maximum observed exposure under the replay.
-   Policy-state transitions.
-   Data coverage.
-   Assumptions.
-   Unsupported conditions.

A policy should not be called effective simply because it blocks many
transactions. It may be blocking legitimate activity.

## 11.4 Backtesting methodology

Use: - Chronological replay. - Train/test separation for model tuning. -
Walk-forward validation. - Out-of-sample evaluation. - Parameter
sensitivity analysis. - Market-regime segmentation where sufficient data
exists. - Realistic fees and transaction costs where relevant. -
Explicit treatment of slippage and funding. - Baseline comparison. -
Policy complexity penalties where useful.

Avoid: - Optimizing thresholds on the entire history and reporting the
same history as validation. - Using future prices or future events to
determine earlier decisions. - Assuming every blocked transaction would
have produced a loss. - Treating a single wallet's small sample as a
universal rule. - Claiming statistical significance without an
appropriate test and sufficient data.

## 11.5 Baseline comparison

Compare the proposed policy with: - No policy. - A simple static
limit. - The user's current installed policy, if any. - Alternative
parameter settings.

Show what changes and why the recommended policy is preferred.

## 11.6 Policy simulation example

Illustrative example:

A trader has 180 days of supported activity. Fengce detects that
position sizes tend to increase after consecutive losing trades.

Candidate policy: - Trigger after two consecutive qualifying losses. -
Apply a cooldown. - Reduce the maximum permitted next position size. -
Restore normal limits according to an explicit recovery condition.

The replay should show: - How many historical sequences matched the
trigger. - How many transactions would have been affected. - How much
legitimate trading would have been interrupted. - Whether the policy
could evaluate each event using the state available at that time. -
Which chains contributed to the finding. - Whether the actual X Layer
circuit can observe the required state.

If the pattern was identified using Ethereum and Solana activity but the
circuit can only observe X Layer state, the policy must not pretend to
enforce the full cross-chain trigger. It may instead recommend a static
X Layer cap informed by the cross-chain analysis.

------------------------------------------------------------------------

# 12. Policy Effectiveness Score

Introduce a **Policy Effectiveness Score (PES)** as a transparent
summary of how well a candidate policy fits the observed wallet history
and enforcement environment.

It is not: - A probability of future success. - A guarantee of reduced
losses. - A measure of trading skill. - A guarantee that a policy will
improve returns.

It is a comparative score for policy quality based on measurable
evidence.

## 12.1 Proposed dimensions

A first version can use these weighted dimensions:

  ------------------------------------------------------------------------
  Dimension                         Suggested weight Meaning
  --------------------- ---------------------------- ---------------------
  Risk coverage                                  25% How much of the
                                                     target risk pattern
                                                     the policy addresses

  Legitimate activity                            25% How well it avoids
  preservation                                       interrupting
                                                     normal/legitimate
                                                     activity

  Evidence strength                              20% Quality, volume, and
                                                     consistency of
                                                     supporting
                                                     observations

  Robustness                                     15% Whether the policy
                                                     behaves reasonably
                                                     across periods and
                                                     parameter changes

  Enforceability                                 15% Whether the required
                                                     conditions are
                                                     supported by the
                                                     actual wallet/circuit
  ------------------------------------------------------------------------

Suggested formula:

`PES = 0.25*RiskCoverage + 0.25*LegitimateActivityPreservation + 0.20*EvidenceStrength + 0.15*Robustness + 0.15*Enforceability`

Each component is normalized to 0--100 using documented rules.

The weights are initial product hypotheses. Store them in a versioned
configuration and calibrate them using real replay outcomes. Do not
hard-code the weights throughout the application.

## 12.2 Component definitions

### Risk coverage

Measures whether the policy addresses the specific observed risk
behaviour.

Possible inputs: - Percentage of qualifying historical sequences where
the policy would activate. - Whether the policy addresses the
highest-impact observed pattern. - Whether the trigger is aligned with
the finding definition.

Do not reward a policy merely for blocking more transactions.

### Legitimate activity preservation

Measures the degree to which the policy preserves activity that does not
match the target risk pattern.

Possible inputs: - Proportion of ordinary historical transactions
allowed. - Number of normal activity sequences interrupted. -
Restriction frequency during normal baseline periods. - User-reviewed
false-positive labels, if available.

Because historical intent is not always known, call these
"false-positive proxies" unless a user has explicitly labelled the
event.

### Evidence strength

Possible inputs: - Sample size. - Data coverage. - Consistency across
time windows. - Quality of transaction classification. - Price and
position reconstruction quality. - Confidence of the behavioural
finding.

### Robustness

Possible inputs: - Performance across different chronological windows. -
Sensitivity to threshold changes. - Stability across market regimes
where data permits. - Out-of-sample results. - Dependence on one unusual
event.

### Enforceability

Possible inputs: - Whether all policy primitives are supported. -
Whether the circuit can observe every required input. - Whether state is
available and correctly updated. - Whether all intended wallet paths are
covered. - Whether external dependencies exist. - Whether the target
wallet adapter is deployed and verified.

## 12.3 Score presentation

Show: - Overall PES. - Each component score. - Evidence strength. - Data
coverage. - Top reasons the score is high or low. - Trade-offs. -
Unsupported requirements.

Do not show a precise overall score when one or more required components
cannot be calculated. Show "insufficient evidence" or "not evaluable"
instead.

A policy with high risk coverage but poor legitimate-activity
preservation should not be presented as a great policy.

------------------------------------------------------------------------

# 13. Policy Recommendation Engine

## 13.1 Inputs

The recommendation engine receives: - Wallet profile. - Normalized
events. - Accounting outputs. - Risk metrics. - Behaviour findings. -
Data coverage. - Existing policy configuration. - Supported Fengce
policy primitives. - Wallet adapter capabilities. - User preferences and
explicit risk tolerance.

## 13.2 Recommendation outputs

Each recommendation should include: - Finding IDs it addresses. - Policy
type. - Exact proposed parameters. - Rationale. - Historical evidence. -
Simulation result. - PES and component scores. - Enforcement scope. -
Runtime inputs. - Unsupported requirements. - External dependencies. -
User-visible trade-offs. - Version and expiration/review condition.

## 13.3 Policy catalogue

Start with a small, reliable set. The actual list must be reconciled
against the existing Fengce contracts and adapters before
implementation.

Potential policy families:

### Trader protection

-   Maximum transaction value.
-   Maximum asset or position exposure, where the required data is
    observable.
-   Daily or rolling spending/trading cap.
-   Cooldown after supported onchain conditions.
-   Allowed asset/contract list.
-   Restricted asset/contract list.
-   Time-window restriction.
-   Maximum transaction frequency, if state and gas constraints permit.
-   Partner-approved limit changes.
-   Delayed policy loosening.

### Agent protection

-   Per-transaction spending cap.
-   Rolling spending cap.
-   Allowed contract list.
-   Allowed recipient list.
-   Restricted token list.
-   Session-key scope.
-   Expiry.
-   Maximum transaction count.
-   Delayed permission expansion.
-   Partner approval for sensitive changes.

### Personal/business/treasury protection

-   Transfer cap.
-   Daily/rolling outgoing limit.
-   Recipient allowlist.
-   Contract allowlist.
-   Token approval restrictions.
-   Large-transfer delay.
-   Partner/multisig approval.
-   Configuration-change delay.
-   Emergency pause/recovery, subject to supported architecture.

Do not promise a policy family until the underlying circuit and wallet
adapter can enforce it on all claimed paths.

------------------------------------------------------------------------

# 14. Policy Schema and Compiler

The compiler is the bridge between AI recommendations and deterministic
enforcement.

## 14.1 Never compile arbitrary AI-generated code

Use a typed policy DSL/schema with: - Explicit policy types. - Strict
parameter types. - Bounds and validation. - Allowed operators. - Known
state requirements. - Known runtime inputs. - Explicit enforcement
scope. - Versioning.

The AI can propose values within the schema. It cannot invent a new
execution primitive.

## 14.2 Example policy schema

Illustrative only. Adapt to the actual Fengce schema and contracts.

``` typescript
type PolicyDefinition = {
  schemaVersion: string;
  policyId: string;
  policyVersion: number;

  profile: "trader" | "agent" | "treasury";
  policyType: string;

  analysisScope: {
    chains: string[];
    walletIds: string[];
    periodStart: string;
    periodEnd: string;
  };

  enforcementScope: {
    chain: "xlayer";
    walletAddress: string;
    walletType: string;
    adapter: string;
  };

  parameters: Record<string, string | number | boolean>;

  runtimeRequirements: string[];
  externalDependencies: string[];

  rationaleFindingIds: string[];
  backtestRunId: string;
  effectivenessScoreVersion: string;

  limitations: string[];
  createdAt: string;
};
```

## 14.3 Compiler stages

1.  Parse schema.
2.  Validate schema version.
3.  Validate policy type.
4.  Validate parameter types and ranges.
5.  Check required runtime inputs.
6.  Check whether those inputs are observable on X Layer.
7.  Check circuit and processor compatibility.
8.  Check dependency and circuit identity requirements.
9.  Check target wallet adapter support.
10. Check whether all intended transaction paths are covered.
11. Generate the existing Fengce policy configuration.
12. Generate a human-readable installation summary.
13. Generate a deterministic policy hash/manifest where supported.
14. Prepare installation transaction.
15. After user approval and execution, read back and verify installed
    state.

## 14.4 Compiler rejection

Reject a policy when: - It requires unsupported state. - It requires
real-time Ethereum/Solana activity unavailable to the X Layer circuit. -
It requires a missing oracle or relayer. - The wallet adapter cannot
enforce it. - The policy exceeds circuit or gas limits. - The parameters
are invalid. - The circuit/dependency identity cannot be verified. - The
intended transaction path is not protected.

Do not silently degrade a policy. If a simpler policy is possible,
present it as a separate alternative and explain the missing capability.

------------------------------------------------------------------------

# 15. Fengce Enforcement Integration

This section must be implemented against the actual Fengce repository
and deployed contracts, not assumptions.

## 15.1 First task: inspect the existing project

Before writing enforcement code, Claude must inspect: - Current
contracts. - Policy schemas. - Circuit catalogue. - Circuit registry and
identity checks. - Processor and dependency pinning. - Safe adapter and
guard. - Kernel adapter. - Alchemy Modular Account adapter. - Other
adapters and their current deployment/test status. - SDK. - Inspector. -
Installation flow. - Quote/gas path. - Existing tests and deployment
manifests. - Current limitations.

Produce a capability matrix before deciding which policies can be
shipped.

## 15.2 Capability matrix

For every policy, record:

  --------------------------------------------------------------------------------
  Capability          Contract    Adapter     X Layer      Test        Status
                      support     support     deployment   coverage    
  ------------------- ----------- ----------- ------------ ----------- -----------
  Transaction value   Verify      Verify      Verify       Verify      Unknown
  cap                                                                  until
                                                                       inspected

  Daily/rolling cap   Verify      Verify      Verify       Verify      Unknown
                                                                       until
                                                                       inspected

  Cooldown            Verify      Verify      Verify       Verify      Unknown
                                                                       until
                                                                       inspected

  Allowed contract    Verify      Verify      Verify       Verify      Unknown
  list                                                                 until
                                                                       inspected

  Delayed policy      Verify      Verify      Verify       Verify      Unknown
  changes                                                              until
                                                                       inspected

  Partner approval    Verify      Verify      Verify       Verify      Unknown
                                                                       until
                                                                       inspected

  Agent/session-key   Verify      Verify      Verify       Verify      Unknown
  scope                                                                until
                                                                       inspected
  --------------------------------------------------------------------------------

Do not use a feature name in the UI as evidence that the corresponding
policy is actually enforced.

## 15.3 Enforcement states

Represent each policy with explicit lifecycle states:

-   `draft`
-   `validated`
-   `simulated`
-   `awaiting_user_approval`
-   `installation_pending`
-   `installed`
-   `active`
-   `triggered`
-   `change_pending`
-   `paused`
-   `expired`
-   `removed`
-   `failed`
-   `unsupported`

Store the onchain transaction and installed configuration references.

## 15.4 Installation verification

After installation: - Read the wallet's actual configuration. - Verify
the expected guard/module/hook/validator is installed. - Verify policy
identifier and version. - Verify circuit and dependency identity where
applicable. - Verify the policy parameters. - Verify the target wallet
and chain. - Display the verified status and transaction reference.

Do not mark a policy installed based only on a successful transaction
submission.

## 15.5 Owner and EOA limitations

A normal EOA owner key is not constrained by a smart-wallet guard. A
user can transact directly from the EOA.

For a supported smart wallet, the enforcement layer may constrain
configured execution paths, subject to the adapter's real guarantees and
limitations.

The product must clearly state: - What wallet is protected. - Which
transaction paths are covered. - Which owner/admin paths remain
available. - Whether policy removal is delayed. - Whether emergency
recovery bypasses normal restrictions. - Whether the user can use a
different wallet to bypass the protection.

Do not call wallet-level protection identity-wide protection.

------------------------------------------------------------------------

# 16. Adaptive Learning and Continuous Improvement

The learning system should improve recommendations without giving the AI
unrestricted authority.

## 16.1 Three learning stages

### Stage 1: Personal baselines

Learn a wallet's normal operating patterns using: - Rolling medians and
quantiles. - Exponentially weighted statistics. - Robust dispersion
measures. - Change-point detection. - Profile-specific activity
baselines.

The baseline should adapt to genuine changes in activity but avoid
rapidly normalizing suspicious spikes.

### Stage 2: Policy outcome evaluation

After installation, measure: - Trigger count. -
Allowed/blocked/restricted transaction count. - Reverts and failures. -
Legitimate transactions interrupted. - Policy bypass or uncovered paths,
where observable. - Whether the target behaviour persists. - Whether the
user changes or rejects recommendations. - Whether policy parameters
become stale.

### Stage 3: Constrained optimization

After enough high-quality observations, explore: - Contextual bandits
for choosing among approved policy templates. - Offline policy
evaluation. - Parameter search with strict bounds. - Model
recalibration. - Cohort-level learning only where privacy, consent, and
data quality allow.

Do not begin with unrestricted reinforcement learning. It is difficult
to validate, can optimize the wrong objective, and can create unsafe
recommendations.

## 16.2 Learning objective

Do not optimize only for maximum historical trading profit.

The objective should balance: - Target-risk coverage. - Preservation of
legitimate activity. - Reduction of excessive exposure. - Policy
reliability. - User-defined risk tolerance. - Operational simplicity. -
Enforceability.

## 16.3 Safe adaptation rules

-   The model can recommend a tighter policy.
-   The model can recommend a looser policy, but it must explain why.
-   No silent policy change.
-   No silent policy weakening.
-   User approval is required for policy changes.
-   Optional automatic tightening must be an explicit, bounded
    permission.
-   Any auto-tightening mode must define maximum limits, recovery rules,
    expiry, and emergency override.
-   Every change must be versioned and auditable.
-   The prior policy must be recoverable where the wallet architecture
    allows it.
-   A model update must not silently rewrite an installed onchain
    policy.

## 16.4 Model governance

Store: - Model name. - Model version. - Feature version. -
Training/evaluation period. - Data coverage. - Evaluation results. -
Known failure modes. - Deployment date. - Rollback version.

Monitor: - Data drift. - Feature drift. - False-positive proxies. -
Recommendation acceptance/rejection. - Policy trigger rates. - Model
calibration. - Performance across different wallet profiles.

Do not train a global model on one user's private wallet history without
a clearly defined data-use policy and appropriate consent.

------------------------------------------------------------------------

# 17. Policy Effectiveness Score (PES)

PES should be a transparent comparison tool for proposed policies.

Suggested first formula:

`PES = 0.25 * RiskCoverage + 0.25 * LegitimateActivityPreservation + 0.20 * EvidenceStrength + 0.15 * Robustness + 0.15 * Enforceability`

Each component is 0--100 and uses a versioned, documented calculation.

## 17.1 Interpretation

-   **Risk Coverage:** Does the policy address the observed target
    behaviour?
-   **Legitimate Activity Preservation:** Does it avoid unnecessarily
    restricting normal activity?
-   **Evidence Strength:** Is the diagnosis supported by sufficient,
    well-classified data?
-   **Robustness:** Does the policy remain reasonable across time
    windows and parameter changes?
-   **Enforceability:** Can the actual X Layer wallet/circuit enforce
    every required condition?

## 17.2 Display requirements

Show: - Overall score. - Component scores. - Data coverage. - Sample
size. - Policy replay period. - Important assumptions. - Reasons for
deductions. - Trade-offs. - Unsupported requirements.

Do not calculate or show a misleading aggregate when a critical
component is unavailable. Use "insufficient evidence" or "not
evaluable."

PES is not a prediction of profit, loss prevention, or future policy
success.

------------------------------------------------------------------------

# 18. Three Product Profiles in Detail

## 18.1 Trader Intelligence

### Primary user question

"What is driving my trading performance, where am I taking unnecessary
risks, and what protection would help me follow my own rules?"

### Core features

-   Trading history reconstruction.
-   Spot trade and supported derivatives accounting.
-   PnL and performance dashboard.
-   Position and exposure analysis.
-   Behavioural findings.
-   Loss-chasing and overtrading indicators.
-   Drawdown and concentration analysis.
-   Policy recommendations.
-   Historical policy replay.
-   Tilt shield.
-   Position/transaction caps where enforceable.
-   Cooldown and delayed policy changes where supported.

### Example findings

-   "Your median position size after two consecutive losses is 1.6x your
    normal position size."
-   "Your trading frequency is 2.3x your 30-day baseline during
    drawdowns."
-   "Your five largest losing trades account for 61% of observed
    realized losses."
-   "Your fee costs consumed 18% of gross realized profit over the
    selected period."

All figures must be calculated by the accounting and metrics engine. The
LLM may explain them but must not invent them.

### Example policies

-   Maximum trade/transaction value.
-   Rolling trading/spending limit.
-   Cooldown after supported onchain loss conditions.
-   Maximum asset exposure where observable.
-   Allowed trading contracts.
-   Delayed loosening after drawdown.
-   Partner approval for policy changes.

## 18.2 Agent Intelligence

### Primary user question

"Is this agent operating within the permissions and spending boundaries
I intended?"

### Core features

-   Agent wallet activity baseline.
-   Spending and transaction velocity.
-   Contract and recipient analysis.
-   Session-key and permission review.
-   Unusual interaction detection.
-   Transaction retry and failure analysis.
-   Agent-specific policy templates.
-   Spending caps and allowlists.
-   Permission-expansion delay.
-   Policy monitoring.

### Example findings

-   "This agent interacted with 14 contracts not previously observed."
-   "Its hourly spend is 3.1x its 30-day baseline."
-   "A session key has permission to call a broader set of contracts
    than the selected agent profile requires."

### Example policies

-   Per-transaction cap.
-   Rolling spend cap.
-   Approved contract/recipient list.
-   Session-key expiry and scope.
-   Maximum transaction frequency.
-   Delayed permission expansion.
-   Partner approval for sensitive changes.

## 18.3 Personal, Business, and Treasury Wallet Intelligence

### Primary user question

"Is this wallet being used within its normal operating boundaries, and
what should it be prevented from doing?"

### Core features

-   Transfer and spending reconstruction.
-   Recurring recipient analysis.
-   Large transfer detection.
-   Approval and spender monitoring.
-   Contract interaction monitoring.
-   Treasury concentration.
-   Asset allocation.
-   Owner/module/guard configuration monitoring.
-   Policy templates for operating limits.

### Example findings

-   "A new recipient received 28% of outgoing value this month."
-   "The wallet granted a token approval that is materially larger than
    its historical approval pattern."
-   "The treasury's largest asset concentration increased from 35% to
    62%."
-   "A smart-account configuration change was detected."

### Example policies

-   Outgoing transfer caps.
-   Recipient allowlists.
-   Contract allowlists.
-   Large-transfer delay.
-   Approval restrictions where supported.
-   Treasury concentration constraints where observable.
-   Partner/multisig approval.
-   Delayed configuration changes.

------------------------------------------------------------------------

# 19. Data Model

The following is a suggested logical data model. Adapt names and types
to the existing codebase and database conventions.

## 19.1 Core entities

### User

-   `id`
-   `created_at`
-   `updated_at`
-   `preferences`
-   `privacy_settings`

### Wallet

-   `id`
-   `user_id`
-   `chain`
-   `address`
-   `wallet_type`
-   `ownership_verified`
-   `verification_method`
-   `profile_tags`
-   `created_at`
-   `status`

### ChainCoverage

-   `id`
-   `wallet_id`
-   `chain`
-   `status`
-   `from_timestamp`
-   `to_timestamp`
-   `last_indexed_cursor`
-   `last_indexed_block_or_slot`
-   `missing_ranges`
-   `provider`
-   `updated_at`

### RawTransaction

-   `id`
-   `chain`
-   `tx_hash_or_signature`
-   `raw_payload`
-   `provider`
-   `retrieved_at`
-   `finality_status`

### NormalizedEvent

-   Use the schema in Section 7.3.

### Asset

-   `id`
-   `chain`
-   `contract_or_mint`
-   `symbol`
-   `name`
-   `decimals`
-   `metadata_source`

### PriceObservation

-   `asset_id`
-   `timestamp`
-   `price`
-   `currency`
-   `source`
-   `confidence`
-   `is_estimated`

### Trade

-   `id`
-   `wallet_id`
-   `chain`
-   `asset_in`
-   `asset_out`
-   `quantity_in`
-   `quantity_out`
-   `execution_timestamp`
-   `fee_total`
-   `usd_value`
-   `classification_confidence`
-   `source_event_ids`

### PositionLot

-   `id`
-   `wallet_id`
-   `asset_id`
-   `acquired_quantity`
-   `remaining_quantity`
-   `cost_basis`
-   `acquired_at`
-   `source_event_id`

### DisposalMatch

-   `id`
-   `trade_id`
-   `lot_id`
-   `quantity`
-   `proceeds`
-   `cost_basis`
-   `fees`
-   `realized_pnl`

### PortfolioSnapshot

-   `id`
-   `wallet_id`
-   `timestamp`
-   `total_value`
-   `known_liabilities`
-   `net_value`
-   `valuation_coverage`
-   `asset_breakdown`

### MetricSnapshot

-   `id`
-   `wallet_id`
-   `profile`
-   `period`
-   `metric_name`
-   `value`
-   `method_version`
-   `coverage`
-   `confidence`
-   `sample_size`

### BehaviourFinding

-   Use the schema in Section 9.7.

### PolicyCandidate

-   `id`
-   `wallet_id`
-   `profile`
-   `policy_type`
-   `policy_schema`
-   `rationale`
-   `finding_ids`
-   `status`
-   `created_at`

### BacktestRun

-   `id`
-   `policy_candidate_id`
-   `period_start`
-   `period_end`
-   `chains`
-   `input_event_count`
-   `evaluated_count`
-   `allowed_count`
-   `restricted_count`
-   `blocked_count`
-   `unevaluable_count`
-   `false_positive_proxies`
-   `assumptions`
-   `metrics`
-   `method_version`
-   `created_at`

### PolicyEffectiveness

-   `id`
-   `backtest_run_id`
-   `overall_score`
-   `component_scores`
-   `formula_version`
-   `limitations`

### InstalledPolicy

-   `id`
-   `wallet_id`
-   `chain`
-   `policy_id`
-   `policy_version`
-   `policy_hash`
-   `circuit_id`
-   `circuit_hash`
-   `adapter`
-   `installation_tx`
-   `installation_block`
-   `status`
-   `verified_at`

### PolicyEvent

-   `id`
-   `installed_policy_id`
-   `event_type`
-   `transaction_reference`
-   `timestamp`
-   `decision`
-   `reason`
-   `metadata`

### ModelVersion

-   `id`
-   `model_name`
-   `version`
-   `feature_version`
-   `evaluation_metadata`
-   `created_at`
-   `status`

## 19.2 Data retention

Define: - Raw transaction payload retention. - Normalized event
retention. - Derived metric retention. - Model feature retention. - User
deletion behaviour. - Backup and log retention. - Whether any data is
used for aggregate model improvement.

Do not retain more personal data than necessary. Wallet addresses and
behavioural histories can be sensitive even when they are public
onchain.

------------------------------------------------------------------------

# 20. API and Module Boundaries

The initial implementation may use internal service functions rather
than public APIs. Keep module boundaries clean so APIs can be exposed
later.

Suggested modules:

``` text
src/
  wallet/
    connect/
    ownership/
    linking/
    coverage/

  chains/
    xlayer/
    ethereum/
    solana/
    providers/

  ingestion/
    jobs/
    pagination/
    raw-transactions/

  normalization/
    decoders/
    canonical-events/
    classification/

  accounting/
    assets/
    pricing/
    transfers/
    swaps/
    lots/
    positions/
    pnl/
    portfolio/

  metrics/
    trader/
    agent/
    treasury/
    risk/

  intelligence/
    features/
    baselines/
    detectors/
    findings/
    explanations/

  simulation/
    replay/
    policy-evaluator/
    walk-forward/
    metrics/

  policies/
    schemas/
    catalogue/
    validation/
    compiler/
    capability-matrix/

  enforcement/
    fengce-sdk/
    adapters/
    installation/
    verification/
    monitoring/

  learning/
    feedback/
    drift/
    calibration/
    model-registry/

  api/
  database/
  jobs/
  tests/
```

This is a proposed structure, not a requirement to reorganize an
existing repository wholesale. Preserve established project conventions
where they are sound.

------------------------------------------------------------------------

# 21. Security, Privacy, and Reliability

## 21.1 Wallet security

-   Never request seed phrases or private keys.
-   Never store signing keys.
-   Read-only analysis should not require transaction permissions.
-   Ownership challenges must be domain-bound, nonce-protected, and
    time-limited.
-   Policy installation must use the wallet's normal signing flow.
-   Never sign or submit a policy change without the user's explicit
    authorization.
-   Treat RPC, indexer, AI, and price-provider responses as untrusted
    input.
-   Validate all data before using it in policy generation.

## 21.2 AI security

-   Do not pass raw untrusted transaction metadata into prompts as
    executable instructions.
-   Treat token names, contract metadata, protocol descriptions, and
    transaction memos as untrusted content.
-   Structured findings should be the source of truth for explanations.
-   Constrain output to known policy schemas.
-   Validate all AI-produced parameters deterministically.
-   Do not let an LLM decide whether a policy compiler validation
    failure can be ignored.

## 21.3 Privacy

-   Explain what wallet data is analysed.
-   Explain which providers receive addresses or query information.
-   Allow users to unlink optional wallets.
-   Define retention and deletion behaviour.
-   Avoid exposing one user's findings to another.
-   Do not use private user analytics for training without an explicit
    and appropriate data-use policy.
-   Consider whether sensitive offchain account linking is necessary for
    the requested feature.

## 21.4 Reliability

-   Use idempotent ingestion jobs.
-   Record provider outages and data gaps.
-   Retry safely.
-   Track data freshness.
-   Version decoders, accounting methods, features, models, policy
    schemas, and scoring formulas.
-   Keep reproducible analysis runs.
-   Never silently change historical metrics after an accounting or
    decoder update.
-   If a historical result changes, record the version and reason.

------------------------------------------------------------------------

# 22. UI and Product Language

The product should feel like a serious financial and wallet intelligence
tool, not a generic AI chatbot.

## 22.1 Main navigation

Suggested: - Overview - Intelligence - Activity - Backtesting -
Protection - Wallets - Settings

The exact navigation can change after reviewing the existing Fengce UI.

## 22.2 Key screens

### Overview

-   Connected wallets.
-   Chain coverage.
-   Portfolio summary.
-   Key findings.
-   Risk dimensions.
-   Active protection.
-   Recommended next action.

### Intelligence

-   Behavioural findings.
-   Evidence and supporting events.
-   Risk dimensions.
-   Historical trends.
-   Data quality.

### Activity

-   Normalized event timeline.
-   Trades and transfers.
-   Fees.
-   Position history.
-   Classification confidence.

### Backtesting

-   Select a policy.
-   Select a historical period.
-   Replay.
-   Compare alternatives.
-   View decision trace.
-   View PES.
-   Inspect limitations.

### Protection

-   Recommended policies.
-   Draft policies.
-   Installed policies.
-   Policy parameters.
-   Installation and verification state.
-   Change delays and approvals.
-   Policy trigger history.

### Wallets

-   X Layer EVM wallet.
-   Ethereum analysis for the same EVM address.
-   Optional Solana wallet.
-   Coverage and connection status.
-   Profile assignments.

## 22.3 Language rules

Use: - "Observed pattern" - "Historical replay" - "Potentially
restricted" - "Evidence strength" - "Data coverage" - "Recommended
policy" - "Policy installed" - "Supported transaction paths" -
"Estimated" - "Not enough data"

Avoid: - "The AI knows you" - "Guaranteed protection" - "Guaranteed
profit" - "We prevented this loss" when only a replay exists - "Your
wallet is completely safe" - "The AI detected your emotions" - "Protects
every wallet and every chain" unless that is actually true

------------------------------------------------------------------------

# 23. Testing Strategy

Testing is essential because accounting errors and policy errors are
high-impact.

## 23.1 Ingestion tests

-   Duplicate transactions.
-   Missing pages/cursors.
-   Provider retries.
-   Failed transactions.
-   Reorganizations/finality changes.
-   Missing logs.
-   Unknown tokens.
-   Incorrect decimals.
-   Malformed provider payloads.
-   Solana transaction versions and instruction decoding where
    applicable.

## 23.2 Accounting tests

Create deterministic fixtures for: - Buy then sell at a profit. - Buy
then sell at a loss. - Partial disposal. - Multiple acquisition lots. -
FIFO matching. - Transfer between linked wallets. - Unmatched inbound
transfer. - Unmatched outbound transfer. - Bridge transfer with matched
legs. - Bridge transfer with unmatched legs. - Gas fee treatment. -
Stablecoin depeg. - Missing historical price. - Multi-hop swap. - Failed
swap. - Partial position close. - Funding payment. - Liquidation. -
Unsupported LP position.

Assert exact expected balances, lot quantities, cost basis, fees, and
PnL.

## 23.3 Behavioural tests

Create fixtures for: - Normal consistent position sizing. - Position
escalation after losses. - Position escalation unrelated to losses. -
High-frequency but profitable strategy. - High-frequency strategy with
fee drag. - Winner/loser holding-time asymmetry. - Insufficient sample
size. - Market-regime change. - New wallet with little history. - Sudden
agent spending increase. - New contract interaction. - Treasury
recipient change. - Approval expansion. - Smart-account configuration
change.

Ensure the model does not create a strong finding when evidence is
insufficient.

## 23.4 Backtesting tests

-   Strict chronological ordering.
-   No future-data leakage.
-   Policy state updates correctly.
-   Blocked events do not update simulated state as if executed.
-   Allowed events update state correctly.
-   Unevaluable events are reported.
-   Parameter boundaries are respected.
-   Results are reproducible.
-   Counterfactual estimates are separately labelled.
-   Walk-forward splits are chronological.

## 23.5 Compiler tests

-   Valid schema compiles.
-   Invalid schema rejected.
-   Unsupported policy type rejected.
-   Invalid parameter rejected.
-   Missing runtime input rejected.
-   Cross-chain-only condition rejected for X Layer enforcement.
-   Unsupported wallet adapter rejected.
-   Missing circuit dependency rejected.
-   Gas/size constraints handled.
-   Compiled output matches expected deterministic result.

## 23.6 Enforcement integration tests

Use the existing Fengce test setup: - Install policy. - Read back
installed policy. - Allowed transaction succeeds. - Restricted/blocked
transaction fails as expected. - Policy change follows required
delay/approval. - Policy removal follows supported safeguards. -
Unsupported wallet paths are documented. - No false "installed" status
after a failed or unverified transaction.

## 23.7 Security tests

-   Ownership signature replay.
-   Cross-user data access.
-   Malicious token metadata.
-   Prompt injection in untrusted descriptions.
-   AI output outside schema.
-   Policy parameter manipulation.
-   Unauthorized policy update.
-   Unauthorized wallet unlinking.
-   API abuse and rate limits.

------------------------------------------------------------------------

# 24. Implementation Plan: Build a Vertical Slice First

The complete vision is substantial. Do not attempt to ship every chain
decoder, accounting type, model, and policy primitive simultaneously.

The immediate goal is one complete, trustworthy workflow.

## Phase 0: Repository and capability audit

**Before coding:** 1. Inspect the existing Fengce repository. 2.
Identify the framework, database, SDK, API, contracts, adapters, and
current deployment configuration. 3. Identify the existing wallet
connection and X Layer installation journey. 4. Inspect the existing
policy schema and circuit catalogue. 5. Determine which policies are
genuinely enforceable on the deployed X Layer adapters. 6. Identify
available data/indexing providers and their supported chains. 7. Create
a capability matrix. 8. Create a short implementation plan that reuses
the current codebase.

**Deliverable:** a repository-specific architecture map and a list of
confirmed versus missing capabilities.

Do not rewrite working Fengce contracts or adapters just to fit this
blueprint.

## Phase 1: Wallet connection and three-chain analysis foundation

Build: - X Layer wallet connection. - EVM address reuse for Ethereum
analysis. - Optional Solana wallet linking. - Ownership verification. -
Per-chain indexing jobs. - Coverage/status display. - Normalized event
storage.

**Acceptance criteria:** - User connects X Layer EVM wallet. - Fengce
indexes that address on X Layer and Ethereum. - User can optionally link
a Solana wallet. - The UI distinguishes each chain. -
Missing/unsupported data is visible. - No enforcement is claimed on
Ethereum or Solana.

## Phase 2: Trader accounting MVP

Prioritize one profile first: Trader Intelligence.

Build: - Swap decoding for a limited set of supported protocols. - Token
metadata and historical pricing. - Transfer classification. -
Deposit/withdrawal separation. - FIFO spot lot accounting. - Realized
PnL. - Unrealized PnL where positions and prices are available. -
Fees. - Win rate, profit factor, expectancy. - Drawdown where portfolio
flow accounting is reliable. - Data quality and confidence.

**Acceptance criteria:** - A known fixture produces exact expected
PnL. - Transfers are not counted as trading profits. - Fees are not
double counted. - Unknown activity is excluded or labelled. - Every
metric exposes its method and coverage.

Do not add complex behavioural AI until the accounting outputs are
trustworthy.

## Phase 3: Behavioural intelligence MVP

Start with three trader findings: 1. Post-loss position-size escalation.
2. Increased trading frequency after losses/during drawdown. 3.
Winner/loser holding-time asymmetry.

Build: - Feature extraction. - Baselines. - Minimum sample thresholds. -
Finding evidence objects. - Deterministic severity/evidence strength. -
LLM-generated explanations constrained to structured findings.

**Acceptance criteria:** - Findings can be reproduced from the same
events and feature version. - Low sample size produces "insufficient
evidence." - Each finding links to supporting events. - The LLM cannot
alter metric values or invent evidence.

## Phase 4: Policy replay and PES

Build: - A small set of candidate policies supported by current Fengce
capabilities. - Chronological replay. - Decision trace. - Baseline
comparison. - Risk coverage. - Legitimate activity preservation. -
Evidence strength. - Robustness. - Enforceability. - Versioned PES.

**Acceptance criteria:** - The same replay inputs produce the same
outputs. - No look-ahead data is used. - Blocked events do not alter
simulated executed state. - Counterfactual estimates are clearly
separated. - Policies that cannot be enforced on X Layer are rejected or
labelled analysis-only.

## Phase 5: Policy compilation and X Layer installation

Build: - Typed policy schema. - Capability validation. - Compiler to
existing Fengce structures. - Installation preview. - User approval. -
Wallet installation. - Onchain readback. - Policy status and event
monitoring.

**Acceptance criteria:** - Only supported policies compile. - User sees
exactly what will be installed. - Installation uses the existing secure
wallet flow. - Fengce verifies installed state. - An actual allowed
transaction passes. - An actual prohibited transaction is blocked. - UI
does not claim protection beyond the tested wallet paths.

## Phase 6: Adaptive learning

Build: - Baseline refresh. - Policy outcome tracking. - Drift
detection. - Recommendation refresh. - User feedback. - Model/version
registry. - Approval-gated policy updates.

Do not make unrestricted reinforcement learning a release dependency.

## Phase 7: Agent and treasury profiles

After the trader workflow is reliable: - Add agent-specific transaction
and permission features. - Add treasury and personal-wallet risk
models. - Add profile-specific policy catalogues. - Reuse ingestion,
normalization, monitoring, compiler, and enforcement infrastructure.

------------------------------------------------------------------------

# 25. Immediate Spike: What Claude Should Build First

The first spike should prove this complete story:

1.  Connect an X Layer EVM wallet.
2.  Read its address and start analysis on X Layer and Ethereum.
3.  Allow the user to optionally add a Solana address.
4.  Index a bounded historical window.
5.  Reconstruct supported swaps and transfers.
6.  Calculate basic trading metrics with explicit coverage.
7.  Detect one defensible behavioural pattern.
8.  Generate one personalized X Layer-compatible protection
    recommendation.
9.  Replay the policy against historical X Layer activity.
10. Show the policy's triggers, restrictions, limitations, and PES.
11. Compile it using the actual Fengce policy schema.
12. Install it into one currently supported X Layer smart-wallet
    configuration.
13. Verify the installed policy.
14. Demonstrate one allowed and one blocked transaction.

This vertical slice is more valuable than a dashboard with many
incomplete features.

## 25.1 Recommended first policy

Choose a policy that the current Fengce contracts can actually enforce.

A static transaction-value cap or rolling spend cap may be a better
first demonstration than a sophisticated "two losing trades across three
chains, then cooldown" rule.

The intelligence engine can still use cross-chain evidence to recommend
the cap.

If the current Fengce state machine supports a deterministic cooldown
based on X Layer-observable state, it can be considered after inspecting
the implementation. Do not assume it exists.

## 25.2 Immediate non-goals

Do not make these blockers for the first spike: - Full support for every
DeFi protocol. - Complete perpetuals accounting across all venues. -
Tax-grade accounting. - Every possible behavioural pattern. -
Deep-learning models. - Unrestricted reinforcement learning. - Real-time
cross-chain enforcement. - Ethereum or Solana policy installation. -
Identity-wide protection. - Full public API/MCP ecosystem. - Multiple
new wallet adapters unless necessary for the demonstrated flow.

------------------------------------------------------------------------

# 26. Claude Code Instructions

Claude should treat this document as the product and technical
direction, not as permission to assume the existing repository has
capabilities that have not been verified.

## 26.1 Required first response

Before changing code, Claude should: 1. Inspect the repository
structure. 2. Inspect package scripts and dependencies. 3. Inspect the
current application architecture. 4. Inspect the existing wallet
connection. 5. Inspect the current Fengce contracts and policy schema.
6. Inspect deployed adapter support and tests. 7. Inspect the data
providers already configured. 8. Identify the smallest viable vertical
slice. 9. Report what can be reused, what is missing, and what is risky.
10. Propose an implementation sequence.

Do not start by replacing the architecture.

## 26.2 Engineering rules

-   Reuse existing Fengce contracts and SDK wherever possible.
-   Do not change deployed contract interfaces casually.
-   Do not make a new circuit or policy primitive until the existing
    capability matrix proves it is required.
-   Do not fabricate analytics data for the real product.
-   Synthetic data is acceptable only in clearly labelled demo/test
    environments.
-   Keep accounting calculations deterministic.
-   Use decimal-safe arithmetic.
-   Preserve raw transaction references.
-   Version decoders and calculations.
-   Keep chain-specific code behind adapters.
-   Keep the LLM outside the accounting and enforcement trust
    boundaries.
-   Use structured outputs and schema validation.
-   Add tests alongside each module.
-   Avoid building a large microservice architecture for the spike.
-   Do not claim a policy is enforceable until the actual target wallet
    and transaction path have been tested.
-   Do not claim installation until onchain readback verifies it.

## 26.3 Required outputs from Claude

Claude should produce:

1.  **Repository audit:** current architecture and relevant files.
2.  **Capability matrix:** what Fengce can currently enforce.
3.  **Data-provider assessment:** what X Layer, Ethereum, and Solana
    data is available.
4.  **MVP implementation plan:** ordered tasks with dependencies.
5.  **Accounting test fixtures:** deterministic sample transactions and
    expected results.
6.  **Behavioural test fixtures:** examples with known expected
    findings.
7.  **Policy replay tests:** chronological state and decision traces.
8.  **Compiler tests:** valid and invalid policy schemas.
9.  **End-to-end demonstration:** connect, analyse, diagnose, simulate,
    approve, install, verify, and demonstrate.
10. **Known limitations:** visible product and technical limitations.

## 26.4 Definition of done for the first release

The first release is not done because the dashboard looks complete.

It is done when: - Wallet connection is real. - X Layer and Ethereum
analysis use the connected EVM address. - Solana is optional and
separately verified. - Data coverage is visible. - Financial
reconstruction passes deterministic tests. - Behavioural findings are
evidence-backed. - A policy is generated from a supported schema. -
Historical replay is reproducible and free of look-ahead leakage. - PES
is explainable. - The compiler rejects unsupported requirements. - The
user approves installation. - The X Layer smart wallet actually enforces
the installed policy. - Installed state is read back and verified. - The
UI accurately communicates what is and is not protected.

------------------------------------------------------------------------

# 27. Key Product and Technical Risks

  -----------------------------------------------------------------------
  Risk                    Why it matters          Mitigation
  ----------------------- ----------------------- -----------------------
  Incorrect PnL           Makes every insight     Deterministic
  reconstruction          untrustworthy           accounting, fixtures,
                                                  provenance, explicit
                                                  coverage

  Incomplete chain        Creates misleading      Coverage reporting,
  history                 conclusions             missing-range tracking

  Misclassified transfers Deposits/withdrawals    Transfer matching and
                          may appear as           unresolved categories
                          profit/loss             

  Poor token pricing      Distorts PnL and risk   Timestamped prices,
                                                  source and confidence

  Small behavioural       False conclusions       Minimum sample
  sample                                          thresholds and evidence
                                                  strength

  Correlation presented   Misleads users          Descriptive language
  as causation                                    and transparent
                                                  methodology

  Backtest look-ahead     Inflates policy quality Chronological replay
  bias                                            and walk-forward
                                                  validation

  Counterfactual          Claims losses were      Separate historical
  overclaim               prevented without proof replay from estimated
                                                  financial outcomes

  Cross-chain enforcement Claims X Layer can see  Explicit analysis and
  confusion               Ethereum/Solana state   enforcement scopes

  Unsupported circuit     Policy cannot actually  Capability matrix and
  primitive               be enforced             compiler rejection

  Smart-wallet bypass     Incomplete protection   Adapter-specific path
  paths                                           coverage and clear
                                                  limitations

  AI hallucination        Fabricated findings or  Structured inputs,
                          parameters              constrained outputs,
                                                  deterministic
                                                  validation

  Unsafe auto-learning    Model weakens           Approval-gated updates
                          protections             and bounded
                                                  auto-tightening only

  Data provider           Missing or delayed      Provider abstraction,
  dependency              history                 health checks, fallback
                                                  strategy

  Scope expansion         Product ships           One vertical slice,
                          incomplete              then profile expansion
  -----------------------------------------------------------------------

------------------------------------------------------------------------

# 28. Final Product Thesis

Fengce should become the system that connects three capabilities:

1.  **Wallet intelligence:** understand what a wallet has done, how it
    behaves, and where its risks come from.
2.  **Policy intelligence:** determine which protections fit that
    wallet, test them against historical activity, and explain their
    trade-offs.
3.  **Deterministic enforcement:** compile approved protections into
    rules that supported smart wallets can actually enforce.

The most important product loop is:

**Observe → Reconstruct → Understand → Simulate → Recommend → Approve →
Enforce → Measure → Improve.**

The moat is not simply an AI model, an analytics dashboard, or a
circuit.

It is the combination of: - Reliable multi-chain wallet history. -
Correct financial reconstruction. - Evidence-backed behavioural
analysis. - Personalized policy research. - Reproducible historical
replay. - A transparent policy-effectiveness methodology. - A
constrained compiler. - Existing Fengce wallet and circuit
enforcement. - A feedback loop that improves recommendations without
taking control away from the owner.

Fengce should be able to tell a user not only what happened to their
wallet, but what recurring patterns matter, what a proposed protection
would have done, what it can actually enforce, and how its performance
changes over time.

**The product promise:**

> Fengce learns how your wallet operates, identifies where it is
> exposed, and turns the protections you approve into rules your wallet
> can enforce.
