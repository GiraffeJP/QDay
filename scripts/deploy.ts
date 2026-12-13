// Deployment: after pre-flight checks, deploy the four contracts in order and write the addresses to deployments/44005/.
// The explorer cannot verify contract source yet, so addresses.json and commit.txt are the deployment evidence.
//
// Transactions are sent directly with viem (artifacts come from `pnpm build:contracts`). `forge script`
// stalls in its own JSON-RPC transport on some networks; contracts/script/Deploy.s.sol
// is kept as the Foundry version of the same deployment sequence.
//
// Usage: pnpm gen:accounts → faucet → pnpm run deploy
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient, createWalletClient, defineChain, encodeAbiParameters, getContractAddress, http,
  keccak256, parseGwei, toHex, type Abi, type Address, type Hash, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, CHAIN_NAME, DEFAULT_RPC_URL, EXPLORER_URL } from "@fund/shared";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");
const ENV_PATH = join(ROOT, ".env");
const CONTRACTS = join(ROOT, "contracts");
const EVIDENCE_DIR = join(ROOT, "deployments", String(CHAIN_ID));
const ADDRESSES_PATH = join(EVIDENCE_DIR, "addresses.json");
const COMMIT_PATH = join(EVIDENCE_DIR, "commit.txt");

/** Profile parameters, the same as in contracts/script/Deploy.s.sol. */
const MAX_FUTURE_OFFSET = 300n; // 5 minutes
const SETTLEMENT_PERIOD = 172_800n; // 2 days
const PROFILE = keccak256(toHex("QDay fund attestation v1"));

interface Artifact {
  abi: Abi;
  bytecode: { object: Hex };
}

function fail(message: string): never {
  console.error(`[deploy] ${message}`);
  process.exit(1);
}

function parseEnv(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (match) map.set(match[1], match[2].trim());
  }
  return map;
}

function setEnvLine(lines: string[], key: string, value: string): void {
  const prefix = `${key}=`;
  const index = lines.findIndex((line) => line.startsWith(prefix));
  if (index >= 0) lines[index] = prefix + value;
  else lines.push(prefix + value);
}

async function main(): Promise<void> {
  if (!existsSync(ENV_PATH)) fail(".env not found; run pnpm gen:accounts first");
  const envText = await readFile(ENV_PATH, "utf8");
  const env = parseEnv(envText);
  for (const key of ["GP_KEY", "REGISTRAR_KEY", "TUSD8_ADDRESS"] as const) {
    if (!env.get(key)) fail(`.env is missing ${key}; run pnpm gen:accounts first`);
  }

  const rpcUrl = env.get("RPC_URL") || DEFAULT_RPC_URL;
  const chain = defineChain({
    id: CHAIN_ID,
    name: CHAIN_NAME,
    nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
  const transport = http(rpcUrl);
  const publicClient = createPublicClient({ chain, transport });
  if ((await publicClient.getChainId()) !== CHAIN_ID) fail(`the RPC reports a chain id other than ${CHAIN_ID}`);

  const manager = privateKeyToAccount(env.get("GP_KEY") as Hex);
  const registrar = privateKeyToAccount(env.get("REGISTRAR_KEY") as Hex);
  const managerWallet = createWalletClient({ chain, transport, account: manager });
  const registrarWallet = createWalletClient({ chain, transport, account: registrar });

  const gasBalance = await publicClient.getBalance({ address: manager.address });
  const registrarBalance = await publicClient.getBalance({ address: registrar.address });
  if (gasBalance === 0n) {
    fail(`GP ${manager.address} has no tQDAY. Claim it from the Discord faucet and retry (1 tQDAY per address).`);
  }
  if (registrarBalance === 0n) {
    fail(`REGISTRAR ${registrar.address} has no tQDAY. Run pnpm fund:wallets to check.`);
  }

  const artifacts = await Promise.all(
    ["RegistrarAttestation", "FundUnit", "FundSettlement", "AsOfTreasury"].map((name) => loadArtifact(name)),
  );
  const [verifierArtifact, unitArtifact, settlementArtifact, treasuryArtifact] = artifacts;

  const nonce = await publicClient.getTransactionCount({ address: manager.address, blockTag: "pending" });
  const registerId = keccak256(encodeAbiParameters(
    [{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint256" }],
    [BigInt(CHAIN_ID), manager.address, registrar.address, BigInt(nonce)],
  ));
  const predictedSettlement = getContractAddress({ from: manager.address, nonce: BigInt(nonce) + 2n });

  const gasPrice = await publicClient.getGasPrice();
  const deployments: { contractName: string; address: Address; txHash: Hash; blockNumber: string }[] = [];

  async function deploy(
    label: string,
    wallet: typeof managerWallet,
    artifact: Artifact,
    args: readonly unknown[],
  ): Promise<Address> {
    const hash = await wallet.deployContract({
      abi: artifact.abi,
      bytecode: artifact.bytecode.object,
      args,
      chain,
      gasPrice,
      type: "legacy",
      account: wallet.account,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success" || !receipt.contractAddress) throw new Error(`${label} deploy failed: ${hash}`);
    console.log(`  ${label.padEnd(22)} ${receipt.contractAddress}  ${hash}`);
    deployments.push({
      contractName: label,
      address: receipt.contractAddress,
      txHash: hash,
      blockNumber: receipt.blockNumber.toString(),
    });
    return receipt.contractAddress;
  }

  console.log(`[deploy] registerId ${registerId}`);
  const verifier = await deploy("RegistrarAttestation", managerWallet, verifierArtifact, [PROFILE, registrar.address]);
  const unit = await deploy("FundUnit", managerWallet, unitArtifact, [
    registerId, predictedSettlement, manager.address, MAX_FUTURE_OFFSET,
  ]);
  const settlement = await deploy("FundSettlement", managerWallet, settlementArtifact, [
    unit, verifier, SETTLEMENT_PERIOD, registrar.address,
  ]);
  if (settlement.toLowerCase() !== predictedSettlement.toLowerCase()) {
    fail(`settlement address does not match the prediction: ${settlement} != ${predictedSettlement}`);
  }
  const treasury = await deploy("AsOfTreasury", managerWallet, treasuryArtifact, [
    manager.address, env.get("TUSD8_ADDRESS"), unit, settlement,
  ]);

  const [onchainRegisterId, onchainPeriod, onchainHorizon] = await Promise.all([
    publicClient.readContract({ address: unit, abi: unitArtifact.abi, functionName: "registerId" }) as Promise<Hash>,
    publicClient.readContract({ address: settlement, abi: settlementArtifact.abi, functionName: "settlementPeriod" }) as Promise<bigint>,
    publicClient.readContract({ address: unit, abi: unitArtifact.abi, functionName: "maxFutureOffset" }) as Promise<bigint>,
  ]);

  const commit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout?.trim() ?? "";
  const evidence = {
    chainId: CHAIN_ID,
    deployedAt: new Date().toISOString(),
    commit,
    note: "The explorer cannot verify contract source yet, so this file is committed as deployment evidence. Written by pnpm run deploy.",
    contracts: {
      RegistrarAttestation: verifier,
      FundUnit: unit,
      FundSettlement: settlement,
      AsOfTreasury: treasury,
      WatchtowerFreshnessLayer: null,
    },
    registerId: onchainRegisterId,
    profile: {
      settlementPeriod: onchainPeriod.toString(),
      horizon: onchainHorizon.toString(),
    },
    transactions: deployments,
  };
  await writeFile(ADDRESSES_PATH, JSON.stringify(evidence, null, 2) + "\n");
  await writeFile(COMMIT_PATH, commit + "\n");

  const lines = envText.split("\n");
  setEnvLine(lines, "FUND_UNIT_ADDRESS", unit);
  setEnvLine(lines, "FUND_SETTLEMENT_ADDRESS", settlement);
  setEnvLine(lines, "AS_OF_TREASURY_ADDRESS", treasury);
  setEnvLine(lines, "VITE_FUND_UNIT_ADDRESS", unit);
  setEnvLine(lines, "VITE_FUND_SETTLEMENT_ADDRESS", settlement);
  setEnvLine(lines, "VITE_AS_OF_TREASURY_ADDRESS", treasury);
  await writeFile(ENV_PATH, lines.join("\n"));

  console.log(`\n[deploy] wrote ${ADDRESSES_PATH}`);
  console.log(`[deploy] registerId ${onchainRegisterId}`);
  console.log(`[deploy] explorer ${EXPLORER_URL}/address/${unit}`);
  console.log("[deploy] next: pnpm seed");
}

async function loadArtifact(name: string): Promise<Artifact> {
  const path = join(CONTRACTS, "out", `${name}.sol`, `${name}.json`);
  if (!existsSync(path)) {
    const build = spawnSync("forge", ["build"], { cwd: CONTRACTS, stdio: "inherit" });
    if (build.status !== 0) fail("forge build failed; run pnpm build:contracts first");
  }
  const artifact = JSON.parse(await readFile(path, "utf8")) as { abi: Abi; bytecode?: { object?: Hex } };
  const object = artifact.bytecode?.object;
  if (!object || object === "0x") fail(`${name} artifact has no bytecode; run pnpm build:contracts first`);
  return { abi: artifact.abi, bytecode: { object } };
}

void main();
