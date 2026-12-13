# Architecture

Status: written against the code in this repository, not the plan. Where the two disagree, the code is described and the gap is named in [Known limits](../README.md#known-limits).

## 1. Roles and key boundaries

Six roles, five keys. The auditor has no key and no login.

| Role | Key | What it may do | Why the boundary matters |
| --- | --- | --- | --- |
| GP / fund manager | `GP_KEY` (EOA) | `mint`, `declareDistribution`, `declareCapitalCall` | Holds the money, cannot touch the projection |
| Administrator | `REGISTRAR_KEY` (EOA, the simulator in the demo) | `initializeRegister`, `beginSettlement`, sign admissions, `cancelSettlement` after the deadline | The only settlement authority; allow-list, not ownership |
| LP-A | `LP_A_KEY` | Transfer the unit, claim its distribution, pay its call | Confirmed holder for the contested instants |
| LP-B | `LP_B_KEY` | Buy, hold, transfer again | `ownerOf` already theirs, `holderAsOf` not yet |
| Relayer | `RELAYER_KEY` | Submit `finalizeSettlement`, submit EIP-3009 authorizations | No privilege: verification never reads `msg.sender` |
| Auditor | none | Read `holderAsOf`, `isFinalAsOf`, `openGapOf` | No login, no state change |

`FundSettlement.isSettlementAuthority(tokenId, account)` is an allow-list built at deploy time from a single address. It never consults ownership, and `FundUnit` rejects entries from anyone but the settlement contract.

## 2. Contract graph

```mermaid
flowchart TD
  subgraph kit[ERC8415-Kit, vendored and pinned]
    RP[RegisterProjection]
    PS[ProjectionSettlement]
    AV[AttestationProofVerifier]
  end

  UNIT[FundUnit<br/>ERC-721 + projection]
  SET[FundSettlement]
  VER[RegistrarAttestation]
  TRS[AsOfTreasury]
  WATCH[WatchtowerFreshnessLayer<br/>stub]

  RP --> UNIT
  PS --> SET
  AV --> VER
  UNIT <-- sourceAuthority --> SET
  SET -- verifyAdmission --> VER
  TRS -- reads holderAsOf / isFinalAsOf / openGapOf --> UNIT
  TRS -- read openGapOf --> SET
  WATCH -. unimplemented .-> TRS
```

Deployment order and binding, as `pnpm run deploy` performs it (mirrored by `contracts/script/Deploy.s.sol`):

1. `RegistrarAttestation(profileId = keccak256("QDay fund attestation v1"), registrar)`.
2. `FundUnit(registerId, predictedSettlement, manager, maxFutureOffset = 5 minutes)` — the settlement address is predicted from the deployer nonce and checked.
3. `FundSettlement(unit, verifier, settlementPeriod = 2 days, registrar)` — asserts `projection() == unit`.
4. `AsOfTreasury(manager, tUSD8, unit, settlement)`.

`registerId = keccak256(abi.encode(chainid, manager, registrar, nonce))` binds the fund identity to the pair of keys that run it.

## 3. Data model

Two positions are exposed at once and cannot substitute for each other.

- **Tradeable position** — `ownerOf(tokenId)`. Moves in a block. Never frozen by a pending correction.
- **Confirmed holder** — `holderAsOf(tokenId, instant)`. Moves only when the register admits evidence.

An entry carries `holder`, `effectiveAt`, `supersededAt`, `recordCommitment`, `previousCommitment`, `registryReference` and `version`. Register content stays off-chain: the chain stores commitments and locators, not names or terms.

Four invariants are enforced inside `RegisterProjection`, which `FundUnit` inherits:

| # | Invariant | Enforcement |
| --- | --- | --- |
| 1 | Entries are append-only; the first entry has no predecessor | `initialize` writes version 1, `admit` only appends |
| 2 | Each version links the previous commitment | `CommitmentLinkBroken` |
| 3 | `effectiveAt` strictly increases | `EffectiveAtNotIncreasing` |
| 4 | A commitment is never reused within a token | `CommitmentReused` |

Finality is one comparison, and it never reverts:

```text
isFinalAsOf(tokenId, t) == (firstEntry.effectiveAt <= t && t < latestEntry.effectiveAt)
```

`entryAsOf` (and therefore `holderAsOf`) *does* revert for an instant before the first entry: the projection does not cover it.

## 4. Money flow

```mermaid
flowchart LR
  GP[GP] -- "EIP-3009 receiveWithAuthorization" --> TRE[AsOfTreasury]
  TRE -- "claimDistribution<br/>holderAsOf + isFinalAsOf + no open gap" --> A[Confirmed holder]
  A -- "EIP-3009 signature<br/>(nonce scoped to one call)" --> REL[Relayer]
  REL -- "payCapitalCall" --> TRE
  TRE -- "transfer" --> GP
```

Two directions, one attribution rule:

- **Distribution** — keyed `(tokenId, instant)`. The manager funds the pool at declaration time by signing an EIP-3009 authorization that pays the treasury. A claim reads three answers in one transaction: `isFinalAsOf` must be true, `holderAsOf` must be the caller, `openGapOf` must be zero. State is written before the external transfer, and the amount is the amount declared, not the contract balance.
- **Capital call** — keyed `instant`, amount per unit. `payCapitalCall(tokenId, instant, payer, salt, authorization)` requires `payer == holderAsOf(instant)` and `openGapOf(tokenId) == 0`, then collects from that holder and forwards to the manager. If B holds the token but A is still the confirmed holder, B cannot be charged and A cannot dodge.

The EIP-3009 nonce is not free-form for capital calls: the contract recomputes `keccak256(abi.encode(chainid, address(this), tokenId, instant, payer, salt))` and rejects a mismatch (`AuthorizationScopeMismatch`), so one signature cannot be replayed against another call. Used nonces are also tracked per payer.

## 5. Transfer lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant A as LP-A
  participant B as LP-B
  participant R as Administrator
  participant S as FundSettlement
  participant U as FundUnit
  participant L as Relayer

  Note over U: E1 confirms A (initializeRegister, version 1)
  A->>U: transferFrom(A, B, #1)
  Note over U: ownerOf = B, projection unchanged
  Note over U: GP declares a distribution dated between E1 and E2
  B->>U: claim? -> reverts NotFinal (money stays in the pool)
  R->>S: beginSettlement(#1, gapId, expected B, snapshot E1.commitment, deadline)
  R-->>L: signed admission (E2, effectiveAt)
  L->>S: finalizeSettlement(gapId, commitment, reference, effectiveAt, proof)
  S->>U: admit(E2)
  Note over U: instants before E2 become final together
  A->>U: claimDistribution -> holderAsOf is A -> paid
```

Rules that the code enforces and the demo exercises:

- **One open gap per token.** A second `beginSettlement` reverts (`GapAlreadyOpen`); there is no supersession. The gap's initiator is `msg.sender`, not a declared field.
- **Deadline inside the settlement period.** `deadline > openedAt` and `deadline - openedAt <= settlementPeriod` (`DeadlineOutOfRange`).
- **Two distinct bindings.** Genesis proofs carry version 1 and zeroed settlement/snapshot/previous fields; admission proofs carry version ≥ 2 and the settlement, snapshot and previous commitment. A proof for one cannot be replayed as the other.
- **Remote height is consumed once.** The verifier consumes the proof, so the same attestation cannot close two gaps.
- **Finalize is permissionless.** The verifier never reads `msg.sender`; relaying a proof admits the proof's entry, not the relayer's choice.
- **Cancel grants nothing.** Only the initiator, only strictly after the deadline. Ownership and projection are untouched; unwinding the trade is out of scope.

Failure modes worth naming:

| Situation | Behaviour |
| --- | --- |
| Claim before the register catches up | reverts `NotFinal`; funds stay in the pool |
| Claim while another correction is open | reverts `Contested` (application policy) |
| Wrong holder claims | reverts `WrongHolder` |
| Attestation for a different profile, chain, settlement or snapshot | reverts `ProofRefused` / `SnapshotInvalid` |
| Entry with `effectiveAt` too far ahead | reverts `EffectiveTimeTooFarAhead` (offset cap, 5 minutes) |
| Administrator goes silent | gap stays open until the deadline, then the initiator can cancel; the application keeps refusing payouts for that unit |

## 6. Services and boundaries

`services/registrar-sim` holds `REGISTRAR_KEY` and represents the off-chain register: it serves a read-only register endpoint, signs admission bindings with EIP-191, opens gaps for heartbeats, and can veto or stop responding. Its pending proofs are in memory; the chain is the source of truth.

`services/relayer` holds a privilege-less key and does two things: poll the simulator's register endpoint and submit `finalizeSettlement`, and submit EIP-3009 authorizations for capital calls. It has no admin endpoint, so "anyone can relay, relaying grants nothing" is checkable by reading one file.

The app has four routes: `console` (GP), `portal` (LP), `registrar` (administrator), `timeline` (auditor, no login). Every write is simulated with `simulateContract` before it is sent, then submitted as a legacy transaction with an explicit gas price.

## 7. Read path

`timeline` reads `entryCount`, then `entryAt` per version for the last 20 entries, plus `openGapOf` and `settlement(gapId)`, all pinned to one block number. Badges are derived locally: an entry with `supersededAt == 0` is `PROVISIONAL`, otherwise `FINAL`. `STALE` is defined in the shared types but never produced, because the freshness layer is not implemented.
