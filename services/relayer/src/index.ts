import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { abis } from "@fund/contracts-ts";
import { CHAIN_ID, CHAIN_NAME, DEFAULT_RPC_URL } from "@fund/shared";
import {
  createPublicClient, createWalletClient, defineChain, http, isAddress, isHex, size,
  type Abi, type Address, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const port = Number(process.env.RELAYER_PORT ?? 8788);
const treasury = process.env.AS_OF_TREASURY_ADDRESS;
const settlementAddress = process.env.FUND_SETTLEMENT_ADDRESS;
const simBase = (process.env.REGISTRAR_SIM_URL ?? "http://localhost:8787").replace(/\/$/, "");
const tokenIds = (process.env.RELAYER_TOKEN_IDS ?? "1,2,3,4").split(",").map((id) => id.trim()).filter(Boolean);
const pollMs = Number(process.env.RELAYER_POLL_MS ?? 5000);
const key = process.env.RELAYER_KEY;
const account = key && isHex(key) && size(key) === 32 ? privateKeyToAccount(key) : undefined;
const chain = defineChain({
  id: CHAIN_ID,
  name: CHAIN_NAME,
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [DEFAULT_RPC_URL] } },
});
const transport = http(process.env.RPC_URL ?? DEFAULT_RPC_URL);
const reader = createPublicClient({ chain, transport });
const wallet = createWalletClient({ chain, transport, account });
let submitting = false;
let polling = false;
/** settlementId → last relay time, so the same proof is not resent over and over. */
const attempted = new Map<string, number>();

interface PendingAdmission {
  settlementId: Hex;
  commitment: Hex;
  reference: Hex;
  effectiveAt: string;
  signature: Hex;
}

/** Poll registrar-sim's read-only register endpoint and relay admissions that are already signed.
 *  Verification never reads msg.sender, so anyone can submit; relaying itself grants no rights. */
async function relayAdmissions(): Promise<void> {
  if (!account || !settlementAddress || !isAddress(settlementAddress) || polling) return;
  polling = true;
  const client = createWalletClient({ chain, transport, account });
  try {
    for (const tokenId of tokenIds) {
      let body: { pending?: PendingAdmission[] };
      try {
        const response = await fetch(`${simBase}/register/entries?tokenId=${tokenId}`, {
          signal: AbortSignal.timeout(4000),
        });
        if (!response.ok) continue;
        body = (await response.json()) as { pending?: PendingAdmission[] };
      } catch {
        continue;
      }
      for (const item of body.pending ?? []) {
        if (!isHex(item.settlementId)) continue;
        const last = attempted.get(item.settlementId) ?? 0;
        if (Date.now() - last < 60_000) continue;
        const record = await reader.readContract({
          address: settlementAddress as Address,
          abi: abis.FundSettlement as Abi,
          functionName: "settlement",
          args: [item.settlementId],
        }) as { status: number };
        if (record.status !== 1) continue;
        attempted.set(item.settlementId, Date.now());
        const request = {
          address: settlementAddress as Address,
          abi: abis.FundSettlement as Abi,
          functionName: "finalizeSettlement",
          args: [item.settlementId, item.commitment, item.reference, BigInt(item.effectiveAt), item.signature],
          account,
        } as const;
        try {
          await reader.simulateContract(request);
          const gasPrice = await reader.getGasPrice();
          const hash = await client.writeContract({ ...request, gasPrice, type: "legacy" });
          console.log(`[relayer] finalized ${item.settlementId} ${hash}`);
        } catch {
          console.error(`[relayer] could not finalize ${item.settlementId}`);
        }
      }
    }
  } finally {
    polling = false;
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  });
  res.end(status === 204 ? undefined : JSON.stringify(body));
}

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > 4096) throw new Error("Request too large.");
    chunks.push(buffer);
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object.");
  return value as Record<string, unknown>;
}

function integer(value: unknown, bits: number): bigint {
  if (typeof value !== "string" || !/^\d{1,78}$/.test(value)) throw new Error("Invalid integer.");
  const number = BigInt(value);
  if (number >= 1n << BigInt(bits)) throw new Error("Integer out of range.");
  return number;
}

function word(value: unknown): Hex {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error("Invalid signature field.");
  return value as Hex;
}

async function receive(req: IncomingMessage, res: ServerResponse) {
  if (!treasury || !isAddress(treasury) || !account) return send(res, 503, { error: "Relayer is unconfigured." });
  if (submitting) return send(res, 429, { error: "Another relay is in progress." });

  let args;
  try {
    const payload = await bodyOf(req);
    const { payer, v } = payload;
    if (typeof payer !== "string" || !isAddress(payer) || (v !== 27 && v !== 28)) {
      throw new Error("Invalid payer or signature recovery value.");
    }
    args = [integer(payload.tokenId, 256), integer(payload.instant, 64), payer, word(payload.salt), {
      validAfter: integer(payload.validAfter, 256),
      validBefore: integer(payload.validBefore, 256),
      nonce: word(payload.nonce),
      v,
      r: word(payload.r),
      s: word(payload.s),
    }] as const;
  } catch {
    return send(res, 400, { error: "Invalid capital-call authorization." });
  }

  if (submitting) return send(res, 429, { error: "Another relay is in progress." });
  submitting = true;
  try {
    if (await reader.getChainId() !== CHAIN_ID) return send(res, 503, { error: "RPC chain mismatch." });
    const gasPrice = await reader.getGasPrice();
    const payment = {
      address: treasury,
      abi: abis.AsOfTreasury as Abi,
      functionName: "payCapitalCall",
      args,
      account,
    } as const;
    await reader.simulateContract(payment);
    const hash = await wallet.writeContract({ ...payment, gasPrice, type: "legacy" });
    return send(res, 202, { hash });
  } catch {
    return send(res, 422, { error: "The capital-call authorization could not be relayed." });
  } finally {
    submitting = false;
  }
}

const server = createServer((req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method === "GET" && req.url === "/health") {
    return send(res, 200, {
      ok: true,
      configured: Boolean(account && treasury && isAddress(treasury)),
      registrarSim: simBase,
      pollMs,
    });
  }
  if (req.method === "POST" && req.url === "/eip3009/receive") {
    void receive(req, res);
    return;
  }
  send(res, 404, { error: "Not found." });
});

server.listen(port, () => {
  console.log(`[relayer] listening on port ${port}`);
  console.log(`[relayer] polling ${simBase} every ${pollMs}ms for tokens ${tokenIds.join(", ")}`);
  setInterval(() => void relayAdmissions(), pollMs);
});
