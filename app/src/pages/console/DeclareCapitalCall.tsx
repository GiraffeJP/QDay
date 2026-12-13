import { useState, type FormEvent } from "react";
import { abis } from "@fund/contracts-ts";
import { EXPLORER_URL, TUSD8_DECIMALS } from "@fund/shared";
import { parseUnits, type Abi, type Hash } from "viem";
import { describeError } from "../../lib/errors";
import { DEMO_MODE } from "../../lib/chain";
import { demoDefaults } from "../../lib/demo";
import { connectWallet, publicClient, readTreasuryAddress } from "../../lib/chain";

export function DeclareCapitalCall() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState<Hash>();

  async function declare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    setConfirmed(undefined);
    try {
      const address = readTreasuryAddress();
      const { account, wallet } = await connectWallet();
      const instant = BigInt(String(form.get("instant")));
      const amount = parseUnits(String(form.get("amount")), TUSD8_DECIMALS);
      const transaction = {
        account, address, abi: abis.AsOfTreasury as Abi,
        functionName: "declareCapitalCall", args: [instant, amount],
      } as const;
      await publicClient.simulateContract(transaction);
      const gasPrice = await publicClient.getGasPrice();
      const hash = await wallet.writeContract({ ...transaction, gasPrice, type: "legacy" });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
      setConfirmed(hash);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="panel" onSubmit={(event) => void declare(event)}>
      <h2>Declare capital call</h2>
      <label>Call time (Unix seconds) <input name="instant" inputMode="numeric" pattern="[0-9]+" defaultValue={DEMO_MODE ? demoDefaults.callInstant : undefined} required /></label>{" "}
      <label>tUSD8 per unit <input name="amount" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,6})?" defaultValue="0.25" required /></label>{" "}
      <button disabled={pending}>{pending ? "Waiting for confirmation…" : "Declare call"}</button>
      {error && <p role="alert">{error}</p>}
      {confirmed && <p role="status"><a href={`${EXPLORER_URL}/tx/${confirmed}`}>View confirmed call</a></p>}
    </form>
  );
}
