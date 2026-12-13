// Demo scenario driver: runs the steps in the order of doc/overview.md (Demo content),
// prints each step's tx hash and explorer link, and writes them to deployments/44005/tx-hashes.md.
// The UI is for the recording; this script is for acceptance and reproduction, and both produce the same set of transactions.
// Usage: pnpm demo (after pnpm run deploy and pnpm seed, with every role funded from the faucet)
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, defineChain, http, keccak256,
  parseSignature, toHex,
  type Abi, type Address, type Hash, type WalletClient,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { abis } from "@fund/contracts-ts";
import {
  CHAIN_ID, CHAIN_NAME, DEFAULT_RPC_URL, DEMO, EXPLORER_URL, RECEIVE_WITH_AUTHORIZATION_TYPES,
} from "@fund/shared";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");
const ENV_PATH = join(ROOT, ".env");
const TX_HASHES_PATH = join(ROOT, "deployments", String(CHAIN_ID), "tx-hashes.md");
const TOKEN_ID = 1n;
const GAP_LIFETIME = 3600n;

interface Step {
  index: number;
  label: string;
  action: string;
  hash?: Hash;
  note?: string;
}

function fail(message: string): never {
  console.error(`[demo] ${message}`);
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
  if (!existsSync(ENV_PATH)) fail(".env not found; run pnpm run deploy and pnpm seed first");
  const env = parseEnv(await readFile(ENV_PATH, "utf8"));
  for (const key of [
    "GP_KEY", "REGISTRAR_KEY", "LP_A_KEY", "LP_B_KEY", "RELAYER_KEY",
    "FUND_UNIT_ADDRESS", "FUND_SETTLEMENT_ADDRESS", "AS_OF_TREASURY_ADDRESS",
  ] as const) {
    if (!env.get(key)) fail(`.env is missing ${key}; run pnpm gen:accounts and pnpm run deploy first`);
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

  const accounts = {
    gp: privateKeyToAccount(env.get("GP_KEY") as `0x${string}`),
    registrar: privateKeyToAccount(env.get("REGISTRAR_KEY") as `0x${string}`),
    seller: privateKeyToAccount(env.get("LP_A_KEY") as `0x${string}`),
    buyer: privateKeyToAccount(env.get("LP_B_KEY") as `0x${string}`),
    relayer: privateKeyToAccount(env.get("RELAYER_KEY") as `0x${string}`),
  };
  const walletFor = (account: PrivateKeyAccount) => createWalletClient({ chain, transport, account });
  const wallets = {
    gp: walletFor(accounts.gp),
    registrar: walletFor(accounts.registrar),
    seller: walletFor(accounts.seller),
    buyer: walletFor(accounts.buyer),
    relayer: walletFor(accounts.relayer),
  };

  const unit = env.get("FUND_UNIT_ADDRESS") as Address;
  const settlement = env.get("FUND_SETTLEMENT_ADDRESS") as Address;
  const treasury = env.get("AS_OF_TREASURY_ADDRESS") as Address;
  const token = await publicClient.readContract({
    address: treasury, abi: abis.AsOfTreasury as Abi, functionName: "token",
  }) as Address;

  const unitContract = { address: unit, abi: abis.FundUnit as Abi } as const;
  const settlementContract = { address: settlement, abi: abis.FundSettlement as Abi } as const;
  const treasuryContract = { address: treasury, abi: abis.AsOfTreasury as Abi } as const;

  async function write(
    label: string,
    role: keyof typeof accounts,
    contract: { address: Address; abi: Abi },
    functionName: string,
    args: readonly unknown[],
  ): Promise<Hash> {
    const account = accounts[role];
    const request = { ...contract, functionName, args, account } as const;
    await publicClient.simulateContract(request);
    const gasPrice = await publicClient.getGasPrice();
    const hash = await wallets[role].writeContract({ ...request, chain, gasPrice, type: "legacy" });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${label} reverted: ${hash}`);
    console.log(`  ${label.padEnd(28)} ${hash}`);
    return hash;
  }

  async function sign(account: PrivateKeyAccount, binding: Hash): Promise<`0x${string}`> {
    return account.signMessage({ message: { raw: binding } });
  }

  async function authorize(
    from: PrivateKeyAccount,
    to: Address,
    value: bigint,
    nonce: Hash,
  ): Promise<{ validAfter: bigint; validBefore: bigint; nonce: Hash; v: number; r: Hash; s: Hash }> {
    const block = await publicClient.getBlock();
    const validAfter = block.timestamp - 1n;
    const validBefore = block.timestamp + 600n;
    const signature = await from.signTypedData({
      domain: { name: "tUSD8", version: "2", chainId: CHAIN_ID, verifyingContract: token },
      types: RECEIVE_WITH_AUTHORIZATION_TYPES,
      primaryType: "ReceiveWithAuthorization",
      message: { from: from.address, to, value, validAfter, validBefore, nonce },
    });
    const { yParity, r, s } = parseSignature(signature);
    return { validAfter, validBefore, nonce, v: yParity + 27, r, s };
  }

  const steps: Step[] = [];
  const record = (index: number, label: string, action: string, hash?: Hash, note?: string) => {
    steps.push({ index, label, action, hash, note });
  };

  const first = await publicClient.readContract({
    ...unitContract, functionName: "entryAt", args: [TOKEN_ID, 1n],
  }) as { effectiveAt: bigint; holder: Address; recordCommitment: Hash };
  if (first.effectiveAt === 0n) fail("token #1 has no register entry; run pnpm seed first");

  // Every instant is relative to the first entry, lies in the past and strictly increases.
  const recordDate = first.effectiveAt + 60n;
  const callInstant = first.effectiveAt + 120n;
  const admissionEffectiveAt = first.effectiveAt + 240n;
  const heartbeatEffectiveAt = first.effectiveAt + 300n;

  console.log(`[demo] register starts at ${first.effectiveAt} (holder ${first.holder})`);
  console.log(`[demo] record date ${recordDate}, call instant ${callInstant}, admission instant ${admissionEffectiveAt}\n`);

  const balance = async (address: Address) => (await publicClient.readContract({
    address: token,
    abi: [{ name: "balanceOf", type: "function", stateMutability: "view", inputs: [{ name: "", type: "address" }], outputs: [{ name: "", type: "uint256" }] }] as const,
    functionName: "balanceOf",
    args: [address],
  })) as bigint;
  const [gpBalance, sellerBalance] = await Promise.all([balance(accounts.gp.address), balance(accounts.seller.address)]);
  if (gpBalance < DEMO.distributionPerUnit || sellerBalance < DEMO.callPerUnit) {
    fail(
      `not enough tUSD8: GP ${gpBalance}/${DEMO.distributionPerUnit}, LP-A ${sellerBalance}/${DEMO.callPerUnit}; `
      + "claim 5 tUSD8 for each from the Discord faucet first (once per address)",
    );
  }

  console.log("[demo] 1/8 transfer: ownerOf changes at once, the projection does not");
  if ((await publicClient.readContract({ ...unitContract, functionName: "ownerOf", args: [TOKEN_ID] })) !== accounts.seller.address) {
    fail("token #1 is not owned by LP-A; the seeded state has changed, so redeploy and run pnpm seed again");
  }
  record(1, "Transfer", "A → B (ownerOf changes at once, the projection does not)",
    await write("transfer A→B", "seller", unitContract, "transferFrom",
      [accounts.seller.address, accounts.buyer.address, TOKEN_ID]));

  console.log("[demo] 2/8 distribute: money goes into the (tokenId, recordDate) pool");
  record(2, "Distribute", "Into the (tokenId, recordDate) pool",
    await write("declare distribution", "gp", treasuryContract, "declareDistribution", [
      TOKEN_ID,
      recordDate,
      DEMO.distributionPerUnit,
      await authorize(accounts.gp, treasury, DEMO.distributionPerUnit, toHex(crypto.getRandomValues(new Uint8Array(32)))),
    ]));

  console.log("[demo] 3/8 B's claim is refused: the money stays in the pool");
  let refusal = "";
  try {
    await publicClient.simulateContract({
      ...treasuryContract, functionName: "claimDistribution", args: [TOKEN_ID, recordDate], account: accounts.buyer,
    });
    fail("B's claim was not refused; the scenario does not hold");
  } catch (error) {
    refusal = revertReason(error);
    console.log(`  revert  ${refusal}`);
    record(3, "Refused", "B's claim reverts", undefined, refusal);
  }

  console.log("[demo] 4/8 register ratifies: E2 lands on chain, the gap closes");
  const gap = keccak256(toHex(`transfer:${TOKEN_ID}:${admissionEffectiveAt}`));
  const registryReference = keccak256(toHex(`registry:${TOKEN_ID}:${admissionEffectiveAt}`));
  const recordCommitment = keccak256(toHex(`accepted:${TOKEN_ID}:${admissionEffectiveAt}`));
  const deadline = BigInt((await publicClient.getBlock()).timestamp) + GAP_LIFETIME;

  record(4, "Open gap", "registrar beginSettlement", await write("begin settlement", "registrar", settlementContract, "beginSettlement", [
    TOKEN_ID, gap, accounts.buyer.address, first.recordCommitment, deadline,
  ]));

  const admissionBinding = await publicClient.readContract({
    ...settlementContract,
    functionName: "admissionBinding",
    args: [gap, recordCommitment, registryReference, admissionEffectiveAt],
  }) as Hash;
  const admissionProof = await sign(accounts.registrar, admissionBinding);
  record(5, "Ratify", "relayer finalizeSettlement (E2; the instants become final)",
    await write("finalize settlement", "relayer", settlementContract, "finalizeSettlement",
      [gap, recordCommitment, registryReference, admissionEffectiveAt, admissionProof]));

  const [finalRecordDate, finalCallInstant, finalAdmission] = await Promise.all([
    publicClient.readContract({ ...unitContract, functionName: "isFinalAsOf", args: [TOKEN_ID, recordDate] }),
    publicClient.readContract({ ...unitContract, functionName: "isFinalAsOf", args: [TOKEN_ID, callInstant] }),
    publicClient.readContract({ ...unitContract, functionName: "isFinalAsOf", args: [TOKEN_ID, admissionEffectiveAt] }),
  ]);
  if (!finalRecordDate || !finalCallInstant || finalAdmission) {
    fail(`unexpected finality: recordDate=${finalRecordDate} callInstant=${finalCallInstant} admission=${finalAdmission}`);
  }

  console.log("[demo] 5/8 A claims the distribution");
  record(6, "Claim", "A claims the 0.10 distribution", await write("claim distribution", "seller", treasuryContract, "claimDistribution",
    [TOKEN_ID, recordDate]));

  console.log("[demo] 6/8 capital call: charged to holderAsOf(callInstant)");
  record(7, "Declare call", "GP declareCapitalCall", await write("declare capital call", "gp", treasuryContract, "declareCapitalCall",
    [callInstant, DEMO.callPerUnit]));
  const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const callNonce = await publicClient.readContract({
    ...treasuryContract, functionName: "capitalCallNonce", args: [TOKEN_ID, callInstant, accounts.seller.address, salt],
  }) as Hash;
  const callAuthorization = await authorize(accounts.seller, treasury, DEMO.callPerUnit, callNonce);
  record(8, "Pay call", "A authorises, the relayer submits (0.25)", await write("pay capital call", "relayer", treasuryContract, "payCapitalCall",
    [TOKEN_ID, callInstant, accounts.seller.address, salt, callAuthorization]));

  console.log("[demo] 7/8 heartbeat: an entry with the same holder and a later effectiveAt");
  const holder = await publicClient.readContract({
    ...unitContract, functionName: "holderAsOf", args: [TOKEN_ID, admissionEffectiveAt],
  }) as Address;
  const current = await publicClient.readContract({
    ...unitContract, functionName: "currentEntry", args: [TOKEN_ID],
  }) as { recordCommitment: Hash };
  const heartbeatGap = keccak256(toHex(`heartbeat:${TOKEN_ID}:${heartbeatEffectiveAt}`));
  const heartbeatCommitment = keccak256(toHex(`heartbeat:${TOKEN_ID}:${heartbeatEffectiveAt}`));
  const heartbeatReference = keccak256(toHex(`registry:${TOKEN_ID}:${heartbeatEffectiveAt}`));
  const heartbeatDeadline = BigInt((await publicClient.getBlock()).timestamp) + GAP_LIFETIME;
  await write("begin heartbeat", "registrar", settlementContract, "beginSettlement", [
    TOKEN_ID, heartbeatGap, holder, current.recordCommitment, heartbeatDeadline,
  ]);
  const heartbeatBinding = await publicClient.readContract({
    ...settlementContract,
    functionName: "admissionBinding",
    args: [heartbeatGap, heartbeatCommitment, heartbeatReference, heartbeatEffectiveAt],
  }) as Hash;
  record(9, "Heartbeat", "E3 confirming entry", await write("finalize heartbeat", "relayer", settlementContract, "finalizeSettlement", [
    heartbeatGap, heartbeatCommitment, heartbeatReference, heartbeatEffectiveAt, await sign(accounts.registrar, heartbeatBinding),
  ]));

  console.log("[demo] 8/8 comparison: holderAsOf versus ownerOf");
  const view = { ...unitContract } as const;
  const [holderAtRecord, owner, finalAfterHeartbeat] = await Promise.all([
    publicClient.readContract({ ...view, functionName: "holderAsOf", args: [TOKEN_ID, recordDate] }) as Promise<Address>,
    publicClient.readContract({ ...view, functionName: "ownerOf", args: [TOKEN_ID] }) as Promise<Address>,
    publicClient.readContract({ ...view, functionName: "isFinalAsOf", args: [TOKEN_ID, heartbeatEffectiveAt] }),
  ]);
  const comparison = [
    `holderAsOf(${recordDate}) = ${holderAtRecord}   ← who the distribution and the call belong to`,
    `ownerOf(#${TOKEN_ID})          = ${owner}   ← ownership alone would charge the wrong partner`,
    `isFinalAsOf(${heartbeatEffectiveAt}) = ${finalAfterHeartbeat}   ← still provisional after the heartbeat instant`,
  ];
  comparison.forEach((line) => console.log(`  ${line}`));

  const [gpAfter, sellerAfter] = await Promise.all([balance(accounts.gp.address), balance(accounts.seller.address)]);
  const summary = [
    `GP tUSD8   ${gpBalance} → ${gpAfter}`,
    `LP-A tUSD8 ${sellerBalance} → ${sellerAfter}`,
  ];
  summary.forEach((line) => console.log(`  ${line}`));

  await writeFile(TX_HASHES_PATH, renderMarkdown(steps, comparison, refusal, gpAfter, sellerAfter));
  console.log(`\n[demo] wrote ${TX_HASHES_PATH}`);
}

/** Surface the custom error name (for example `NotFinal`): the demo shows the rule, not a generic message. */
function revertReason(error: unknown): string {
  if (error instanceof BaseError) {
    const reverted = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError && reverted.data?.errorName) {
      return reverted.data.errorName;
    }
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

function renderMarkdown(
  steps: Step[],
  comparison: string[],
  refusal: string,
  gpAfter: bigint,
  sellerAfter: bigint,
): string {
  const link = (hash: Hash) => `[${hash.slice(0, 10)}…](${EXPLORER_URL}/tx/${hash})`;
  const rows = steps
    .sort((a, b) => a.index - b.index)
    .map((step) => {
      const action = step.hash || !step.note ? step.action : `${step.action} (${step.note})`;
      return `| ${step.index} | ${step.label} | ${action} | ${step.hash ?? "—"} | ${step.hash ? link(step.hash) : "—"} |`;
    })
    .join("\n");

  return `# Key transactions (chain ID ${CHAIN_ID})

The explorer's contract verification is not available yet; this file, \`addresses.json\` and \`commit.txt\` are the deployment evidence.
Written step by step by \`pnpm demo\` while it runs the demo scenario; it matches the README.
Explorer: <${EXPLORER_URL}>

| # | Step | Action | tx hash | Explorer link |
| - | --- | --- | --- | --- |
${rows}

## Read-only checks

\`\`\`text
${comparison.join("\n")}
B's claim refused with: ${refusal}
LP-A closing tUSD8: ${sellerAfter} (base units, 6 decimals)
GP closing tUSD8: ${gpAfter}
\`\`\`

## Out of scope for this file

- The two receipts for the distribution and the call compare \`holderAsOf\` with \`ownerOf\`; they are read-only queries and have no tx hash
- The \`STALE\` freshness classification (watchtower) is not implemented yet and is not shown
`;
}

void main();
