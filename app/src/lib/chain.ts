import { createPublicClient, createWalletClient, custom, defineChain, http, isAddress, type Address, type EIP1193Provider } from "viem";
import { CHAIN_ID, CHAIN_NAME, DEFAULT_RPC_URL, EXPLORER_URL } from "@fund/shared";

/** Network profile, chosen at build time by VITE_CHAIN_ID. Aevum (44005, tUSD8) is
 *  the default; Sepolia (11155111) runs the same contracts with PYUSD, which has the
 *  same EIP-3009 interface and 6 decimals. Transactions are sent as legacy. */
const PROFILES = {
  44005: {
    chainId: CHAIN_ID, name: CHAIN_NAME, native: "tQDAY", rpc: DEFAULT_RPC_URL, explorer: EXPLORER_URL,
    tokenSymbol: "tUSD8", tokenDomain: { name: "tUSD8", version: "2" },
  },
  11155111: {
    chainId: 11155111, name: "Sepolia", native: "ETH", rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia.etherscan.io", tokenSymbol: "PYUSD", tokenDomain: { name: "PayPal USD", version: "1" },
  },
} as const;

const selected = Number(import.meta.env.VITE_CHAIN_ID || CHAIN_ID) as keyof typeof PROFILES;
export const NETWORK = PROFILES[selected] ?? PROFILES[44005];

export const aevum = defineChain({
  id: NETWORK.chainId,
  name: NETWORK.name,
  nativeCurrency: { name: NETWORK.native, symbol: NETWORK.native, decimals: 18 },
  rpcUrls: { default: { http: [NETWORK.rpc] } },
});

export const publicClient = createPublicClient({
  chain: aevum,
  transport: http((import.meta.env.VITE_RPC_URL as string | undefined) || NETWORK.rpc),
});


export function requiredAddress(value: unknown, label: string): Address {
  if (typeof value !== "string" || !isAddress(value)) {
    throw new Error(`Configure the ${label} address first.`);
  }
  return value;
}

export function readFundAddress() {
  return requiredAddress(import.meta.env.VITE_FUND_UNIT_ADDRESS, "FundUnit");
}

export function readSettlementAddress() {
  return requiredAddress(import.meta.env.VITE_FUND_SETTLEMENT_ADDRESS, "FundSettlement");
}

export function readTreasuryAddress() {
  return requiredAddress(import.meta.env.VITE_AS_OF_TREASURY_ADDRESS, "AsOfTreasury");
}

export async function connectWallet() {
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
