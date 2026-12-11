// End-to-end demo driver: runs the doc/overview.md story on chain and writes
// every transaction hash and explorer link to deployments/<chainId>/tx-hashes.md.
//
//   pnpm run deploy && pnpm demo
//
// Settlement token: tUSD8 on Aevum; PYUSD on Sepolia rehearsals; a mock locally.
// Amounts below are in the token's 6-decimal units.
//
// Story (token #N, seller LP-A, buyer LP-B):
//   0. GP funds the other roles (gas, plus settlement tokens for LP-A)
//   1. Issue #N to LP-A; the registrar admits the first register entry (E1)
//   2. LP-A transfers #N to LP-B: ownerOf moves at once, the projection does not
//   3. Permission matrix: only the registrar may open a settlement gap
//   4. Registrar opens the gap for A -> B
//   5. GP declares a distribution (record date) and a capital call (call instant)
//   6. Claims are refused while the instants are provisional
//   7. Registrar attests E2 (A -> B); an unprivileged relayer finalizes it
//   8. LP-A, the confirmed holder at the record date, claims the distribution
//   9. Capital call is collected from LP-A via an EIP-3009 authorization the
//      relayer submits (gasless for LP-A); charging LP-B (ownerOf) is refused
//  10. Heartbeat E3 confirms LP-B; receipts re-read unchanged
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  encodeAbiParameters, formatUnits, hashDomain, keccak256, parseAbiParameters, parseEther, parseSignature, stringToHex,
  type Abi, type Address, type Hex,
} from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import {
  CHAIN_ID, DEPLOY_DIR, IS_TESTNET, NATIVE_SYMBOL, NETWORK_NAME, artifact, client, latestTimestamp, requireAddress, revertReason, role,
  sendTx, settlementTokenAddress, txUrl, waitForChainTime, write, writeDeployFile,
} from "./lib/chain.js";

const DISTRIBUTION = 100_000n; // 0.10 per unit
const CAPITAL_CALL = 250_000n; // 0.25 per unit (25% of commitment)
// Native gas sent from the GP to the transacting roles (GAS_TOPUP_ETH; LPs get half).
const TOPUP = parseEther(process.env.GAS_TOPUP_ETH || "0.08");
const GAS_TOPUP = { REGISTRAR: TOPUP, LP_A: TOPUP / 2n, LP_B: TOPUP / 2n, RELAYER: TOPUP };
const LP_A_CASH = 500_000n; // 0.50 so LP-A can meet the call

const unitAbi = artifact("FundUnit").abi;
const settlementAbi = artifact("FundSettlement").abi;
const treasuryAbi = artifact("AsOfTreasury").abi;
const tokenAbi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "version", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "DOMAIN_SEPARATOR", stateMutability: "view", inputs: [], outputs: [{ type: "bytes32" }] },
] as const satisfies Abi;

interface Row {
  step: string;
  actor: string;
  action: string;
  result: string;
  hash?: Hex;
}
const rows: Row[] = [];
const facts: Record<string, string> = {};

function log(row: Row): void {
  rows.push(row);
  const link = row.hash ? `  ${txUrl(row.hash)}` : "";
  console.log(`[${row.step}] ${row.actor}: ${row.action} -> ${row.result}${link}`);
}

let SYMBOL = "tUSD8";
const usd = (v: bigint) => `${formatUnits(v, 6)} ${SYMBOL}`;

async function main(): Promise<void> {
  const gp = role("GP"), registrar = role("REGISTRAR"), lpA = role("LP_A"), lpB = role("LP_B"), relayer = role("RELAYER");
  const unit = requireAddress("FUND_UNIT_ADDRESS");
  const settlement = requireAddress("FUND_SETTLEMENT_ADDRESS");
  const treasury = requireAddress("AS_OF_TREASURY_ADDRESS");
  const currency = settlementTokenAddress();
  if (!currency) throw new Error("No settlement token for this chain; set SETTLEMENT_TOKEN_ADDRESS.");
  SYMBOL = await client.readContract({ address: currency, abi: tokenAbi, functionName: "symbol" }).catch(() => "tUSD8");
  domain = await tokenDomain(currency);
  console.log(`[scenario] ${NETWORK_NAME}: settlement token ${SYMBOL} ${currency}, EIP-712 domain "${domain.name}" v${domain.version}`);
  const read = <T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) =>
    client.readContract({ address, abi, functionName, args }) as Promise<T>;
  const balance = (who: Address) => read<bigint>(currency, tokenAbi, "balanceOf", [who]);
  const registerId = await read<Hex>(unit, unitAbi, "registerId");

  // 0. Fund roles -------------------------------------------------------------
  const accounts: Record<keyof typeof GAS_TOPUP, PrivateKeyAccount> = { REGISTRAR: registrar, LP_A: lpA, LP_B: lpB, RELAYER: relayer };
  for (const [name, amount] of Object.entries(GAS_TOPUP) as [keyof typeof GAS_TOPUP, bigint][]) {
    const who = accounts[name];
    if ((await client.getBalance({ address: who.address })) >= amount / 2n) continue;
    const sent = await sendTx(gp, { to: who.address, value: amount });
    log({ step: "0", actor: "GP", action: `gas top-up to ${name}`, result: `${formatUnits(amount, 18)} ${NATIVE_SYMBOL}`, hash: sent.hash });
  }
  if ((await balance(lpA.address)) < CAPITAL_CALL) {
    const sent = await write(gp, currency, tokenAbi, "transfer", [lpA.address, LP_A_CASH]);
    log({ step: "0", actor: "GP", action: `${SYMBOL} to LP-A for the capital call`, result: usd(LP_A_CASH), hash: sent.hash });
  }
  const startA = await balance(lpA.address), startB = await balance(lpB.address), startGp = await balance(gp.address);

  // 1. Issue a fresh unit and admit the first register entry -------------------
  let tokenId = 1n;
  // First unit id that has not been minted, so the demo can be re-run on one deployment.
  while (await read<Address>(unit, unitAbi, "ownerOf", [tokenId]).then(() => true, () => false)) tokenId++;
  facts.tokenId = String(tokenId);
  let sent = await write(gp, unit, unitAbi, "mint", [lpA.address, tokenId]);
  log({ step: "1", actor: "GP", action: `mint unit #${tokenId} to LP-A`, result: "ownerOf = LP-A", hash: sent.hash });

  const t0 = await latestTimestamp();
  const reference0 = keccak256(stringToHex(`register://${registerId}/unit/${tokenId}/entry/1`));
  const c0 = commitment(registerId, tokenId, lpA.address, t0, "E1 issue");
  const initBinding = await read<Hex>(settlement, settlementAbi, "initializationBinding", [tokenId, c0, reference0, lpA.address, t0]);
  sent = await write(registrar, settlement, settlementAbi, "initializeRegister", [
    tokenId, c0, reference0, lpA.address, t0, await attest(registrar, initBinding),
  ]);
  facts.t0 = String(t0);
  log({ step: "1", actor: "Registrar", action: `initializeRegister E1 (LP-A, effectiveAt ${t0})`, result: "first entry admitted", hash: sent.hash });

  // 2. Transfer: the tradeable position moves, the register does not ----------
  sent = await write(lpA, unit, unitAbi, "transferFrom", [lpA.address, lpB.address, tokenId]);
  const ownerNow = await read<Address>(unit, unitAbi, "ownerOf", [tokenId]);
  const tAfter = await latestTimestamp();
  const holderNow = await read<Address>(unit, unitAbi, "holderAsOf", [tokenId, tAfter]);
  log({
    step: "2", actor: "LP-A", action: `transfer #${tokenId} to LP-B`,
    result: `ownerOf = ${name(ownerNow)}, holderAsOf(now) = ${name(holderNow)}`, hash: sent.hash,
  });

  // 3. Permission matrix ------------------------------------------------------
  const gapId = keccak256(stringToHex(`gap:${registerId}:${tokenId}:A->B`));
  const deadline = (await latestTimestamp()) + 24n * 60n * 60n;
  for (const [label, who] of [["LP-A (seller)", lpA], ["GP (manager)", gp], ["LP-B (current owner)", lpB], ["Relayer", relayer]] as const) {
    const reason = await revertReason(who.address, settlement, settlementAbi, "beginSettlement", [tokenId, gapId, lpB.address, c0, deadline]);
    log({ step: "3", actor: label, action: "beginSettlement (eth_call)", result: reason ? `refused: ${reason}` : "UNEXPECTEDLY ALLOWED" });
    if (!reason) throw new Error(`${label} was allowed to open a gap`);
  }

  // 4. Registrar opens the gap -------------------------------------------------
  sent = await write(registrar, settlement, settlementAbi, "beginSettlement", [tokenId, gapId, lpB.address, c0, deadline]);
  log({ step: "4", actor: "Registrar", action: "beginSettlement A -> B", result: `gap open, deadline ${deadline}`, hash: sent.hash });

  // 5. Distribution (record date) and capital call (call instant) -------------
  const recordDate = await waitForChainTime(tAfter);
  const distAuth = await authorize(gp, currency, treasury, DISTRIBUTION, randomNonce());
  sent = await write(gp, treasury, treasuryAbi, "declareDistribution", [tokenId, recordDate, DISTRIBUTION, distAuth]);
  log({ step: "5", actor: "GP", action: `declareDistribution #${tokenId} @ ${recordDate}`, result: `${usd(DISTRIBUTION)} into the claim pool (EIP-3009)`, hash: sent.hash });

  const callInstant = await waitForChainTime(recordDate + 1n);
  sent = await write(gp, treasury, treasuryAbi, "declareCapitalCall", [callInstant, CAPITAL_CALL]);
  log({ step: "5", actor: "GP", action: `declareCapitalCall @ ${callInstant}`, result: `${usd(CAPITAL_CALL)} per unit`, hash: sent.hash });
  facts.recordDate = String(recordDate);
  facts.callInstant = String(callInstant);

  // 6. Provisional: nobody can claim yet --------------------------------------
  const finalBefore = await read<boolean>(unit, unitAbi, "isFinalAsOf", [tokenId, recordDate]);
  for (const [label, who] of [["LP-B", lpB], ["LP-A", lpA]] as const) {
    const reason = await revertReason(who.address, treasury, treasuryAbi, "claimDistribution", [tokenId, recordDate]);
    log({ step: "6", actor: label, action: "claimDistribution (eth_call)", result: `refused: ${reason} (isFinalAsOf = ${finalBefore})` });
  }

  // 7. Registrar attests E2; an unprivileged relayer finalizes ----------------
  const e2 = await waitForChainTime(callInstant + 1n);
  const c1 = commitment(registerId, tokenId, lpB.address, e2, "E2 transfer A->B ratified");
  const reference1 = keccak256(stringToHex(`register://${registerId}/unit/${tokenId}/entry/2`));
  const admission = await read<Hex>(settlement, settlementAbi, "admissionBinding", [gapId, c1, reference1, e2]);
  const proof = await attest(registrar, admission);
  sent = await write(relayer, settlement, settlementAbi, "finalizeSettlement", [gapId, c1, reference1, e2, proof]);
  const [finalRecord, finalCall, finalE2] = await Promise.all([
    read<boolean>(unit, unitAbi, "isFinalAsOf", [tokenId, recordDate]),
    read<boolean>(unit, unitAbi, "isFinalAsOf", [tokenId, callInstant]),
    read<boolean>(unit, unitAbi, "isFinalAsOf", [tokenId, e2]),
  ]);
  log({
    step: "7", actor: "Relayer", action: `finalizeSettlement E2 (registrar proof, effectiveAt ${e2})`,
    result: `gap closed; final(record)=${finalRecord}, final(call)=${finalCall}, final(E2)=${finalE2}`, hash: sent.hash,
  });

  // 8. Distribution goes to the confirmed holder at the record date -----------
  const bReason = await revertReason(lpB.address, treasury, treasuryAbi, "claimDistribution", [tokenId, recordDate]);
  log({ step: "8", actor: "LP-B", action: "claimDistribution (eth_call)", result: `refused: ${bReason}` });
  sent = await write(lpA, treasury, treasuryAbi, "claimDistribution", [tokenId, recordDate]);
  log({ step: "8", actor: "LP-A", action: "claimDistribution", result: `${usd(DISTRIBUTION)} paid to LP-A`, hash: sent.hash });

  // 9. Capital call collected from the as-of holder, gasless via relayer -------
  const holderAtCall = await read<Address>(unit, unitAbi, "holderAsOf", [tokenId, callInstant]);
  const ownerAtCall = await read<Address>(unit, unitAbi, "ownerOf", [tokenId]);
  const salt = randomNonce();
  const bNonce = await read<Hex>(treasury, treasuryAbi, "capitalCallNonce", [tokenId, callInstant, lpB.address, salt]);
  const bAuth = await authorize(lpB, currency, treasury, CAPITAL_CALL, bNonce);
  const ownerReason = await revertReason(relayer.address, treasury, treasuryAbi, "payCapitalCall", [tokenId, callInstant, lpB.address, salt, bAuth]);
  log({
    step: "9", actor: "Relayer", action: "payCapitalCall charging ownerOf = LP-B (comparison mode, eth_call)",
    result: `refused: ${ownerReason}; holderAsOf(call) = ${name(holderAtCall)}, ownerOf = ${name(ownerAtCall)}`,
  });
  const aNonce = await read<Hex>(treasury, treasuryAbi, "capitalCallNonce", [tokenId, callInstant, lpA.address, salt]);
  const aAuth = await authorize(lpA, currency, treasury, CAPITAL_CALL, aNonce);
  sent = await write(relayer, treasury, treasuryAbi, "payCapitalCall", [tokenId, callInstant, lpA.address, salt, aAuth]);
  log({ step: "9", actor: "Relayer for LP-A", action: "payCapitalCall (LP-A's EIP-3009 authorization)", result: `${usd(CAPITAL_CALL)} from LP-A to GP; LP-A paid no gas`, hash: sent.hash });

  // 10. Heartbeat E3 and receipt re-check -------------------------------------
  const gap2 = keccak256(stringToHex(`gap:${registerId}:${tokenId}:heartbeat:1`));
  sent = await write(registrar, settlement, settlementAbi, "beginSettlement", [tokenId, gap2, lpB.address, c1, (await latestTimestamp()) + 3600n]);
  log({ step: "10", actor: "Registrar", action: "beginSettlement (heartbeat, LP-B unchanged)", result: "gap open", hash: sent.hash });
  const e3 = await waitForChainTime(e2 + 1n);
  const c2 = commitment(registerId, tokenId, lpB.address, e3, "E3 heartbeat");
  const reference2 = keccak256(stringToHex(`register://${registerId}/unit/${tokenId}/entry/3`));
  const heartbeat = await read<Hex>(settlement, settlementAbi, "admissionBinding", [gap2, c2, reference2, e3]);
  sent = await write(relayer, settlement, settlementAbi, "finalizeSettlement", [gap2, c2, reference2, e3, await attest(registrar, heartbeat)]);
  const finalE2After = await read<boolean>(unit, unitAbi, "isFinalAsOf", [tokenId, e2]);
  log({ step: "10", actor: "Relayer", action: `finalizeSettlement E3 heartbeat (effectiveAt ${e3})`, result: `final(E2) = ${finalE2After}`, hash: sent.hash });

  const [holderRecord, recipient, payer] = await Promise.all([
    read<Address>(unit, unitAbi, "holderAsOf", [tokenId, recordDate]),
    read<Address>(treasury, treasuryAbi, "distributionRecipient", [tokenId, recordDate]),
    read<Address>(treasury, treasuryAbi, "capitalCallPayer", [tokenId, callInstant]),
  ]);
  log({
    step: "10", actor: "Auditor", action: "re-read receipts",
    result: `holderAsOf(record) = ${name(holderRecord)}, distribution paid to ${name(recipient)}, call paid by ${name(payer)}`,
  });

  const endA = await balance(lpA.address), endB = await balance(lpB.address), endGp = await balance(gp.address);
  facts.netLpA = usd(endA - startA);
  facts.netLpB = usd(endB - startB);
  facts.netGp = usd(endGp - startGp);
  console.log(`\nNet ${SYMBOL}: LP-A ${facts.netLpA}, LP-B ${facts.netLpB}, GP ${facts.netGp}`);
  report();

  function name(address: Address): string {
    const map: Record<string, string> = {
      [gp.address.toLowerCase()]: "GP", [registrar.address.toLowerCase()]: "Registrar", [lpA.address.toLowerCase()]: "LP-A",
      [lpB.address.toLowerCase()]: "LP-B", [relayer.address.toLowerCase()]: "Relayer",
    };
    return map[address.toLowerCase()] ?? address;
  }
}

function commitment(registerId: Hex, tokenId: bigint, holder: Address, effectiveAt: bigint, memo: string): Hex {
  return keccak256(encodeAbiParameters(parseAbiParameters("bytes32, uint256, address, uint64, string"), [registerId, tokenId, holder, effectiveAt, memo]));
}

/** Registrar attestation: EIP-191 signature over the binding the contract will check. */
function attest(registrar: PrivateKeyAccount, binding: Hex): Promise<Hex> {
  return registrar.signMessage({ message: { raw: binding } });
}

function randomNonce(): Hex {
  return keccak256(stringToHex(`${Date.now()}:${Math.random()}`));
}

let domain: { name: string; version: string } = { name: "tUSD8", version: "2" };

/** The token's EIP-712 domain: name() plus version() (tUSD8: "2"), or EIP712_VERSION / "1"
 *  when the token has no version() (PYUSD: "PayPal USD", "1"). Checked against DOMAIN_SEPARATOR(). */
async function tokenDomain(currency: Address): Promise<{ name: string; version: string }> {
  const name = await client.readContract({ address: currency, abi: tokenAbi, functionName: "name" });
  const version = await client.readContract({ address: currency, abi: tokenAbi, functionName: "version" })
    .catch(() => process.env.EIP712_VERSION || "1");
  const onchain = await client.readContract({ address: currency, abi: tokenAbi, functionName: "DOMAIN_SEPARATOR" }).catch(() => undefined);
  const computed = hashDomain({
    domain: { name, version, chainId: BigInt(CHAIN_ID), verifyingContract: currency },
    types: { EIP712Domain: [
      { name: "name", type: "string" }, { name: "version", type: "string" },
      { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" },
    ] },
  });
  if (onchain && onchain.toLowerCase() !== computed.toLowerCase()) {
    throw new Error(`EIP-712 domain mismatch for ${currency}: name "${name}", version "${version}". Set EIP712_VERSION.`);
  }
  return { name, version };
}

/** EIP-3009 ReceiveWithAuthorization, payable only to `to` (the treasury pulls it itself). */
async function authorize(from: PrivateKeyAccount, currency: Address, to: Address, value: bigint, nonce: Hex) {
  const validAfter = 0n;
  const validBefore = (await latestTimestamp()) + 3600n;
  const signature = await from.signTypedData({
    domain: { name: domain.name, version: domain.version, chainId: CHAIN_ID, verifyingContract: currency },
    types: {
      ReceiveWithAuthorization: [
        { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "ReceiveWithAuthorization",
    message: { from: from.address, to, value, validAfter, validBefore, nonce },
  });
  const { r, s, v, yParity } = parseSignature(signature);
  return { validAfter, validBefore, nonce, v: Number(v ?? BigInt(yParity + 27)), r, s };
}

function report(): void {
  const header = IS_TESTNET
    ? "Key transactions on the QDay Aevum Testnet (chain ID 44005). The explorer cannot verify contract sources yet, so this file, `addresses.json` and `commit.txt` are the evidence."
    : CHAIN_ID === 11155111
      ? `Live demo on Sepolia (chain ID 11155111) with ${SYMBOL} standing in for tUSD8. Contracts are verified on Sourcify; the same scripts target the Aevum testnet (deployments/44005/).`
      : `Local rehearsal on chain ${CHAIN_ID} (not the testnet).`;
  const lines = [
    "# Demo transactions",
    "",
    header,
    "Generated by `pnpm demo` (`scripts/scenario.ts`). Rows without a hash are `eth_call` checks that show a refusal without spending gas.",
    "",
    `Run at ${new Date().toISOString()}. Unit #${facts.tokenId}; register E1 at ${facts.t0}, record date ${facts.recordDate}, call instant ${facts.callInstant}.`,
    `Net ${SYMBOL} over the run: LP-A ${facts.netLpA}, LP-B ${facts.netLpB}, GP ${facts.netGp}.`,
    "",
    "| Step | Actor | Action | Result | Transaction |",
    "| --- | --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.step} | ${r.actor} | ${r.action} | ${r.result} | ${r.hash ? `[${r.hash.slice(0, 10)}…](${txUrl(r.hash)})` : "eth_call"} |`),
    "",
  ];
  writeDeployFile("tx-hashes.md", lines.join("\n"));
  writeFileSync(join(DEPLOY_DIR, "scenario-run.json"), JSON.stringify({ chainId: CHAIN_ID, facts, rows }, null, 2) + "\n");
  console.log(`[scenario] wrote ${join(DEPLOY_DIR, "tx-hashes.md")}`);
}

main().catch((err) => {
  report();
  console.error(`[scenario] failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
