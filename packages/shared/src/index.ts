// 領域視圖模型與平台限制的共用處理。詞彙對齊 doc/overview.md〈名詞〉。
// 本包刻意不依賴 viem／ethers：鏈端細節由各消費端接，分段規則只寫一次在這裡。

// — 鏈與結算幣（doc/overview.md〈部署與環境〉）—
export const CHAIN_ID = 44005;
export const CHAIN_NAME = "QDay Aevum Testnet";
export const DEFAULT_RPC_URL = "https://rpc-test.qday.info";
export const EXPLORER_URL = "https://explorer-test.qday.info";
export const TUSD8_ADDRESS = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const TUSD8_DECIMALS = 6;

/** eth_getLogs 每次上限（平台限制，分段查詢自行處理）。 */
export const GETLOGS_BLOCK_BATCH = 1000;

// — 徽章與新鮮度（doc/overview.md〈前端〉〈參考〉）—
/** Timeline 的時點徽章：徽章對應錢的不同處置。 */
export type BadgeKind = "FINAL" | "PROVISIONAL" | "STALE";
/** watchtower 分類；repo 目前仍是舊名（FRESH_FINAL），demo 按現名顯示。 */
export type FreshnessKind = "UNKNOWN" | "STALE" | "FRESH_PENDING" | "FRESH_FINAL";

/** demo 定額（配合 faucet 每址 5 tUSD8 上限，單位為最小精度）。 */
export const DEMO = {
  distributionPerUnit: 100_000n, // 0.10 tUSD8
  callPerUnit: 250_000n, // 0.25 tUSD8（承諾額的 25%）
  transferPrice: 600_000n, // 0.60 tUSD8
} as const;

// — 角色（doc/overview.md〈參與者〉）—
/** 稽核者免登入，不佔 key。 */
export type RoleName = "gp" | "registrar" | "lp-a" | "lp-b" | "relayer";
export const ROLES: readonly RoleName[] = ["gp", "registrar", "lp-a", "lp-b", "relayer"];

// — 投影視圖模型 —

/** entry 的視圖模型（只攜帶承諾與定位，名冊內容不上鏈）。 */
export interface ProjectionEntryView {
  tokenId: bigint;
  holder: string;
  effectiveAt: bigint; // Unix 秒，嚴格遞增
  supersededAt: bigint | null;
  contentCommitment: string;
  prevCommitment: string;
  locator: string;
  version: bigint; // binding 版號；第一筆為 1
}

/** 在途 gap 的視圖模型。 */
export interface GapView {
  tokenId: bigint;
  expectedHolder: string;
  snapshotHash: string;
  openedAt: bigint;
  deadline: bigint;
}

/** 分配：以 (tokenId, instant) 為鍵。 */
export interface DistributionView {
  tokenId: bigint;
  instant: bigint; // record date，Unix 秒
  amountPerUnit: bigint;
  claimedBy: string | null;
}

/** 出資 call：繳款讀 holderAsOf(callInstant)。 */
export interface CallView {
  callInstant: bigint;
  amountPerUnit: bigint;
}

// — EIP-3009（tUSD8，domain「tUSD8」版本 2；官方無 bundler／paymaster，
//    收款與付款由無特權 relayer 代付 gas）—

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

// — 分段 getLogs：平台限制的處理只寫一次 —

/**
 * 依 GETLOGS_BLOCK_BATCH 分段取 log，串接全部結果。
 * fetchBatch 由消費端提供（viem／ethers 的 getLogs），本包不綁鏈端。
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
