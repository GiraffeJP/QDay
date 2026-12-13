// registrar-sim — administrator simulator (doc/overview.md, Participants).
// It makes "the register lives off-chain" concrete: the service holds REGISTRAR_KEY, signs attestations, opens and closes gaps,
// sends heartbeats and vetoes, and serves a read-only register over HTTP; the relayer pulls proofs here to submit finalize.
//
// Environment: REGISTRAR_KEY (.env, never committed), RPC_URL, REGISTRAR_SIM_PORT,
//              FUND_UNIT_ADDRESS, FUND_SETTLEMENT_ADDRESS.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  BaseError, createPublicClient, createWalletClient, defineChain, http, isAddress, isHex, keccak256, size, toHex,
  type Abi, type Address, type Hash,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { abis } from "@fund/contracts-ts";
import { CHAIN_ID, CHAIN_NAME, DEFAULT_RPC_URL } from "@fund/shared";

const PORT = Number(process.env.REGISTRAR_SIM_PORT ?? 8787);
const RPC_URL = process.env.RPC_URL ?? DEFAULT_RPC_URL;
const unitAddress = process.env.FUND_UNIT_ADDRESS;
const settlementAddress = process.env.FUND_SETTLEMENT_ADDRESS;
const key = process.env.REGISTRAR_KEY;
const account: PrivateKeyAccount | undefined =
  key && isHex(key) && size(key) === 32 ? privateKeyToAccount(key) : undefined;

const chain = defineChain({
  id: CHAIN_ID,
  name: CHAIN_NAME,
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});
const transport = http(RPC_URL);
const reader = createPublicClient({ chain, transport });

/** Signed admissions waiting for the relayer. Keyed by settlementId. */
interface PendingAdmission {
  settlementId: Hash;
  tokenId: string;
  commitment: Hash;
  reference: Hash;
  effectiveAt: string;
  signature: Hash;
}

const pending = new Map<Hash, PendingAdmission>();
let stopped = false;
let busy = false;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  });
  res.end(status === 204 ? undefined : JSON.stringify(body));
}

function configured(): boolean {
  return Boolean(account && unitAddress && isAddress(unitAddress) && settlementAddress && isAddress(settlementAddress));
}

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > 8192) throw new Error("Request too large.");
    chunks.push(buffer);
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object.");
  return value as Record<string, unknown>;
}

function word(value: unknown, field: string): Hash {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error(`Invalid ${field}.`);
  return value as Hash;
}

function integer(value: unknown, field: string): bigint {
  if (typeof value !== "string" || !/^\d{1,78}$/.test(value)) throw new Error(`Invalid ${field}.`);
  return BigInt(value);
}

async function submit(functionName: string, args: readonly unknown[]): Promise<Hash> {
  if (!account) throw new Error("Registrar key is not configured.");
  const wallet = createWalletClient({ chain, transport, account });
  const request = {
    address: settlementAddress as Address,
    abi: abis.FundSettlement as Abi,
    functionName,
    args,
    account,
  } as const;
  await reader.simulateContract(request);
  const gasPrice = await reader.getGasPrice();
  const hash = await wallet.writeContract({ ...request, chain, gasPrice, type: "legacy" });
  const receipt = await reader.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
  return hash;
}

async function currentEntry(tokenId: bigint): Promise<{ holder: Address; effectiveAt: bigint; recordCommitment: Hash }> {
  return reader.readContract({
    address: unitAddress as Address,
    abi: abis.FundUnit as Abi,
    functionName: "currentEntry",
    args: [tokenId],
  }) as Promise<{ holder: Address; effectiveAt: bigint; recordCommitment: Hash }>;
}

async function openGapOf(tokenId: bigint): Promise<Hash> {
  return reader.readContract({
    address: settlementAddress as Address,
    abi: abis.FundSettlement as Abi,
    functionName: "openGapOf",
    args: [tokenId],
  }) as Promise<Hash>;
}

async function status(gap: Hash): Promise<number> {
  const settlement = await reader.readContract({
    address: settlementAddress as Address,
    abi: abis.FundSettlement as Abi,
    functionName: "settlement",
    args: [gap],
  }) as { status: number };
  return settlement.status;
}

/** Sign a binding: EIP-191 personal sign, matching RegistrarAttestation's verification. */
async function attest(binding: Hash): Promise<Hash> {
  return account!.signMessage({ message: { raw: binding } });
}

async function ratify(payload: Record<string, unknown>) {
  const tokenId = integer(payload.tokenId, "tokenId");
  const settlementId = word(payload.settlementId, "settlementId");
  const commitment = word(payload.commitment, "commitment");
  const reference = word(payload.reference, "reference");
  const effectiveAt = integer(payload.effectiveAt, "effectiveAt");
  if (effectiveAt >= 1n << 64n) throw new Error("effectiveAt out of range.");

  const binding = await reader.readContract({
    address: settlementAddress as Address,
    abi: abis.FundSettlement as Abi,
    functionName: "admissionBinding",
    args: [settlementId, commitment, reference, effectiveAt],
  }) as Hash;
  const signature = await attest(binding);
  pending.set(settlementId, {
    settlementId,
    tokenId: tokenId.toString(),
    commitment,
    reference,
    effectiveAt: effectiveAt.toString(),
    signature,
  });
  return { settlementId, commitment, reference, effectiveAt: effectiveAt.toString(), signature };
}

/** Heartbeat: open a new gap for the current holder, then sign an entry with the same holder and a later effective instant. */
async function heartbeat(payload: Record<string, unknown>) {
  const tokenId = integer(payload.tokenId, "tokenId");
  const entry = await currentEntry(tokenId);
  const gap = await openGapOf(tokenId);
  if (gap !== `0x${"0".repeat(64)}`) throw new Error("A settlement is already open for this unit.");

  const now = BigInt(Math.floor(Date.now() / 1000));
  const effectiveAt = payload.effectiveAt === undefined
    ? (now > entry.effectiveAt ? now : entry.effectiveAt + 1n)
    : integer(payload.effectiveAt, "effectiveAt");
  if (effectiveAt <= entry.effectiveAt) throw new Error("effectiveAt must be later than the current entry.");
  if (effectiveAt >= 1n << 64n) throw new Error("effectiveAt out of range.");

  const settlementId = keccak256(toHex(`heartbeat:${tokenId}:${effectiveAt}:${Date.now()}`));
  const deadline = BigInt(Math.floor(Date.now() / 1000)) + 3600n;
  const opened = await submit("beginSettlement", [tokenId, settlementId, entry.holder, entry.recordCommitment, deadline]);

  const commitment = keccak256(toHex(`heartbeat:${tokenId}:${effectiveAt}`));
  const reference = keccak256(toHex(`registry:${tokenId}:${effectiveAt}`));
  const binding = await reader.readContract({
    address: settlementAddress as Address,
    abi: abis.FundSettlement as Abi,
    functionName: "admissionBinding",
    args: [settlementId, commitment, reference, effectiveAt],
  }) as Hash;
  const signature = await attest(binding);
  pending.set(settlementId, {
    settlementId,
    tokenId: tokenId.toString(),
    commitment,
    reference,
    effectiveAt: effectiveAt.toString(),
    signature,
  });
  return { settlementId, opened, holder: entry.holder, commitment, reference, effectiveAt: effectiveAt.toString(), signature };
}

async function entries(url: URL) {
  const tokenId = BigInt(url.searchParams.get("tokenId") ?? "1");
  const [entry, gap] = await Promise.all([currentEntry(tokenId), openGapOf(tokenId)]);
  return {
    tokenId: tokenId.toString(),
    registerId: await reader.readContract({
      address: unitAddress as Address, abi: abis.FundUnit as Abi, functionName: "registerId",
    }),
    current: {
      holder: entry.holder,
      effectiveAt: entry.effectiveAt.toString(),
      recordCommitment: entry.recordCommitment,
    },
    openGap: gap,
    pending: [...pending.values()].filter((item) => item.tokenId === tokenId.toString()),
  };
}

/** Keep only admissions still waiting: drop them from the queue once their gap is closed or gone. */
async function prune(): Promise<void> {
  for (const [id, item] of pending) {
    try {
      if ((await status(id)) !== 1) pending.delete(id);
    } catch {
      pending.delete(id);
    }
  }
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const route = `${req.method ?? "GET"} ${url.pathname}`;

  if ((req.method ?? "GET") === "OPTIONS") return send(res, 204, {});

  if (route === "GET /health") {
    return send(res, 200, { ok: true, configured: configured(), stopped, pending: pending.size });
  }

  if (route === "GET /register/entries") {
    if (!configured()) return send(res, 503, { error: "Registrar simulator is unconfigured." });
    await prune();
    return send(res, 200, await entries(url));
  }

  if (route === "POST /register/stop") {
    stopped = true;
    return send(res, 200, { stopped });
  }

  if (route === "POST /register/resume") {
    stopped = false;
    return send(res, 200, { stopped });
  }

  if (route === "POST /register/ratify" || route === "POST /register/heartbeat" || route === "POST /register/veto") {
    if (!configured()) return send(res, 503, { error: "Registrar simulator is unconfigured." });
    if (stopped) return send(res, 503, { error: "The administrator has stopped responding." });
    if (busy) return send(res, 429, { error: "Another register operation is in progress." });
    busy = true;
    try {
      const payload = await bodyOf(req);
      if (route === "POST /register/ratify") return send(res, 201, await ratify(payload));
      if (route === "POST /register/heartbeat") return send(res, 201, await heartbeat(payload));
      const settlementId = word(payload.settlementId, "settlementId");
      const reason = word(payload.reason ?? keccak256(toHex("veto")), "reason");
      return send(res, 201, { settlementId, cancelled: await submit("cancelSettlement", [settlementId, reason]) });
    } catch (error) {
      const message = error instanceof BaseError ? error.shortMessage : error instanceof Error ? error.message : String(error);
      return send(res, 422, { error: message });
    } finally {
      busy = false;
    }
  }

  send(res, 404, { error: "Not found.", route });
}

const server = createServer((req, res) => {
  void handle(req, res).catch((error: unknown) => {
    send(res, 500, { error: error instanceof Error ? error.message : String(error) });
  });
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`[registrar-sim] port ${PORT} is in use (set REGISTRAR_SIM_PORT)`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log(`[registrar-sim] http://localhost:${PORT}`);
  console.log(`[registrar-sim] ${configured() ? "configured" : "not configured: needs REGISTRAR_KEY, FUND_UNIT_ADDRESS, FUND_SETTLEMENT_ADDRESS"}`);
});
