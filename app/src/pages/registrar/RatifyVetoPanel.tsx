import { useState, type FormEvent } from "react";
import { abis } from "@fund/contracts-ts";
import { EXPLORER_URL } from "@fund/shared";
import {
  isAddress, keccak256, toHex, zeroHash, type Abi, type Address, type Hash, type Hex,
} from "viem";
import { describeError } from "../../lib/errors";
import { DEMO_MODE } from "../../lib/chain";
import { demoDefaults } from "../../lib/demo";
import { connectWallet, publicClient, readFundAddress, readSettlementAddress } from "../../lib/chain";

type Action = "open" | "heartbeat" | "sign" | "finalize" | "cancel";
type Proof = {
  settlementId: Hex;
  commitment: Hex;
  reference: Hex;
  effectiveAt: bigint;
  signature: Hex;
  address: Address;
};

const abi = abis.FundSettlement as Abi;
const registerAbi = abis.FundUnit as Abi;

export function RatifyVetoPanel() {
  const [action, setAction] = useState<Action>("open");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hash, setHash] = useState<Hash>();
  const [proof, setProof] = useState<Proof>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setHash(undefined);

    try {
      const address = readSettlementAddress();
      const contract = { address, abi };
      const { account, wallet } = await connectWallet();
      const write = async (functionName: string, args: readonly unknown[]) => {
        const request = { ...contract, functionName, args, account };
        await publicClient.simulateContract(request);
        const gasPrice = await publicClient.getGasPrice();
        const tx = await wallet.writeContract({ ...request, gasPrice, type: "legacy" });
        const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
        if (receipt.status !== "success") throw new Error(`Transaction reverted: ${tx}`);
        setHash(tx);
      };

      if (action === "finalize") {
        if (!proof || proof.address !== address) throw new Error("Sign an attestation first.");
        await write("finalizeSettlement", [
          proof.settlementId, proof.commitment, proof.reference, proof.effectiveAt, proof.signature,
        ]);
        setProof(undefined);
        return;
      }

      const tokenId = BigInt(String(values.get("unit")));
      const block = await publicClient.getBlock();
      const snapshot = { ...contract, blockNumber: block.number };
      const registrar = await publicClient.readContract({
        ...snapshot, functionName: "isSettlementAuthority", args: [tokenId, account],
      });
      if (registrar !== true) throw new Error("Connect the settlement authority wallet for this operation.");

      if (action === "open" || action === "heartbeat") {
        const entry = await publicClient.readContract({
          address: readFundAddress(), abi: registerAbi, functionName: "currentEntry",
          args: [tokenId], blockNumber: block.number,
        }) as { holder: Address; recordCommitment: Hex };
        const expected = action === "heartbeat" ? entry.holder : String(values.get("holder"));
        if (!isAddress(expected)) throw new Error("Enter a valid expected holder address.");
        const period = await publicClient.readContract({ ...snapshot, functionName: "settlementPeriod" }) as bigint;
        const seconds = BigInt(String(values.get("seconds")));
        if (seconds <= 0n || seconds > period) throw new Error(`Enter a duration between 1 and ${period} seconds.`);
        const settlementId = toHex(crypto.getRandomValues(new Uint8Array(32)));
        await write("beginSettlement", [tokenId, settlementId, expected, entry.recordCommitment, block.timestamp + seconds]);
        return;
      }

      const settlementId = await publicClient.readContract({
        ...snapshot, functionName: "openGapOf", args: [tokenId],
      }) as Hex;
      if (settlementId === zeroHash) throw new Error("This fund unit has no open settlement.");

      if (action === "cancel") {
        const reason = String(values.get("reason")).trim();
        if (!reason) throw new Error("Enter a reason for cancellation.");
        await write("cancelSettlement", [settlementId, keccak256(toHex(reason))]);
        return;
      }

      const commitment = String(values.get("commitment")) as Hex;
      const reference = String(values.get("reference")) as Hex;
      const effectiveAt = BigInt(String(values.get("effectiveAt")));
      const gap = await publicClient.readContract({
        ...snapshot, functionName: "settlement", args: [settlementId],
      }) as { deadline: bigint };
      if (block.timestamp > gap.deadline) throw new Error("This settlement has expired.");
      const binding = await publicClient.readContract({
        ...snapshot, functionName: "admissionBinding", args: [settlementId, commitment, reference, effectiveAt],
      }) as Hex;
      const signature = await wallet.signMessage({ account, message: { raw: binding } });
      await publicClient.simulateContract({
        ...contract, functionName: "finalizeSettlement",
        args: [settlementId, commitment, reference, effectiveAt, signature], account,
      });
      setProof({ settlementId, commitment, reference, effectiveAt, signature, address });
      setAction("finalize");
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={(event) => void submit(event)}>
      <label>
        Operation{" "}
        <select value={action} onChange={(event) => setAction(event.target.value as Action)} disabled={busy}>
          <option value="open">Open transfer settlement</option>
          <option value="heartbeat">Open heartbeat settlement</option>
          <option value="sign">Sign register attestation</option>
          <option value="finalize">Submit signed attestation</option>
          <option value="cancel">Cancel expired settlement</option>
        </select>
      </label>{" "}
      {action !== "finalize" && (
        <label>Fund unit <input name="unit" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue="1" required /></label>
      )}
      {action === "open" && <label>Expected holder <input name="holder" pattern="0x[0-9a-fA-F]{40}" defaultValue={DEMO_MODE ? demoDefaults.expectedHolder : undefined} required /></label>}
      {(action === "open" || action === "heartbeat") && (
        <label>Deadline in seconds <input name="seconds" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue="3600" required /></label>
      )}
      {action === "sign" && (
        <>
          <label>Record commitment <input name="commitment" pattern="0x[0-9a-fA-F]{64}" defaultValue={DEMO_MODE ? demoDefaults.commitment : undefined} required /></label>
          <label>Registry reference <input name="reference" pattern="0x[0-9a-fA-F]{64}" defaultValue={DEMO_MODE ? demoDefaults.reference : undefined} required /></label>
          <label>Effective time (Unix seconds) <input name="effectiveAt" inputMode="numeric" pattern="[0-9]+" defaultValue={DEMO_MODE ? demoDefaults.effectiveAt : undefined} required /></label>
        </>
      )}
      {action === "cancel" && <label>Reason <input name="reason" maxLength={200} defaultValue={DEMO_MODE ? demoDefaults.reason : undefined} required /></label>}
      {action === "finalize" && proof && (
        <p role="status">Attestation signed. Any connected wallet can submit it.</p>
      )}
      <button disabled={busy || (action === "finalize" && !proof)}>
        {busy ? "Waiting for wallet or confirmation…" : "Continue"}
      </button>
      {error && <p role="alert">{error}</p>}
      {hash && <p role="status"><a href={`${EXPLORER_URL}/tx/${hash}`}>View confirmed transaction</a></p>}
    </form>
  );
}
