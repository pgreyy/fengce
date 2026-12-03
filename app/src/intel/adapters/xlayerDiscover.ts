// X Layer discovery (browser): which transactions did this address send? It reuses the search behind the app's
// activity view (fengce/chainActivity.ts): a Safe's nonce, or an EOA's transaction count, is probed at past blocks to
// find the block of each transaction. No indexer is used, so transfers other people sent to the address are not found.
import type { Address, Hex } from "viem";
import { executionBlocks, txForNonce } from "../../fengce/chainActivity";
import { blockAtTime, isSafe, xclient } from "./xlayer";

export interface Discovery {
  kind: "safe" | "eoa";
  fromBlock: string;
  head: string;
  hashes: Hex[];
  capped: boolean;
}

export async function discoverXLayer(address: Address, fromTs: number, cap: number, onStep?: (s: string) => void): Promise<Discovery> {
  onStep?.("Finding the first block of the window");
  const [fromBlock, head, safe] = await Promise.all([blockAtTime(fromTs), xclient.getBlockNumber(), isSafe(address)]);
  onStep?.(safe ? "Searching the Safe's executed transactions" : "Searching transactions this address sent");
  const countAt = safe ? undefined : (b: bigint) => xclient.getTransactionCount({ address, blockNumber: b }).then(BigInt);
  const found = await executionBlocks(address, head, cap, countAt, `intel:${address.toLowerCase()}`, fromBlock);
  const hashes: Hex[] = [];
  for (const { nonce, block } of found) {
    if (block < fromBlock) continue;
    if (safe) {
      const h = await txForNonce(address, block, nonce);
      if (h) hashes.push(h);
    } else {
      const b = await xclient.getBlock({ blockNumber: block, includeTransactions: true });
      const t = b.transactions.find((x) => typeof x !== "string" && x.from.toLowerCase() === address.toLowerCase() && BigInt(x.nonce) === nonce);
      if (t && typeof t !== "string") hashes.push(t.hash);
    }
    if (hashes.length % 10 === 0) onStep?.(`Found ${hashes.length} of ${found.length} transactions`);
  }
  return { kind: safe ? "safe" : "eoa", fromBlock: fromBlock.toString(), head: head.toString(), hashes: [...new Set(hashes)], capped: found.length >= cap };
}
