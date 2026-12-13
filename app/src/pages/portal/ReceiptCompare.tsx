import { useState, type FormEvent } from "react";
import { abis } from "@fund/contracts-ts";
import { type Abi, type Address } from "viem";
import { describeError } from "../../lib/errors";
import { DEMO_MODE } from "../../lib/chain";
import { demoDefaults } from "../../lib/demo";
import { publicClient, readFundAddress } from "../../lib/chain";

export function ReceiptCompare() {
  const [result, setResult] = useState<{ holder: Address; owner: Address; final: boolean }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setResult(undefined);
    setError("");
    try {
      const tokenId = BigInt(String(form.get("unit")));
      const instant = BigInt(String(form.get("instant")));
      const blockNumber = await publicClient.getBlockNumber();
      const contract = { address: readFundAddress(), abi: abis.FundUnit as Abi, blockNumber };
      const [holder, owner, final] = await Promise.all([
        publicClient.readContract({ ...contract, functionName: "holderAsOf", args: [tokenId, instant] }),
        publicClient.readContract({ ...contract, functionName: "ownerOf", args: [tokenId] }),
        publicClient.readContract({ ...contract, functionName: "isFinalAsOf", args: [tokenId, instant] }),
      ]);
      setResult({ holder: holder as Address, owner: owner as Address, final: final as boolean });
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="panel" onSubmit={(event) => void compare(event)}>
      <h2>Compare payment attribution</h2>
      <label>Fund unit <input name="unit" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue="1" required /></label>{" "}
      <label>Event time (Unix seconds) <input name="instant" inputMode="numeric" pattern="[0-9]+" defaultValue={DEMO_MODE ? demoDefaults.recordDate : undefined} required /></label>{" "}
      <button disabled={pending}>{pending ? "Reading…" : "Compare"}</button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="receipts" role="status">
          <div>Register holder at event time ({result.final ? "final" : "provisional"}) <code>{result.holder}</code></div>
          <div>Current NFT owner <code>{result.owner}</code></div>
        </div>
      )}
    </form>
  );
}
