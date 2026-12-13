// Seed the demo scenario (doc/overview.md, Scenario setup).
// Tokens #1–#4 are issued to LP-A, and the administrator submits the first register entry (binding version 1).
// Transactions are sent directly with viem; contracts/script/Seed.s.sol is the Foundry version of the same seeding sequence.
// Usage: pnpm seed (after pnpm run deploy has written the addresses)
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient, createWalletClient, defineChain, encodeAbiParameters, http, keccak256,
  type Abi, type Address, type Hash, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { abis } from "@fund/contracts-ts";
import { CHAIN_ID, CHAIN_NAME, DEFAULT_RPC_URL } from "@fund/shared";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");
const ENV_PATH = join(ROOT, ".env");
const TOKEN_IDS = [1n, 2n, 3n, 4n];
/** The first entry lies in the past, so distribution and call instants can be later than it and still earlier than now. */
const REGISTER_AGE = 600n;

function fail(message: string): never {
  console.error(`[seed] ${message}`);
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

async function main(): Promise<void> {
  if (!existsSync(ENV_PATH)) fail(".env not found; run pnpm run deploy first");
  const env = parseEnv(await readFile(ENV_PATH, "utf8"));
  for (const key of ["GP_KEY", "REGISTRAR_KEY", "LP_A_KEY", "FUND_UNIT_ADDRESS", "FUND_SETTLEMENT_ADDRESS"] as const) {
    if (!env.get(key)) fail(`.env is missing ${key}; run pnpm run deploy first`);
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
  const holder = privateKeyToAccount(env.get("LP_A_KEY") as Hex).address;
  const managerWallet = createWalletClient({ chain, transport, account: manager });
  const registrarWallet = createWalletClient({ chain, transport, account: registrar });

  const unit = env.get("FUND_UNIT_ADDRESS") as Address;
  const settlement = env.get("FUND_SETTLEMENT_ADDRESS") as Address;
  const unitAbi = abis.FundUnit as Abi;
  const settlementAbi = abis.FundSettlement as Abi;

  const [gasBalance, registrarBalance] = await Promise.all([
    publicClient.getBalance({ address: manager.address }),
    publicClient.getBalance({ address: registrar.address }),
  ]);
  if (gasBalance === 0n || registrarBalance === 0n) {
    fail("GP or REGISTRAR has no tQDAY; claim it from the Discord faucet and retry.");
  }

  const block = await publicClient.getBlock();
  const effectiveAt = block.timestamp - REGISTER_AGE;
  const registerId = await publicClient.readContract({ address: unit, abi: unitAbi, functionName: "registerId" }) as Hash;
  const gasPrice = await publicClient.getGasPrice();

  async function send(
    wallet: typeof managerWallet,
    address: Address,
    abi: Abi,
    functionName: string,
    args: readonly unknown[],
  ): Promise<Hash> {
    const request = { address, abi, functionName, args, account: wallet.account } as const;
    await publicClient.simulateContract(request);
    const hash = await wallet.writeContract({ ...request, chain, gasPrice, type: "legacy" });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
    return hash;
  }

  console.log(`[seed] registerId ${registerId}`);
  for (const tokenId of TOKEN_IDS) {
    const count = await publicClient.readContract({
      address: unit, abi: unitAbi, functionName: "entryCount", args: [tokenId],
    }) as bigint;
    if (count !== 0n) {
      console.log(`  #${tokenId} already has ${count} entries, skipping`);
      continue;
    }

    let owner: Address | null = null;
    try {
      owner = await publicClient.readContract({
        address: unit, abi: unitAbi, functionName: "ownerOf", args: [tokenId],
      }) as Address;
    } catch {
      owner = null;
    }
    if (owner === null) {
      const minted = await send(managerWallet, unit, unitAbi, "mint", [holder, tokenId]);
      console.log(`  #${tokenId} mint  ${minted}`);
    } else if (owner.toLowerCase() !== holder.toLowerCase()) {
      fail(`#${tokenId} is owned by ${owner}, not LP-A ${holder}`);
    }

    const referenceId = keccak256(encodeAbiParameters(
      [{ type: "bytes32" }, { type: "uint256" }],
      [registerId, tokenId],
    ));
    const commitment = keccak256(encodeAbiParameters(
      [{ type: "bytes32" }, { type: "address" }, { type: "uint64" }],
      [referenceId, holder, effectiveAt],
    ));
    const binding = await publicClient.readContract({
      address: settlement,
      abi: settlementAbi,
      functionName: "initializationBinding",
      args: [tokenId, commitment, referenceId, holder, effectiveAt],
    }) as Hash;
    const signature = await registrar.signMessage({ message: { raw: binding } });
    const initialized = await send(registrarWallet, settlement, settlementAbi, "initializeRegister",
      [tokenId, commitment, referenceId, holder, effectiveAt, signature]);
    console.log(`  #${tokenId} initializeRegister  ${initialized}`);
  }

  console.log("\n[seed] register state");
  for (const tokenId of TOKEN_IDS) {
    const [owner, count] = await Promise.all([
      publicClient.readContract({ address: unit, abi: unitAbi, functionName: "ownerOf", args: [tokenId] }) as Promise<Address>,
      publicClient.readContract({ address: unit, abi: unitAbi, functionName: "entryCount", args: [tokenId] }) as Promise<bigint>,
    ]);
    const entry = count === 0n
      ? null
      : await publicClient.readContract({
        address: unit, abi: unitAbi, functionName: "entryAt", args: [tokenId, 1n],
      }) as { holder: Address; effectiveAt: bigint };
    const register = entry ? `holder ${entry.holder} since ${entry.effectiveAt}` : "no entry";
    console.log(`  #${tokenId}  owner ${owner}  entries ${count}  ${register}`);
  }
  console.log("[seed] next: pnpm demo, or pnpm --filter @fund/app dev");
}

void main();
