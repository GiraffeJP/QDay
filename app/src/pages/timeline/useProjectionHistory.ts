import { useEffect, useState } from "react";
import { abis } from "@fund/contracts-ts";
import { zeroHash, type Abi, type Address, type Hex } from "viem";
import type { BadgeKind, GapView, ProjectionEntryView } from "@fund/shared";
import { publicClient, readFundAddress, readSettlementAddress } from "../../lib/chain";

interface RegisterEntry {
  holder: Address;
  effectiveAt: bigint;
  supersededAt: bigint;
  recordCommitment: Hex;
  previousCommitment: Hex;
  registryReference: Hex;
  version: bigint;
}

interface OpenSettlement {
  expectedHolder: Address;
  snapshotHash: Hex;
  openedAt: bigint;
  deadline: bigint;
}

interface Snapshot {
  entries: ProjectionEntryView[];
  chainTime: bigint;
  gap: GapView | null;
}

async function readSnapshot(tokenId: bigint): Promise<Snapshot> {
  const unitAddress = readFundAddress();
  const settlementAddress = readSettlementAddress();

  const block = await publicClient.getBlock();
  const blockNumber = block.number;
  const [entryCount, gapId] = await Promise.all([
    publicClient.readContract({
      address: unitAddress, abi: abis.FundUnit as Abi, functionName: "entryCount", args: [tokenId], blockNumber,
    }),
    publicClient.readContract({
      address: settlementAddress, abi: abis.FundSettlement as Abi, functionName: "openGapOf", args: [tokenId], blockNumber,
    }),
  ]);
  const count = entryCount as bigint;
  const openGap = gapId === zeroHash ? null : await publicClient.readContract({
    address: settlementAddress, abi: abis.FundSettlement as Abi, functionName: "settlement", args: [gapId], blockNumber,
  }) as OpenSettlement;

  const entries: ProjectionEntryView[] = [];
  const first = count > 19n ? count - 19n : 1n;
  for (let version = first; version <= count; version += 1n) {
    const entry = await publicClient.readContract({
      address: unitAddress, abi: abis.FundUnit as Abi, functionName: "entryAt", args: [tokenId, version], blockNumber,
    }) as RegisterEntry;
    entries.push({
      tokenId,
      holder: entry.holder,
      effectiveAt: entry.effectiveAt,
      supersededAt: entry.supersededAt || null,
      contentCommitment: entry.recordCommitment,
      prevCommitment: entry.previousCommitment,
      locator: entry.registryReference,
      version: entry.version,
    });
  }

  return {
    entries,
    chainTime: block.timestamp,
    gap: openGap && {
      tokenId,
      expectedHolder: openGap.expectedHolder,
      snapshotHash: openGap.snapshotHash,
      openedAt: openGap.openedAt,
      deadline: openGap.deadline,
    },
  };
}

export function classifyEntry(entry: ProjectionEntryView): BadgeKind {
  return entry.supersededAt === null ? "PROVISIONAL" : "FINAL";
}

export function useProjectionHistory(tokenId: bigint) {
  const [state, setState] = useState<{
    tokenId: bigint;
    snapshot: Snapshot | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refresh() {
      try {
        const snapshot = await readSnapshot(tokenId);
        if (active) setState({ tokenId, snapshot, error: null });
      } catch (error) {
        if (active) setState({ tokenId, snapshot: null, error: error instanceof Error ? error.message : String(error) });
      } finally {
        if (active) timer = setTimeout(() => void refresh(), 12_000);
      }
    }

    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tokenId]);

  const current = state?.tokenId === tokenId ? state : null;
  return { snapshot: current?.snapshot, error: current?.error, loading: current === null };
}
