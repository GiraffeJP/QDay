import { useState, type FormEvent } from "react";
import { abis } from "@fund/contracts-ts";
import { CHAIN_ID, EXPLORER_URL, RECEIVE_WITH_AUTHORIZATION_TYPES, TUSD8_DECIMALS } from "@fund/shared";
import { parseSignature, parseUnits, toHex, type Abi, type Address, type Hash } from "viem";
import { describeError } from "../../lib/errors";
import { DEMO_MODE } from "../../lib/chain";
import { demoDefaults } from "../../lib/demo";
import { connectWallet, publicClient, readTreasuryAddress } from "../../lib/chain";

export function DeclareDistribution() {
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
      const abi = abis.AsOfTreasury as Abi;
      const { account, wallet } = await connectWallet();
      const block = await publicClient.getBlock();
      const contract = { address, abi, blockNumber: block.number };
      const [manager, token] = await Promise.all([
        publicClient.readContract({ ...contract, functionName: "manager" }),
        publicClient.readContract({ ...contract, functionName: "token" }),
      ]);
      if ((manager as Address).toLowerCase() !== account.toLowerCase()) {
        throw new Error("Connect the fund manager wallet to declare a distribution.");
      }
      const tokenId = BigInt(String(form.get("unit")));
      const instant = BigInt(String(form.get("instant")));
      const amount = parseUnits(String(form.get("amount")), TUSD8_DECIMALS);
      const validAfter = block.timestamp > 0n ? block.timestamp - 1n : 0n;
      const validBefore = block.timestamp + 600n;
      const nonce = toHex(crypto.getRandomValues(new Uint8Array(32)));
      const signed = await wallet.signTypedData({
        account,
        domain: { name: "tUSD8", version: "2", chainId: CHAIN_ID, verifyingContract: token as Address },
        types: RECEIVE_WITH_AUTHORIZATION_TYPES,
        primaryType: "ReceiveWithAuthorization",
        message: { from: account, to: address, value: amount, validAfter, validBefore, nonce },
      });
      const { yParity, r, s } = parseSignature(signed);
      const transaction = {
        account, address, abi, functionName: "declareDistribution",
        args: [tokenId, instant, amount, { validAfter, validBefore, nonce, v: yParity + 27, r, s }],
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
      <h2>Fund a distribution</h2>
      <label>Fund unit <input name="unit" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue="1" required /></label>{" "}
      <label>Record date (Unix seconds) <input name="instant" inputMode="numeric" pattern="[0-9]+" defaultValue={DEMO_MODE ? demoDefaults.recordDate : undefined} required /></label>{" "}
      <label>tUSD8 <input name="amount" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,6})?" defaultValue="0.10" required /></label>{" "}
      <button disabled={pending}>{pending ? "Waiting for confirmation…" : "Fund distribution"}</button>
      {error && <p role="alert">{error}</p>}
      {confirmed && <p role="status"><a href={`${EXPLORER_URL}/tx/${confirmed}`}>View confirmed distribution</a></p>}
    </form>
  );
}
