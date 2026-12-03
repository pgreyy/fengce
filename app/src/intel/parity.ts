// Parity check: replay the demo Safe's real mainnet history (deployments/m2-demo-xlayer-196.json) under the rules it
// ran, and compare each decision with what guard v3 actually did: executed swaps were allowed, recorded refusals
// (Refused events written with recordRefusal) were refused with their reason code.
import type { Hex } from "viem";
import m2 from "../../../deployments/m2-demo-xlayer-196.json";
import { blockTime, normalizeTx, xclient } from "./adapters/xlayer";
import { replay, type ReplayParams } from "./replay";
import type { NormalizedEvent } from "./types";

const M2 = m2 as unknown as { safe: string; txs: Record<string, (string | { hash: string })[]>; steps: Record<string, Record<string, string>> };
const hashes = (step: string) => (M2.txs[step] ?? []).map((x) => (typeof x === "string" ? x : x.hash) as Hex);
const USDT0 = "0x779ded0c9e1022225f8e0630b35a9b54be713736";

/** Rules on the demo Safe during the Tilt-shield run (install tx 0xf3dfa64b: max per buy 2 USDT0, Tilt-shield at 4
 * buys); the cooldown is read from chain at the block of the Tilt-shield refusal. */
export async function parityParams(): Promise<ReplayParams> {
  const paused = hashes("paused")[0];
  const rc = await xclient.getTransactionReceipt({ hash: paused });
  const r = (await xclient.readContract({
    address: (m2 as { guard: string }).guard as Hex,
    abi: [{ type: "function", name: "rulesOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "tuple", components: [{ name: "quietOn", type: "bool" }, { name: "quietStart", type: "uint8" }, { name: "quietEnd", type: "uint8" }, { name: "holdSeconds", type: "uint32" }, { name: "tiltOn", type: "bool" }, { name: "tiltCountGroup", type: "bytes32" }, { name: "tiltLatchGroup", type: "bytes32" }, { name: "tiltMultX10", type: "uint16" }, { name: "tiltCooldown", type: "uint32" }, { name: "quoteToken", type: "address" }, { name: "partner", type: "address" }] }] }],
    functionName: "rulesOf",
    args: [M2.safe as Hex],
    blockNumber: rc.blockNumber,
  })) as { tiltOn: boolean; tiltCooldown: number; tiltMultX10: number };
  return { maxPerBuyUsdt0: "2", tiltOn: r.tiltOn, tiltAfter: 4, tiltCooldownHours: Number(r.tiltCooldown) / 3600, tiltMultX10: Number(r.tiltMultX10) };
}

export interface ParityRow {
  step: string;
  tx: string;
  at: number;
  actual: "allowed" | "refused";
  actualCode: number | null;
  replayed: string;
  replayedCode: number | null;
  match: boolean;
}

export async function parity() {
  const safe = M2.safe;
  const params = await parityParams();
  const events: NormalizedEvent[] = [];
  const expect = new Map<string, { step: string; actual: "allowed" | "refused"; code: number | null }>();
  // executed buys: every step whose transactions swapped USDT0 from the Safe
  for (const step of ["swap", "tilt", "hold"]) {
    for (const h of hashes(step)) {
      const evs = await normalizeTx(h as Hex, safe);
      if (!evs.some((e) => e.eventType === "SWAP")) continue;
      events.push(...evs);
      expect.set(`xlayer:${h.toLowerCase()}`, { step, actual: "allowed", code: null });
    }
  }
  // recorded refusals: the attempted buy at the time of the Refused event, with the amount the run recorded
  for (const [step, code] of [["refuse", 1], ["paused", 5]] as const) {
    const h = hashes(step)[0];
    const rc = await xclient.getTransactionReceipt({ hash: h });
    const at = await blockTime(rc.blockNumber);
    const raw = M2.steps[step].amount;
    events.push({
      id: `xlayer:${h.toLowerCase()}:0`,
      walletAddress: safe.toLowerCase(),
      chain: "xlayer",
      txHash: h,
      blockNumber: Number(rc.blockNumber),
      blockTimestamp: at,
      eventIndex: 0,
      eventType: "SWAP",
      status: "success",
      direction: "self",
      assetOut: { assetId: `xlayer:${USDT0}`, symbol: "USDT0", decimals: 6, rawAmount: raw, normalizedAmount: String(Number(raw) / 1e6), valuationStatus: "unpriced" },
      assetIn: { assetId: "xlayer:0xe538905cf8410324e03a5a23c1c177a474d59b2b", symbol: "OKB", decimals: 18, rawAmount: null, normalizedAmount: "0", valuationStatus: "unpriced" },
      protocolName: "Uniswap V3 SwapRouter02",
      rawReference: `xlayer:receipt:${h} (recordRefusal; attempted buy from deployments/m2-demo-xlayer-196.json steps.${step})`,
      decoderName: "parity",
      decoderVersion: "1",
      confidence: "high",
      classificationStatus: "classified",
      metadata: { recordedRefusal: true },
    });
    expect.set(`xlayer:${h.toLowerCase()}`, { step, actual: "refused", code });
  }
  const r = replay(events, params, "xlayer");
  const rows: ParityRow[] = r.trace
    .filter((t) => t.txHash && expect.has(`xlayer:${t.txHash.toLowerCase()}`))
    .map((t) => {
      const x = expect.get(`xlayer:${t.txHash!.toLowerCase()}`)!;
      return { step: x.step, tx: t.txHash!, at: t.at, actual: x.actual, actualCode: x.code, replayed: t.decision, replayedCode: t.code, match: t.decision === x.actual && t.code === x.code };
    });
  return { params, rows, allMatch: rows.length > 0 && rows.every((x) => x.match), trace: r.trace };
}
