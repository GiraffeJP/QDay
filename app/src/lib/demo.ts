// In-memory chain for the click-through demo: no RPC, no transactions, no signing.
// It implements only the calls the four screens use, and its state machine follows the contract rules (finality comparison, single gap, three reads before paying),
// so a screen such as "B's claim is refused" shows the real rule name rather than a fake success.
//
// This mode is for presentation only; the README's deployment evidence is deployments/44005/ and the explorer.

export const DEMO_TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483" as const;
export const DEMO_ROLE_ADDRESS = {
  gp: "0xD3b7cCF7861E3d9894C56A385f09Ee145210Ea66",
  registrar: "0xF205579aC1485930102539FE76A13acd721f7c5e",
  "lp-a": "0x2f815e7B1293EC30a3934D6ec0F3D8Ff5005301B",
  "lp-b": "0x9532e6d836e9A474daf46923A6fd2D40DFb35916",
  relayer: "0xaa210de9D6e37EAd3f09B6661aBE5248fD3a5266",
} as const;
export type DemoRole = keyof typeof DEMO_ROLE_ADDRESS;

const ZERO = `0x${"0".repeat(64)}` as const;
const UNIT = "0x8415000000000000000000000000000000008415" as const;
const SETTLEMENT = "0x8415000000000000000000000000000000008416" as const;
const TREASURY = "0x8415000000000000000000000000000000008417" as const;
const PERIOD = 172_800n;
const HORIZON = 300n;

const now = () => BigInt(Math.floor(Date.now() / 1000));
const startedAt = Number(now());

/** Form defaults: the demo timeline is relative to load time, so clicking straight through completes the whole scenario. */
export const demoDefaults = {
  recordDate: String(startedAt - 600),
  callInstant: String(startedAt - 540),
  effectiveAt: String(startedAt - 300),
  commitment: `0x${"11".repeat(32)}`,
  reference: `0x${"22".repeat(32)}`,
  expectedHolder: DEMO_ROLE_ADDRESS["lp-b"],
  reason: "register rejected the transfer",
} as const;

interface Entry {
  holder: string;
  effectiveAt: bigint;
  supersededAt: bigint;
  recordCommitment: string;
  previousCommitment: string;
  registryReference: string;
  version: bigint;
}

interface Gap {
  tokenId: bigint;
  initiator: string;
  expectedHolder: string;
  snapshotHash: string;
  openedAt: bigint;
  deadline: bigint;
  status: number;
}

const ROLE_KEY = "qday-demo-role";
const savedRole = (() => {
  try {
    return sessionStorage.getItem(ROLE_KEY);
  } catch {
    return null;
  }
})();

const state = {
  role: (savedRole && savedRole in DEMO_ROLE_ADDRESS ? savedRole : "gp") as DemoRole,
  owner: DEMO_ROLE_ADDRESS["lp-a"] as string,
  entries: [{
    holder: DEMO_ROLE_ADDRESS["lp-a"],
    effectiveAt: BigInt(startedAt - 900),
    supersededAt: 0n,
    recordCommitment: `0x${"aa".repeat(32)}`,
    previousCommitment: ZERO,
    registryReference: `0x${"bb".repeat(32)}`,
    version: 1n,
  }] as Entry[],
  gap: null as Gap | null,
  distributions: new Map<string, { amount: bigint; recipient: string | null }>(),
  calls: new Map<string, bigint>(),
  paid: new Set<string>(),
};

/** Simulated call: run the checks once and then restore the state, so simulate has no side effects. */
const STATE_KEY = "qday-demo-state";

/** Persist the in-memory chain to sessionStorage: reloading or pasting a URL keeps the steps already taken. */
function save(): void {
  try {
    const plain = {
      owner: state.owner,
      entries: state.entries,
      gap: state.gap,
      distributions: [...state.distributions],
      calls: [...state.calls],
      paid: [...state.paid],
    };
    sessionStorage.setItem(STATE_KEY, JSON.stringify(plain, (_key, value) =>
      typeof value === "bigint" ? `${value}n` : value));
  } catch {
    // Private browsing or a full quota affects only persistence, not the current session
  }
}

function restore(): void {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(STATE_KEY);
  } catch {
    return;
  }
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw, (_key, value) =>
      typeof value === "string" && /^-?\d+n$/.test(value) ? BigInt(value.slice(0, -1)) : value) as {
        owner: string;
        entries: Entry[];
        gap: Gap | null;
        distributions: [string, { amount: bigint; recipient: string | null }][];
        calls: [string, bigint][];
        paid: string[];
      };
    state.owner = parsed.owner;
    state.entries = parsed.entries;
    state.gap = parsed.gap;
    state.distributions = new Map(parsed.distributions);
    state.calls = new Map(parsed.calls);
    state.paid = new Set(parsed.paid);
  } catch {
    // A broken snapshot starts again from a clean state
  }
}

export function dryRun<T>(run: () => T): T {
  const snapshot = structuredClone(state);
  try {
    return run();
  } finally {
    state.role = snapshot.role;
    state.owner = snapshot.owner;
    state.entries = snapshot.entries;
    state.gap = snapshot.gap;
    state.distributions = snapshot.distributions;
    state.calls = snapshot.calls;
    state.paid = snapshot.paid;
  }
}

restore();

// Also accepts ?role=lp-a, to open a given page directly for an audience.
try {
  const fromQuery = new URL(location.href).searchParams.get("role");
  if (fromQuery && fromQuery in DEMO_ROLE_ADDRESS) state.role = fromQuery as DemoRole;
} catch {
  // Ignored where there is no location (tests)
}

export function currentRole(): DemoRole {
  return state.role;
}

export function setRole(role: DemoRole): void {
  state.role = role;
  try {
    sessionStorage.setItem(ROLE_KEY, role);
  } catch {
    // Private browsing does not affect the demo flow
  }
}

export function actor(): string {
  return DEMO_ROLE_ADDRESS[state.role];
}

function last(): Entry {
  return state.entries[state.entries.length - 1];
}

function asOf(instant: bigint): Entry {
  const covered = state.entries.filter((entry) => entry.effectiveAt <= instant);
  if (covered.length === 0) throw new Error("NoEntryAsOf");
  return covered[covered.length - 1];
}

function isFinal(instant: bigint): boolean {
  if (state.entries.length === 0) return false;
  return instant >= state.entries[0].effectiveAt && instant < last().effectiveAt;
}

function key(tokenId: bigint, instant: bigint): string {
  return `${tokenId}:${instant}`;
}

function fakeHash(seed: string): `0x${string}` {
  const hex = [...seed].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return `0x${(hex + "0".repeat(64)).slice(0, 64)}`;
}

let txCounter = 0;
export function nextHash(): `0x${string}` {
  txCounter += 1;
  return fakeHash(`demo-tx-${txCounter}-${Date.now()}`);
}

function requireRole(role: DemoRole, error: string): void {
  if (state.role !== role) throw new Error(error);
}

function admit(holder: string, commitment: string, reference: string, effectiveAt: bigint): void {
  const previous = last();
  if (effectiveAt <= previous.effectiveAt) throw new Error("EffectiveAtNotIncreasing");
  previous.supersededAt = effectiveAt;
  state.entries.push({
    holder,
    effectiveAt,
    supersededAt: 0n,
    recordCommitment: commitment,
    previousCommitment: previous.recordCommitment,
    registryReference: reference,
    version: previous.version + 1n,
  });
}

/** Reads: dispatch on functionName and return the shape the screens need. */
export function read(functionName: string, args: readonly unknown[]): unknown {
  switch (functionName) {
    case "manager":
      return DEMO_ROLE_ADDRESS.gp;
    case "token":
      return DEMO_TUSD8;
    case "registerId":
      return `0x${"84".repeat(32)}`;
    case "maxFutureOffset":
      return HORIZON;
    case "settlementPeriod":
      return PERIOD;
    case "isSettlementAuthority":
      return args[1] === DEMO_ROLE_ADDRESS.registrar;
    case "ownerOf":
      return state.owner;
    case "balanceOf":
      return 4n;
    case "entryCount":
      return BigInt(state.entries.length);
    case "entryAt": {
      const entry = state.entries[Number(args[1]) - 1];
      if (!entry) throw new Error("EntryUnknown");
      return entry;
    }
    case "currentEntry":
    case "entryAsOf":
      return functionName === "entryAsOf" ? asOf(BigInt(args[1] as bigint)) : last();
    case "holderAsOf":
      return asOf(BigInt(args[1] as bigint)).holder;
    case "isFinalAsOf":
      return isFinal(BigInt(args[1] as bigint));
    case "openGapOf":
      return state.gap && state.gap.tokenId === BigInt(args[0] as bigint) ? fakeHash("gap") : ZERO;
    case "settlement":
      return state.gap ?? { status: 0, deadline: 0n, openedAt: 0n, expectedHolder: ZERO, snapshotHash: ZERO, tokenId: 0n, initiator: ZERO };
    case "distributions": {
      const pool = state.distributions.get(key(BigInt(args[0] as bigint), BigInt(args[1] as bigint)));
      return pool?.amount ?? 0n;
    }
    case "distributionRecipient": {
      const pool = state.distributions.get(key(BigInt(args[0] as bigint), BigInt(args[1] as bigint)));
      return pool?.recipient ?? ZERO;
    }
    case "capitalCalls":
      return state.calls.get(String(args[0])) ?? 0n;
    case "capitalCallNonce":
      return fakeHash(`nonce-${String(args[0])}-${String(args[1])}-${String(args[2])}`);
    case "admissionBinding":
    case "initializationBinding":
      return fakeHash(`binding-${String(args[0])}-${String(args[args.length - 1])}`);
    default:
      throw new Error(`demo read not modelled: ${functionName}`);
  }
}

/** Writes: check first, then change state, with the same error names as the contracts. Returns a fake tx hash. */
export function write(functionName: string, args: readonly unknown[]): `0x${string}` {
  switch (functionName) {
    case "transferFrom": {
      const [from, to, tokenId] = args as [string, string, bigint];
      if (from !== state.owner) throw new Error("Unauthorized");
      if (!to || to === ZERO) throw new Error("InvalidRecipient");
      state.owner = to;
      void tokenId;
      break;
    }
    case "declareDistribution": {
      requireRole("gp", "Unauthorized");
      const [tokenId, instant, amount] = args as [bigint, bigint, bigint];
      if (instant > now()) throw new Error("InvalidInstant");
      state.distributions.set(key(tokenId, instant), { amount, recipient: null });
      break;
    }
    case "claimDistribution": {
      const [tokenId, instant] = args as [bigint, bigint];
      const pool = state.distributions.get(key(tokenId, instant));
      if (!pool) throw new Error("Unavailable");
      if (pool.recipient) throw new Error("Unavailable");
      if (!isFinal(instant)) throw new Error("NotFinal");
      if (asOf(instant).holder !== actor()) throw new Error("WrongHolder");
      if (state.gap) throw new Error("Contested");
      pool.recipient = actor();
      break;
    }
    case "declareCapitalCall": {
      requireRole("gp", "Unauthorized");
      const [instant, amount] = args as [bigint, bigint];
      if (instant > now()) throw new Error("InvalidInstant");
      state.calls.set(String(instant), amount);
      break;
    }
    case "payCapitalCall": {
      const [tokenId, instant, payer] = args as [bigint, bigint, string];
      const amount = state.calls.get(String(instant));
      if (!amount) throw new Error("Unavailable");
      if (state.paid.has(key(tokenId, instant))) throw new Error("Unavailable");
      if (!isFinal(instant)) throw new Error("NotFinal");
      if (asOf(instant).holder !== payer) throw new Error("WrongHolder");
      if (state.gap) throw new Error("Contested");
      state.paid.add(key(tokenId, instant));
      break;
    }
    case "beginSettlement": {
      requireRole("registrar", "NotSettlementAuthority");
      const [tokenId, , expectedHolder, snapshotHash, deadline] = args as [
        bigint, string, string, string, bigint,
      ];
      if (state.gap) throw new Error("GapAlreadyOpen");
      if (deadline <= now()) throw new Error("DeadlineOutOfRange");
      if (deadline - now() > PERIOD) throw new Error("DeadlineOutOfRange");
      state.gap = {
        tokenId, expectedHolder, snapshotHash, deadline,
        initiator: actor(), openedAt: now(), status: 1,
      };
      break;
    }
    case "finalizeSettlement": {
      const [, commitment, reference, effectiveAt] = args as [string, string, string, bigint];
      if (!state.gap) throw new Error("NoOpenGap");
      if (now() > state.gap.deadline) throw new Error("SettlementExpired");
      admit(state.gap.expectedHolder, commitment, reference, effectiveAt);
      state.gap = null;
      break;
    }
    case "cancelSettlement": {
      if (!state.gap) throw new Error("NoOpenGap");
      if (state.role !== "registrar") throw new Error("NotSettlementAuthority");
      if (now() <= state.gap.deadline) throw new Error("DeadlineOutOfRange");
      state.gap = null;
      break;
    }
    case "initializeRegister": {
      const [, commitment, reference, holder, effectiveAt] = args as [bigint, string, string, string, bigint];
      if (state.entries.length !== 0) throw new Error("AlreadyInitialized");
      state.entries.push({
        holder, effectiveAt, supersededAt: 0n, recordCommitment: commitment,
        previousCommitment: ZERO, registryReference: reference, version: 1n,
      });
      break;
    }
    default:
      throw new Error(`demo write not modelled: ${functionName}`);
  }
  save();
  return nextHash();
}

export const demoAddresses = {
  fundUnit: UNIT,
  settlement: SETTLEMENT,
  treasury: TREASURY,
} as const;
