import { useState, type FormEvent } from "react";
import { abis } from "@fund/contracts-ts";
import { CHAIN_ID, EXPLORER_URL, RECEIVE_WITH_AUTHORIZATION_TYPES } from "@fund/shared";
import { isHex, parseSignature, toHex, type Abi, type Address, type Hash, type Hex } from "viem";
import { describeError } from "../../lib/errors";
import { DEMO_MODE } from "../../lib/chain";
import { demoDefaults } from "../../lib/demo";
import { connectWallet, publicClient, readTreasuryAddress } from "../../lib/chain";

const relayBase = (import.meta.env.VITE_RELAYER_URL as string | undefined) ?? "/relayer";

export function CallDuePanel() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [hash, setHash] = useState<Hash>();
  const [confirmed, setConfirmed] = useState(false);

  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    setHash(undefined);
    setConfirmed(false);
    try {
      const tokenId = BigInt(String(form.get("unit")));
      const instant = BigInt(String(form.get("instant")));
      const address = readTreasuryAddress();
      const { account, wallet } = await connectWallet();
      const block = await publicClient.getBlock();
      const contract = { address, abi: abis.AsOfTreasury as Abi, blockNumber: block.number };
      const [amount, token] = await Promise.all([
        publicClient.readContract({ ...contract, functionName: "capitalCalls", args: [instant] }),
        publicClient.readContract({ ...contract, functionName: "token" }),
      ]);
      if (typeof amount !== "bigint" || amount === 0n) throw new Error("No capital call exists for that time.");
      const validAfter = block.timestamp > 0n ? block.timestamp - 1n : 0n;
      const validBefore = block.timestamp + 600n;
      const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
      const nonce = await publicClient.readContract({
        ...contract, functionName: "capitalCallNonce", args: [tokenId, instant, account, salt],
      }) as Hex;
      const signed = await wallet.signTypedData({
        account,
        domain: { name: "tUSD8", version: "2", chainId: CHAIN_ID, verifyingContract: token as Address },
        types: RECEIVE_WITH_AUTHORIZATION_TYPES,
        primaryType: "ReceiveWithAuthorization",
        message: { from: account, to: address, value: amount, validAfter, validBefore, nonce },
      });
      const { yParity, r, s } = parseSignature(signed);
      let relayed: Hash;
      if (DEMO_MODE) {
        // Demo mode has no relayer: pay with the same authorisation directly on the in-memory chain.
        const transaction = {
          address, abi: abis.AsOfTreasury as Abi, functionName: "payCapitalCall",
          args: [tokenId, instant, account, salt, { validAfter, validBefore, nonce, v: yParity + 27, r, s }],
          account,
        } as const;
        await publicClient.simulateContract(transaction);
        relayed = await wallet.writeContract({ ...transaction, gasPrice: 1_000_000_000n, type: "legacy" } as never);
      } else {
        const response = await fetch(`${relayBase}/eip3009/receive`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            tokenId: tokenId.toString(),
            instant: instant.toString(),
            payer: account,
            validAfter: validAfter.toString(),
            validBefore: validBefore.toString(),
            nonce,
            salt,
            v: yParity + 27,
            r,
            s,
          }),
        });
        const result = await response.json() as { hash?: string; error?: string };
        if (!response.ok || !result.hash || !isHex(result.hash)) {
          throw new Error(result.error ?? "The relayer did not return a transaction hash.");
        }
        relayed = result.hash;
      }
      setHash(relayed);
      const receipt = await publicClient.waitForTransactionReceipt({ hash: relayed });
      if (receipt.status !== "success") throw new Error("The capital-call transaction reverted.");
      setConfirmed(true);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="panel" onSubmit={(event) => void pay(event)}>
      <h2>Pay capital call</h2>
      <label>Fund unit <input name="unit" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue="1" required /></label>{" "}
      <label>Call time (Unix seconds) <input name="instant" inputMode="numeric" pattern="[0-9]+" defaultValue={DEMO_MODE ? demoDefaults.callInstant : undefined} required /></label>{" "}
      <button disabled={pending}>{pending ? "Waiting for confirmation…" : "Sign payment authorization"}</button>
      {error && <p role="alert">{error}</p>}
      {hash && <p role="status"><a href={`${EXPLORER_URL}/tx/${hash}`}>{confirmed ? "View confirmed payment" : "View submitted payment"}</a></p>}
    </form>
  );
}
