// Shared domain view models and platform-limit handling. Terms follow doc/overview.md (Glossary).
// This package deliberately depends on neither viem nor ethers: consumers bring the chain client, and the batching rule lives here once.

// — Chain and settlement token (doc/overview.md, Deployment and environment) —
export const CHAIN_ID = 44005;
export const CHAIN_NAME = "QDay Aevum Testnet";
export const DEFAULT_RPC_URL = "https://rpc-test.qday.info";
export const EXPLORER_URL = "https://explorer-test.qday.info";
export const TUSD8_ADDRESS = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const TUSD8_DECIMALS = 6;

/** Block range per eth_getLogs call (platform limit; queries are paged). */
export const GETLOGS_BLOCK_BATCH = 1000;

// — Badges and freshness (doc/overview.md, Front end and References) —
/** Timeline badge for an instant: each badge means the money is handled differently. */
export type BadgeKind = "FINAL" | "PROVISIONAL" | "STALE";
/** Watchtower classes; the repo still uses the old name (FRESH_FINAL) and the demo shows it as is. */
export type FreshnessKind = "UNKNOWN" | "STALE" | "FRESH_PENDING" | "FRESH_FINAL";

/** Demo amounts (sized to the faucet's 5 tUSD8 per address; in base units). */
export const DEMO = {
  distributionPerUnit: 100_000n, // 0.10 tUSD8
  callPerUnit: 250_000n, // 0.25 tUSD8 (25% of the commitment)
  transferPrice: 600_000n, // 0.60 tUSD8
} as const;

// — Roles (doc/overview.md, Participants) —
/** The auditor needs no sign-in and holds no key. */
export type RoleName = "gp" | "registrar" | "lp-a" | "lp-b" | "relayer";
export const ROLES: readonly RoleName[] = ["gp", "registrar", "lp-a", "lp-b", "relayer"];

// — Projection view models —

/** View model of an entry (commitment and locator only; register contents stay off chain). */
export interface ProjectionEntryView {
  tokenId: bigint;
  holder: string;
  effectiveAt: bigint; // Unix seconds, strictly increasing
  supersededAt: bigint | null;
  contentCommitment: string;
  prevCommitment: string;
  locator: string;
  version: bigint; // binding version; the first entry is 1
}

/** View model of an open settlement gap. */
export interface GapView {
  tokenId: bigint;
  expectedHolder: string;
  snapshotHash: string;
  openedAt: bigint;
  deadline: bigint;
}

/** Distribution, keyed by (tokenId, instant). */
export interface DistributionView {
  tokenId: bigint;
  instant: bigint; // record date, Unix seconds
  amountPerUnit: bigint;
  claimedBy: string | null;
}

/** Capital call: payment reads holderAsOf(callInstant). */
export interface CallView {
  callInstant: bigint;
  amountPerUnit: bigint;
}

// — EIP-3009 (tUSD8, domain "tUSD8" version 2; there is no official bundler or paymaster,
//    so an unprivileged relayer pays gas for collections and payments) —

export interface ReceiveAuthorizationPayload {
  from: `0x${string}`;
  to: `0x${string}`;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: `0x${string}`;
}

export interface SignedAuthorization extends ReceiveAuthorizationPayload {
  v: number;
  r: `0x${string}`;
  s: `0x${string}`;
}

// — Paged getLogs: the platform limit is handled once, here —

/**
 * Fetches logs in GETLOGS_BLOCK_BATCH-sized ranges and concatenates the results.
 * The consumer supplies fetchBatch (viem or ethers getLogs); this package is client-agnostic.
 */
export async function getLogsPaged(
  fetchBatch: (fromBlock: bigint, toBlock: bigint) => Promise<readonly unknown[]>,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<unknown[]> {
  const size = BigInt(GETLOGS_BLOCK_BATCH);
  const out: unknown[] = [];
  for (let from = fromBlock; from <= toBlock; from += size) {
    const to = from + size - 1n > toBlock ? toBlock : from + size - 1n;
    out.push(...(await fetchBatch(from, to)));
  }
  return out;
}

export const RECEIVE_WITH_AUTHORIZATION_TYPES = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;
