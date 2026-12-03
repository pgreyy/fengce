// Fengce intelligence: shared types (spec sections 6.3, 7.3, 8.12, 9.7, 11, 12, 14.2, 15.3).
// Every module in src/intel is deterministic and runs the same in the browser and in the Vercel functions.

export type Chain = "xlayer" | "ethereum" | "solana";
export const CHAINS: Chain[] = ["xlayer", "ethereum", "solana"];
export const CHAIN_INDEX: Record<Chain, string> = { xlayer: "196", ethereum: "1", solana: "501" };
export const CHAIN_LABEL: Record<Chain, string> = { xlayer: "X Layer", ethereum: "Ethereum", solana: "Solana" };

/** How sure a value is (spec 22.3). */
export type Label = "observed" | "estimated" | "inferred" | "unsupported" | "unknown";

// ------------------------------------------------------------------ coverage (spec 6.3)

export type CoverageStatus = "pending" | "indexing" | "complete" | "partial" | "failed" | "not_connected" | "unsupported";

export interface ChainCoverage {
  chain: Chain;
  address: string | null;
  status: CoverageStatus;
  fromTimestamp: number | null; // unix seconds
  toTimestamp: number | null;
  lastCursor: string | null;
  provider: string | null;
  eventCount: number;
  capped: boolean; // hit the first-index cap (5,000 transactions)
  missingRanges: { from: number; to: number; why: string }[];
  limitations: string[];
  updatedAt: number | null;
}

// ------------------------------------------------------------------ canonical event (spec 7.3)

export type EventType =
  | "NATIVE_TRANSFER"
  | "TOKEN_TRANSFER"
  | "SWAP"
  | "APPROVAL_GRANTED"
  | "APPROVAL_REVOKED"
  | "BRIDGE_DEPOSIT"
  | "BRIDGE_WITHDRAWAL"
  | "CONTRACT_INTERACTION"
  | "SMART_ACCOUNT_CONFIG_CHANGE"
  | "UNKNOWN";

export interface AssetAmount {
  /** chain + contract or mint, lower case for EVM ("native" for the chain's coin) */
  assetId: string;
  symbol?: string;
  /** null when the provider reports only a decimal amount */
  decimals: number | null;
  /** integer base units as a decimal string, or null when only the decimal amount is known */
  rawAmount: string | null;
  normalizedAmount: string;
  usdValue?: string;
  priceTimestamp?: number;
  priceSource?: string;
  valuationStatus: "priced" | "unpriced" | "estimated";
}

export interface NormalizedEvent {
  /** idempotency key: chain + tx hash (or provider record hash) + event index */
  id: string;
  walletAddress: string;
  chain: Chain;
  chainId?: number;
  txHash: string | null;
  blockNumber?: number;
  blockTimestamp: number; // unix seconds
  eventIndex: number;
  eventType: EventType;
  status: "success" | "failed" | "unknown";
  direction?: "in" | "out" | "self";
  fromAddress?: string;
  toAddress?: string;
  counterparty?: string;
  /** what the wallet received */
  assetIn?: AssetAmount;
  /** what the wallet paid */
  assetOut?: AssetAmount;
  fee?: AssetAmount;
  /** who paid the fee: the wallet, or someone else (a Safe's executor) */
  feePaidBy?: "wallet" | "other" | "unknown";
  protocolName?: string;
  contractOrProgram?: string;
  rawReference: string;
  decoderName: string;
  decoderVersion: string;
  confidence: "high" | "medium" | "low";
  classificationStatus: "classified" | "partially_classified" | "unknown";
  /** provider-reported fields kept for audit (e.g. OnchainOS price and PnL) */
  metadata: Record<string, string | number | boolean | null>;
}

// ------------------------------------------------------------------ metrics (spec 8.12)

export type Confidence = "high" | "medium" | "low" | "insufficient";

export interface Metric {
  metric: string;
  label: string;
  value: string | null; // null = hidden (sample too small or not computable)
  unit: string;
  period: { from: number | null; to: number | null; window: string };
  method: string;
  coverage: "complete" | "partial" | "none";
  sampleSize: number;
  confidence: Confidence;
  status: Label;
  limitations: string[];
}

// ------------------------------------------------------------------ findings (spec 9.7)

export type Profile = "trader" | "agent" | "treasury";

export interface BehaviourFinding {
  id: string;
  walletAddress: string;
  profile: Profile;
  category: string;
  title: string;
  descriptionKey: string;
  severity: "info" | "low" | "medium" | "high";
  evidenceStrength: "insufficient" | "low" | "medium" | "high";
  periodStart: number | null;
  periodEnd: number | null;
  sampleSize: number;
  observedMetrics: Record<string, string | number | boolean>;
  baselineMetrics: Record<string, string | number | boolean>;
  supportingEventIds: string[];
  methodologyVersion: string;
  limitations: string[];
  recommendedPolicyTypes: string[];
  /** true when the finding cannot become an on-chain rule (analysis only) */
  analysisOnly: boolean;
  createdAt: number;
}

// ------------------------------------------------------------------ policy lifecycle (spec 15.3)

export type PolicyState =
  | "draft"
  | "validated"
  | "simulated"
  | "awaiting_user_approval"
  | "installation_pending"
  | "installed"
  | "active"
  | "triggered"
  | "change_pending"
  | "paused"
  | "expired"
  | "removed"
  | "failed"
  | "unsupported";
