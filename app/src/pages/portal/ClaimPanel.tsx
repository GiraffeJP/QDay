import { useState, type FormEvent } from "react";
import { abis } from "@fund/contracts-ts";
import { EXPLORER_URL } from "@fund/shared";
import { type Abi, type Hash } from "viem";
import { describeError } from "../../lib/errors";
import { DEMO_MODE } from "../../lib/chain";
import { demoDefaults } from "../../lib/demo";
import { connectWallet, publicClient, readTreasuryAddress } from "../../lib/chain";

export function ClaimPanel() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Hash>();

  async function claim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setReceipt(undefined);
    setError("");
    try {
      const address = readTreasuryAddress();
      const { account, wallet } = await connectWallet();
      const tokenId = BigInt(String(form.get("unit")));
      const instant = BigInt(String(form.get("instant")));
      const transaction = {
        address,
        abi: abis.AsOfTreasury as Abi,
        functionName: "claimDistribution",
        args: [tokenId, instant],
        account,
      } as const;
      await publicClient.simulateContract(transaction);
      const gasPrice = await publicClient.getGasPrice();
      const hash = await wallet.writeContract({ ...transaction, gasPrice, type: "legacy" });
      const result = await publicClient.waitForTransactionReceipt({ hash });
      if (result.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
      setReceipt(hash);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="panel" onSubmit={(event) => void claim(event)}>
      <h2>Claim distribution</h2>
      <label>Fund unit <input name="unit" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue="1" required /></label>{" "}
      <label>Record date (Unix seconds) <input name="instant" inputMode="numeric" pattern="[0-9]+" defaultValue={DEMO_MODE ? demoDefaults.recordDate : undefined} required /></label>{" "}
      <button disabled={pending}>{pending ? "Waiting for confirmation…" : "Claim with wallet"}</button>
      {error && <p role="alert">{error}</p>}
      {receipt && <p role="status"><a href={`${EXPLORER_URL}/tx/${receipt}`}>View confirmed claim</a></p>}
    </form>
  );
}
