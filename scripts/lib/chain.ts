// Shared plumbing for deploy.ts and scenario.ts: env loading, role accounts,
// and a transaction sender hardened for the Aevum testnet RPC.
//
// Aevum constraints handled here (see doc/architecture.md, "Known constraints"):
// - HTTPS RPC only; transactions are sent as legacy (type 0).
// - eth_getTransactionCount and eth_gasPrice can hang on the public RPC, so
//   both are bounded by a timeout, with a local nonce ledger and a fixed gas
//   price as fallbacks.
// - Receipts can lag; every wait is bounded and retried.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BaseError, ContractFunctionRevertedError, createPublicClient, defineChain, encodeDeployData,
  encodeFunctionData, http, parseGwei, type Abi, type Address, type Hex, type TransactionReceipt,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, "..", "..");
export const ENV_PATH = process.env.ENV_FILE || join(ROOT, ".env");

/** Load .env into process.env without overriding values already set. */
export function loadEnv(): void {
  if (!existsSync(ENV_PATH)) return;
  for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim();
  }
}

/** Set or replace KEY=value lines in .env (keys stay out of git: .env is ignored). */
export function writeEnv(values: Record<string, string>): void {
  const lines = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8").split("\n") : [];
  for (const [key, value] of Object.entries(values)) {
    const idx = lines.findIndex((l) => l.startsWith(`${key}=`));
    if (idx >= 0) lines[idx] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
    process.env[key] = value;
  }
  writeFileSync(ENV_PATH, lines.join("\n"));
}

loadEnv();

/** Known networks. Aevum is the submission chain; Sepolia is a rehearsal chain
 *  where PYUSD (also EIP-3009, 6 decimals) stands in for tUSD8. */
const NETWORKS: Record<number, { name: string; rpc: string; explorer: string; native: string; token?: string }> = {
  44005: {
    name: "QDay Aevum Testnet", rpc: "https://rpc-test.qday.info", explorer: "https://explorer-test.qday.info",
    native: "tQDAY", token: "0x456569838f1d43009A91ebA4263147Afd7233483",
  },
  11155111: {
    name: "Sepolia", rpc: "https://ethereum-sepolia-rpc.publicnode.com", explorer: "https://sepolia.etherscan.io",
    native: "ETH", token: "0xCaC524BcA292aaade2DF8A05cC58F0a65B1B3bB9",
  },
  31337: { name: "local anvil", rpc: "http://127.0.0.1:8545", explorer: "http://localhost", native: "ETH" },
};

export const CHAIN_ID = Number(process.env.CHAIN_ID || 44005);
const network = NETWORKS[CHAIN_ID] ?? { name: `chain-${CHAIN_ID}`, rpc: "", explorer: "", native: "ETH" };
export const NETWORK_NAME = network.name;
export const NATIVE_SYMBOL = network.native;
export const RPC_URL = process.env.RPC_URL || network.rpc;
export const EXPLORER_URL = process.env.EXPLORER_URL || network.explorer;
export const IS_TESTNET = CHAIN_ID === 44005;
/** Deploy a MockTUSD8 instead of using a real token (local chains only, or USE_MOCK_TOKEN=1). */
export const USE_MOCK_TOKEN = process.env.USE_MOCK_TOKEN === "1" || CHAIN_ID === 31337;
/** Settlement token: SETTLEMENT_TOKEN_ADDRESS, else TUSD8_ADDRESS on Aevum, else the network default. */
export function settlementTokenAddress(): Address | undefined {
  const explicit = process.env.SETTLEMENT_TOKEN_ADDRESS;
  if (explicit) return explicit as Address;
  if (IS_TESTNET && process.env.TUSD8_ADDRESS) return process.env.TUSD8_ADDRESS as Address;
  if (USE_MOCK_TOKEN) return process.env.TUSD8_ADDRESS as Address | undefined;
  return network.token as Address | undefined;
}
export const DEPLOY_DIR = join(ROOT, "deployments", String(CHAIN_ID));
const FALLBACK_GAS_PRICE = parseGwei(process.env.GAS_PRICE_GWEI || "2");

export const chain = defineChain({
  id: CHAIN_ID,
  name: NETWORK_NAME,
  nativeCurrency: { name: NATIVE_SYMBOL, symbol: NATIVE_SYMBOL, decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

export const client = createPublicClient({
  chain,
  transport: http(RPC_URL, { timeout: 20_000, retryCount: 3, retryDelay: 1_000 }),
});

export const ROLE_NAMES = ["GP", "REGISTRAR", "LP_A", "LP_B", "RELAYER"] as const;
export type Role = (typeof ROLE_NAMES)[number];

export function role(name: Role): PrivateKeyAccount {
  const key = process.env[`${name}_KEY`];
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error(`.env is missing ${name}_KEY; run \`pnpm gen:accounts\` first.`);
  }
  return privateKeyToAccount(key as Hex);
}

export function requireAddress(name: string): Address {
  const value = process.env[name];
  if (!value || !/^0x[0-9a-fA-F]{40}$/.test(value)) throw new Error(`.env is missing ${name}; run \`pnpm deploy\` first.`);
  return value as Address;
}

export const txUrl = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const addressUrl = (address: string) => `${EXPLORER_URL}/address/${address}`;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms)),
  ]);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- nonce ledger -----------------------------------------------------------
// The RPC's eth_getTransactionCount can hang. We ask it first (bounded), and
// fall back to a per-chain ledger of nonces this tooling has used.
const LEDGER_PATH = join(ROOT, `.nonces.${CHAIN_ID}.json`);
const ledger: Record<string, number> = existsSync(LEDGER_PATH) ? JSON.parse(readFileSync(LEDGER_PATH, "utf8")) : {};

/** Next nonce for `address`: the RPC's pending count (bounded) or the local ledger, whichever is higher. */
export async function nextNonce(address: Address): Promise<number> {
  const key = address.toLowerCase();
  let remote: number | undefined;
  try {
    remote = await withTimeout(client.getTransactionCount({ address, blockTag: "pending" }), 8_000);
  } catch {
    remote = undefined;
  }
  const local = ledger[key] ?? 0;
  return Math.max(remote ?? 0, local);
}

function recordNonce(address: Address, used: number): void {
  ledger[address.toLowerCase()] = used + 1;
  writeFileSync(LEDGER_PATH, JSON.stringify(ledger, null, 2));
}

let cachedGasPrice: bigint | undefined;
async function gasPrice(): Promise<bigint> {
  if (cachedGasPrice) return cachedGasPrice;
  try {
    const quoted = await withTimeout(client.getGasPrice(), 8_000);
    cachedGasPrice = quoted > FALLBACK_GAS_PRICE ? quoted : FALLBACK_GAS_PRICE;
  } catch {
    cachedGasPrice = FALLBACK_GAS_PRICE;
  }
  return cachedGasPrice;
}

// --- sending ----------------------------------------------------------------
export interface Sent {
  hash: Hex;
  receipt: TransactionReceipt;
}

/** Sign and send a legacy transaction, then wait (bounded) for a successful receipt. */
export async function sendTx(
  from: PrivateKeyAccount,
  tx: { to?: Address; data?: Hex; value?: bigint },
): Promise<Sent> {
  const nonce = await nextNonce(from.address);
  const price = await gasPrice();
  const estimate = await client.estimateGas({ account: from.address, to: tx.to, data: tx.data, value: tx.value });
  const gas = (estimate * 13n) / 10n + 10_000n;
  const signed = await from.signTransaction({
    chainId: CHAIN_ID, type: "legacy", nonce, gas, gasPrice: price, to: tx.to ?? null, data: tx.data, value: tx.value ?? 0n,
  });
  const hash = await client.sendRawTransaction({ serializedTransaction: signed });
  recordNonce(from.address, nonce);
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 180_000, pollingInterval: 2_000, retryCount: 10 });
  if (receipt.status !== "success") throw new Error(`transaction reverted: ${txUrl(hash)}`);
  return { hash, receipt };
}

export async function write(
  from: PrivateKeyAccount, address: Address, abi: Abi, functionName: string, args: readonly unknown[] = [],
): Promise<Sent> {
  // Simulate first so a revert surfaces with its decoded reason instead of a bare failure.
  await client.simulateContract({ account: from.address, address, abi, functionName, args });
  return sendTx(from, { to: address, data: encodeFunctionData({ abi, functionName, args }) });
}

export async function deploy(from: PrivateKeyAccount, artifact: Artifact, args: readonly unknown[] = []): Promise<Sent & { address: Address }> {
  const data = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args });
  const sent = await sendTx(from, { data });
  if (!sent.receipt.contractAddress) throw new Error(`no contract address in ${sent.hash}`);
  return { ...sent, address: sent.receipt.contractAddress };
}

/** eth_call as `from`; returns the decoded revert error name, or null if the call would succeed. */
export async function revertReason(
  from: Address, address: Address, abi: Abi, functionName: string, args: readonly unknown[] = [],
): Promise<string | null> {
  try {
    await client.simulateContract({ account: from, address, abi, functionName, args });
    return null;
  } catch (err) {
    if (err instanceof BaseError) {
      const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError);
      if (reverted instanceof ContractFunctionRevertedError) {
        return reverted.data?.errorName ?? reverted.reason ?? reverted.shortMessage;
      }
      return err.shortMessage;
    }
    return String(err);
  }
}

export async function latestTimestamp(): Promise<bigint> {
  return (await client.getBlock({ blockTag: "latest" })).timestamp;
}

/** Wait until the chain's latest block timestamp is at least `t` (bounded). */
// Load-balanced public RPCs can answer from a node one or two blocks behind, so on a
// public chain the returned instant trails the newest block by a margin. It is still >= t.
const TIME_MARGIN = CHAIN_ID === 31337 ? 0n : 30n;

export async function waitForChainTime(t: bigint, maxMs = 180_000): Promise<bigint> {
  const start = Date.now();
  for (;;) {
    const now = await latestTimestamp();
    if (now >= t + TIME_MARGIN) return now - TIME_MARGIN;
    if (Date.now() - start > maxMs) throw new Error(`chain time did not reach ${t} (at ${now}); is the chain producing blocks?`);
    await sleep(2_000);
  }
}

// --- artifacts --------------------------------------------------------------
export interface Artifact {
  abi: Abi;
  bytecode: Hex;
}

export function artifact(file: string, name = file): Artifact {
  const path = join(ROOT, "contracts", "out", `${file}.sol`, `${name}.json`);
  if (!existsSync(path)) throw new Error(`missing ${path}; run \`pnpm build:contracts\` first.`);
  const json = JSON.parse(readFileSync(path, "utf8"));
  return { abi: json.abi as Abi, bytecode: json.bytecode.object as Hex };
}

export function writeDeployFile(name: string, content: string): void {
  mkdirSync(DEPLOY_DIR, { recursive: true });
  writeFileSync(join(DEPLOY_DIR, name), content);
}
