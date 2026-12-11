// Deploy the fund contracts and record the evidence in deployments/<chainId>/.
//
//   pnpm build:contracts && pnpm run deploy
//
// (`pnpm deploy` is a built-in pnpm command; use `pnpm run deploy`.)
//
// Order: RegistrarAttestation -> FundUnit (bound to the predicted settlement
// address) -> FundSettlement -> AsOfTreasury. The GP key deploys and becomes
// the fund manager; the REGISTRAR key is the only settlement authority.
// Settlement token: tUSD8 on Aevum (44005), PYUSD on Sepolia (11155111) as a
// rehearsal stand-in (same EIP-3009 surface, 6 decimals), or a MockTUSD8 that
// is deployed and minted to the GP on a local anvil chain (31337).
import { execSync } from "node:child_process";
import { encodeAbiParameters, formatEther, getContractAddress, keccak256, parseAbiParameters, stringToHex, type Address } from "viem";
import {
  CHAIN_ID, EXPLORER_URL, NATIVE_SYMBOL, NETWORK_NAME, RPC_URL, USE_MOCK_TOKEN, addressUrl, artifact, client, deploy, nextNonce, role, settlementTokenAddress, txUrl, write,
  writeDeployFile, writeEnv,
} from "./lib/chain.js";

const SETTLEMENT_PERIOD = 2n * 24n * 60n * 60n; // 2 days: latest allowed gap deadline
const MAX_FUTURE_OFFSET = 5n * 60n; // effectiveAt may be at most 5 min ahead of the block
const PROFILE_ID = keccak256(stringToHex("QDay fund attestation v1"));

async function main(): Promise<void> {
  const gp = role("GP");
  const registrar = role("REGISTRAR");
  const chainId = await client.getChainId();
  if (chainId !== CHAIN_ID) throw new Error(`RPC ${RPC_URL} is chain ${chainId}, expected ${CHAIN_ID}`);
  const balance = await client.getBalance({ address: gp.address });
  console.log(`[deploy] ${NETWORK_NAME} (${chainId})  deployer (GP) ${gp.address}  ${formatEther(balance)} ${NATIVE_SYMBOL}`);
  if (balance === 0n) throw new Error(`GP has no ${NATIVE_SYMBOL} for gas. Fund the GP address, then retry.`);

  const hashes: Record<string, string> = {};
  let currency = settlementTokenAddress();
  if (USE_MOCK_TOKEN) {
    const mock = await deploy(gp, artifact("MockTUSD8"));
    await write(gp, mock.address, artifact("MockTUSD8").abi, "mint", [gp.address, 5_000_000n]);
    currency = mock.address;
    hashes.MockTUSD8 = mock.hash;
    writeEnv({ SETTLEMENT_TOKEN_ADDRESS: currency });
    console.log(`[deploy] local chain: MockTUSD8 ${currency} (5 tUSD8 minted to GP)`);
  }

  if (!currency) throw new Error("No settlement token for this chain; set SETTLEMENT_TOKEN_ADDRESS.");
  const verifier = await deploy(gp, artifact("RegistrarAttestation"), [PROFILE_ID, registrar.address]);
  hashes.RegistrarAttestation = verifier.hash;
  console.log(`[deploy] RegistrarAttestation ${verifier.address}`);

  // FundUnit needs the settlement address before it exists: it is the next-but-one deployment.
  const unitNonce = BigInt(await nextNonce(gp.address));
  const predictedSettlement = getContractAddress({ from: gp.address, nonce: unitNonce + 1n });
  const registerId = keccak256(
    encodeAbiParameters(parseAbiParameters("uint256, address, address, address"), [BigInt(CHAIN_ID), gp.address, registrar.address, predictedSettlement]),
  );

  const unit = await deploy(gp, artifact("FundUnit"), [registerId, predictedSettlement, gp.address, MAX_FUTURE_OFFSET]);
  hashes.FundUnit = unit.hash;
  console.log(`[deploy] FundUnit ${unit.address}`);

  const settlement = await deploy(gp, artifact("FundSettlement"), [unit.address, verifier.address, SETTLEMENT_PERIOD, registrar.address]);
  hashes.FundSettlement = settlement.hash;
  if (settlement.address.toLowerCase() !== predictedSettlement.toLowerCase()) {
    throw new Error(`settlement landed at ${settlement.address}, FundUnit expects ${predictedSettlement}; redeploy`);
  }
  console.log(`[deploy] FundSettlement ${settlement.address}`);

  const treasury = await deploy(gp, artifact("AsOfTreasury"), [gp.address, currency, unit.address, settlement.address]);
  hashes.AsOfTreasury = treasury.hash;
  console.log(`[deploy] AsOfTreasury ${treasury.address}`);

  const commit = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  const deployedAt = new Date().toISOString();
  const addresses = {
    chainId: CHAIN_ID,
    deployedAt,
    commit,
    rpc: RPC_URL,
    explorer: EXPLORER_URL,
    deployer: gp.address,
    contracts: {
      FundUnit: unit.address,
      FundSettlement: settlement.address,
      AsOfTreasury: treasury.address,
      RegistrarAttestation: verifier.address,
      WatchtowerFreshnessLayer: null,
    },
    settlementToken: currency,
    registerId,
    roles: {
      fundManager: gp.address,
      settlementAuthority: registrar.address,
    },
    profile: {
      verificationProfileId: PROFILE_ID,
      settlementPeriodSeconds: Number(SETTLEMENT_PERIOD),
      maxFutureOffsetSeconds: Number(MAX_FUTURE_OFFSET),
    },
    deployTransactions: hashes,
    note: CHAIN_ID === 44005
      ? "The Aevum explorer cannot verify contract sources yet; this file, commit.txt and tx-hashes.md are the deployment evidence. WatchtowerFreshnessLayer is a roadmap item and is not deployed."
      : "Sources are verified on Sourcify (scripts/verify-sourcify.sh); this file, commit.txt and tx-hashes.md are the deployment evidence. WatchtowerFreshnessLayer is a roadmap item and is not deployed.",
  };
  writeDeployFile("addresses.json", JSON.stringify(addresses, null, 2) + "\n");
  writeDeployFile("commit.txt", `${commit}\n`);
  writeEnv({
    FUND_UNIT_ADDRESS: unit.address,
    FUND_SETTLEMENT_ADDRESS: settlement.address,
    AS_OF_TREASURY_ADDRESS: treasury.address,
    VITE_FUND_UNIT_ADDRESS: unit.address,
    VITE_FUND_SETTLEMENT_ADDRESS: settlement.address,
    VITE_AS_OF_TREASURY_ADDRESS: treasury.address,
    VITE_CHAIN_ID: String(CHAIN_ID),
  });

  console.log("\n[deploy] done. Evidence written to deployments/%d/ and addresses to .env", CHAIN_ID);
  for (const [name, hash] of Object.entries(hashes)) console.log(`  ${name.padEnd(22)} ${txUrl(hash)}`);
  console.log(`  explorer: ${addressUrl(treasury.address)}`);
}

main().catch((err) => {
  console.error(`[deploy] failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
