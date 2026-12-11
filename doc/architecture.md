# Architecture

Point-in-Time Capital Accounts applies ERC-8415 (asynchronous register projection for NFTs) to a private fund on the QDay Aevum testnet. Fund units are ERC-721 tokens that trade instantly, while the partnership register confirms transfers later. Distributions and capital calls in tUSD8 are paid to, and collected from, whoever the register confirms **as of** the record date or call instant, never whoever happens to hold the token.

The design rationale is in [`overview.md`](overview.md) (Chinese). This page covers the system shape, the money and data flows, and how each QDay platform feature is used.

## 1. Components

```mermaid
flowchart LR
  subgraph Offchain["Off chain"]
    REG[("Partnership register<br/>(fund administrator)")]
    SIM["registrar-sim<br/>holds REGISTRAR_KEY,<br/>signs attestations"]
    RELAY["relayer<br/>unprivileged EOA,<br/>pays gas"]
    APP["Web app (Vite + React)<br/>Fund Console · LP Portal ·<br/>Registrar Adapter · Timeline"]
    CLI["scripts/<br/>deploy.ts · scenario.ts"]
  end
  subgraph Aevum["QDay Aevum testnet (44005)"]
    UNIT["FundUnit<br/>ERC-721 + IRegisterProjection"]
    SETTLE["FundSettlement<br/>IProjectionSettlement"]
    VER["RegistrarAttestation<br/>EIP-191 verifier"]
    TREAS["AsOfTreasury<br/>claim pools + capital calls"]
    TUSD["tUSD8<br/>EIP-3009 / EIP-2612"]
  end
  REG --> SIM
  SIM -- "attestation (proof)" --> RELAY
  RELAY -- "finalizeSettlement" --> SETTLE
  SIM -- "beginSettlement / initializeRegister" --> SETTLE
  SETTLE -- "verifyAdmission" --> VER
  SETTLE -- "append entry (sole writer)" --> UNIT
  TREAS -- "holderAsOf / isFinalAsOf" --> UNIT
  TREAS -- "openGapOf" --> SETTLE
  TREAS -- "receiveWithAuthorization / transfer" --> TUSD
  RELAY -- "payCapitalCall (LP's EIP-3009 auth)" --> TREAS
  APP --> UNIT & SETTLE & TREAS
  CLI --> UNIT & SETTLE & TREAS
```

| Contract | Role | Interface |
| --- | --- | --- |
| `FundUnit` | The ERC-721 itself; also stores the projection (append-only entries, strictly increasing `effectiveAt`) and enforces its invariants. Bound to one `registerId`. Rejects an `effectiveAt` more than 5 minutes past the block. | `IRegisterProjection` (`0x6309e170`) |
| `FundSettlement` | The only writer of the projection. Gap lifecycle (`beginSettlement` → `finalizeSettlement` / `cancelSettlement`), deadline within `settlementPeriod` (2 days), proof binding, replay protection. Settlement authority is an allow-list holding only the registrar key. | `IProjectionSettlement` (`0xf4a7d71b`) |
| `RegistrarAttestation` | Verifies the registrar's EIP-191 secp256k1 signature over the binding. | ERC8415-Kit `AttestationProofVerifier` |
| `AsOfTreasury` | Distribution claim pools keyed by `(tokenId, recordDate)`, capital calls keyed by `callInstant`. Pays and collects in tUSD8 by `holderAsOf`, only when `isFinalAsOf` is true and no gap is open. | Application |
| `WatchtowerFreshnessLayer` | Freshness classes (`STALE` badge). Shell only; roadmap. | Application |

## 2. Roles and permissions (least privilege)

```mermaid
flowchart TB
  GP["GP / fund manager"] -- "mint units, declareDistribution,<br/>declareCapitalCall" --> T[AsOfTreasury / FundUnit]
  ADM["Fund administrator<br/>(registrar key)"] -- "initializeRegister, beginSettlement,<br/>sign attestations, cancel after deadline" --> S[FundSettlement]
  LPA["LP-A (seller)"] -- "transfer, claim own distribution,<br/>sign EIP-3009 for own call" --> T
  LPB["LP-B (buyer)"] -- "hold and re-trade freely" --> U[FundUnit]
  R["Relayer (no privilege)"] -- "finalizeSettlement, payCapitalCall<br/>(submits others' signatures)" --> S & T
  AUD["Auditor (no key)"] -- "holderAsOf / isFinalAsOf / openGapOf" --> U
```

- `isSettlementAuthority` is true **only** for the registrar key. The token holder, the buyer, the GP and the relayer are all refused (`NotSettlementAuthority`). The demo checks all four.
- `finalizeSettlement` is open to anyone. The proof binds chain, contract, token, gap, expected holder, snapshot, previous and new commitment, version and `effectiveAt`, so the relayer cannot change what is admitted.
- A gap can be cancelled only by its initiator and only after its deadline. Cancelling leaves the projection unchanged.
- Capital-call authorizations are scoped: the EIP-3009 nonce must equal `capitalCallNonce(tokenId, instant, payer, salt)`, which binds the treasury address and chain, and `receiveWithAuthorization` can only be pulled by the treasury itself, so a signature cannot be front-run into a plain transfer.

## 3. Core workflow

```mermaid
sequenceDiagram
  autonumber
  participant GP
  participant A as LP-A
  participant B as LP-B
  participant ADM as Registrar
  participant R as Relayer
  participant U as FundUnit
  participant S as FundSettlement
  participant T as AsOfTreasury
  GP->>U: mint #1 to A
  ADM->>S: initializeRegister(E1: A @ t0, proof)
  S->>U: append E1
  A->>U: transferFrom(A, B)  (ownerOf = B at once)
  ADM->>S: beginSettlement(#1, expected B, deadline)
  GP->>T: declareDistribution(#1, recordDate, 0.10, GP's EIP-3009 auth)
  GP->>T: declareCapitalCall(callInstant, 0.25)
  B-->>T: claimDistribution → revert NotFinal
  ADM-->>R: attestation for E2 (A→B @ e2 > callInstant)
  R->>S: finalizeSettlement(E2, proof)
  S->>U: append E2, close gap → recordDate and callInstant become FINAL
  B-->>T: claimDistribution → revert WrongHolder
  A->>T: claimDistribution → 0.10 tUSD8 to A
  A-->>R: EIP-3009 ReceiveWithAuthorization (0.25, scoped nonce)
  R->>T: payCapitalCall(#1, callInstant, A, salt, auth) → A pays, gaslessly
  ADM->>S: beginSettlement + R finalize E3 (heartbeat, B confirmed)
```

The same transfer moves money both ways: A receives the 0.10 distribution and pays the 0.25 call, because both instants fall before the register confirmed the transfer. A naive `ownerOf` design would pay B and charge B instead.

### Payment rules inside one transaction

| Action | Checks, in the same transaction |
| --- | --- |
| `claimDistribution(tokenId, recordDate)` | pool exists and is unclaimed → `isFinalAsOf(tokenId, recordDate)` → `holderAsOf(...) == msg.sender` → `openGapOf(tokenId) == 0` → state written, then `transfer` |
| `payCapitalCall(tokenId, callInstant, payer, salt, auth)` | call exists and is unpaid → `isFinalAsOf` → `holderAsOf == payer` → no open gap → nonce scope → state written → `receiveWithAuthorization` → forward to GP |

### Badge states

| Badge | Condition | What happens to money |
| --- | --- | --- |
| `FINAL` | `firstEntry.effectiveAt <= t < latestEntry.effectiveAt` | Pool can be claimed and call can be paid by the as-of holder |
| `PROVISIONAL` | `t` at or after the latest entry | Money waits in the pool; payments revert `NotFinal` |
| Contested | a gap opened at or before `t` is still open | Payments revert `Contested` |
| `STALE` (roadmap) | heartbeats stopped | Pool moves to the dispute path |

## 4. QDay platform integration

| Platform feature | How it is used | Where |
| --- | --- | --- |
| Aevum testnet (44005), Shanghai EVM | All contracts compiled with solc 0.8.24, `evm_version = shanghai` (no Cancun opcodes). | `contracts/foundry.toml` |
| tUSD8 (`0x4565…3483`, 6 decimals) | Settlement currency for distributions and capital calls. | `AsOfTreasury`, `scripts/scenario.ts` |
| EIP-3009 `receiveWithAuthorization` | GP funds a pool and LPs pay calls by signature; the relayer pays gas (the testnet has no bundler or paymaster). EIP-712 domain read from the token: `tUSD8`, version `2`. | `AsOfTreasury.collect`, `services/relayer`, `scenario.ts#authorize` |
| ERC-8415 via ERC8415-Kit | `IRegisterProjection` on the ERC-721, `ProjectionSettlement` as source authority, `AttestationProofVerifier` for proofs. | `contracts/lib/erc8415-kit`, `contracts/src` |
| Legacy transactions | Every transaction is type 0 with an explicit gas price. | `scripts/lib/chain.ts`, relayer |
| `eth_getLogs` 1,000-block limit | Log queries are paged in 1,000-block windows. | `packages/shared#getLogsPaged` |

### API example: relaying a capital call

The LP signs an EIP-3009 authorization in the browser; the relayer submits it:

```http
POST http://localhost:8788/eip3009/receive
content-type: application/json

{
  "tokenId": "1", "instant": "1796962399",
  "payer": "0xLP_A…", "salt": "0x…32 bytes…",
  "validAfter": "0", "validBefore": "1796966000",
  "nonce": "0x…capitalCallNonce(tokenId, instant, payer, salt)…",
  "v": 27, "r": "0x…", "s": "0x…"
}
→ 202 { "hash": "0x…" }
```

The relayer simulates first and refuses anything that would revert, so it never spends gas on a bad authorization.

## 5. Known constraints

- **The explorer cannot verify sources.** `deployments/44005/addresses.json`, `commit.txt` and `tx-hashes.md` record what was deployed, from which commit, and every demo transaction.
- **RPC instability.** During the build window the public RPC stalled for several minutes; `eth_getTransactionCount`, `eth_gasPrice` and `eth_sendRawTransaction` hung while reads still worked. The scripts bound those calls, fall back to a local nonce ledger and a fixed 2 gwei gas price, and bound receipt waits.
- **Faucet budget.** One claim of 1 tQDAY + 5 tUSD8 per Discord account. The demo sizes amounts to fit: distribution 0.10, call 0.25 per unit; `scenario.ts` distributes gas from the GP to the other roles.
- **One open gap per token** (Kit behaviour); no supersession.
- **No clawback.** If the administrator vetoes a transfer, money already moved is a matter for the transfer agreement; the protocol leaves the projection unchanged.
- **HTTPS RPC only**, no WebSocket; the UI polls.

## 6. Roadmap

1. Deploy `WatchtowerFreshnessLayer` (EIP-712 heartbeats with key rotation) so the head is marked `STALE` when the administrator stops responding, and route pools to a dispute path.
2. Replace the single registrar EOA with a smart account holding scoped session keys and spend limits, plus multi-signer attestations.
3. Wire the ERC8415-Kit conformance suite into `contracts/test/conformance` and the invariant handlers into `contracts/test/invariant`.
4. Make the `registrar-sim` HTTP actions real (ratify, veto, heartbeat, stop) and have the relayer poll it for proofs.
5. Per-unit pro-rata pools for multi-unit holders, and ERC-8004 identity for LPs and administrators.
6. Mainnet (February): production administrator integration, audited contracts, and fund-administrator onboarding.
