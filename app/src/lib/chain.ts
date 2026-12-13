import { createPublicClient, createWalletClient, custom, defineChain, http, isAddress, type Address, type EIP1193Provider } from "viem";
import { CHAIN_ID, CHAIN_NAME, DEFAULT_RPC_URL } from "@fund/shared";
import { actor, demoAddresses, dryRun, read as demoRead, write as demoWrite } from "./demo";

/** Click-through demo: no RPC, no signing. Enabled by `VITE_DEMO_MODE=1` (pnpm demo:app). */
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "1";

/** QDay Aevum testnet (chain ID 44005). HTTPS RPC only; transactions are sent as legacy type. */
export const aevum = defineChain({
  id: CHAIN_ID,
  name: CHAIN_NAME,
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [DEFAULT_RPC_URL] } },
});

const liveClient = createPublicClient({
  chain: aevum,
  transport: http((import.meta.env.VITE_RPC_URL as string | undefined) || DEFAULT_RPC_URL),
});

/** The demo's fake node: implements only the calls the four screens use; state lives in memory. */
const demoClient = {
  readContract: async ({ functionName, args }: { functionName: string; args?: readonly unknown[] }) =>
    demoRead(functionName, args ?? []),
  simulateContract: async (request: { functionName: string; args?: readonly unknown[] }) => {
    dryRun(() => demoWrite(request.functionName, request.args ?? []));
    return { request };
  },
  writeContract: async (request: { functionName: string; args?: readonly unknown[] }) =>
    demoWrite(request.functionName, request.args ?? []),
  waitForTransactionReceipt: async ({ hash }: { hash: string }) => ({
    status: "success", transactionHash: hash, blockNumber: 1n, gasUsed: 21_000n,
  }),
  getBlock: async () => ({ number: 1n, timestamp: BigInt(Math.floor(Date.now() / 1000)) }),
  getBlockNumber: async () => 1n,
  getGasPrice: async () => 1_000_000_000n,
};

export const publicClient = (DEMO_MODE ? demoClient : liveClient) as unknown as typeof liveClient;

export function requiredAddress(value: unknown, label: string): Address {
  if (typeof value !== "string" || !isAddress(value)) {
    throw new Error(`Configure the ${label} address first.`);
  }
  return value;
}

export function readFundAddress() {
  return DEMO_MODE ? demoAddresses.fundUnit : requiredAddress(import.meta.env.VITE_FUND_UNIT_ADDRESS, "FundUnit");
}

export function readSettlementAddress() {
  return DEMO_MODE ? demoAddresses.settlement : requiredAddress(import.meta.env.VITE_FUND_SETTLEMENT_ADDRESS, "FundSettlement");
}

export function readTreasuryAddress() {
  return DEMO_MODE ? demoAddresses.treasury : requiredAddress(import.meta.env.VITE_AS_OF_TREASURY_ADDRESS, "AsOfTreasury");
}

function demoWallet(address: Address) {
  // r (32) + s (32) + v (27), so viem's parseSignature accepts it.
  const signature = `0x${"11".repeat(32)}${"22".repeat(32)}1b`;
  // Start from a real client and replace only the signing and sending methods, so the types match viem's parameters.
  const base = createWalletClient({
    chain: aevum,
    transport: custom({ request: async () => null } as unknown as EIP1193Provider),
  });
  return Object.assign(base, {
    account: { address, type: "json-rpc" as const },
    requestAddresses: async () => [address],
    getChainId: async () => CHAIN_ID,
    writeContract: async (request: { functionName: string; args?: readonly unknown[] }) =>
      demoWrite(request.functionName, request.args ?? []),
    signTypedData: async () => signature,
    signMessage: async () => signature,
  });
}

export async function connectWallet() {
  if (DEMO_MODE) {
    const address = actor() as Address;
    return { account: address, wallet: demoWallet(address) };
  }
  const provider = (window as Window & { ethereum?: EIP1193Provider }).ethereum;
  if (!provider) throw new Error("Open this page with an EIP-1193 wallet.");
  const wallet = createWalletClient({ chain: aevum, transport: custom(provider) });
  const [account] = await wallet.requestAddresses();
  if (!account) throw new Error("The wallet did not return an account.");
  if (await wallet.getChainId() !== aevum.id) {
    throw new Error(`Switch the wallet to ${aevum.name} (chain ${aevum.id}).`);
  }
  return { account, wallet };
}
