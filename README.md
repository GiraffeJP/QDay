# Point-in-Time Capital Accounts

**ERC-8415 on QDay: pay private-fund distributions and collect capital calls in tUSD8 from whoever the partnership register confirms *as of* the record date, not whoever holds the token right now.**

Aevum Builder Challenge #1 · live on the QDay Aevum testnet (chain 44005) with tUSD8 · team: Michael Yip & Austin Cao · contact: GitHub [@GiraffeJP](https://github.com/GiraffeJP)

Private-fund units change hands on-chain in one block. The partnership register confirms that transfer weeks later — or refuses it. A distribution or capital call dated inside that window still needs an owner: `ownerOf` answers "who holds now", never "who was on the register then, and will that answer survive a later correction".

This project applies ERC-8415 (a draft; the upstream PR is not merged)'s as-of projection to a fund's cashflows in **tUSD8** on the **QDay Aevum testnet (chain 44005)**. Payments are attributed with `holderAsOf`, released only when `isFinalAsOf` is true, and frozen while `openGapOf` is non-zero.

- Design document: [`doc/overview.md`](doc/overview.md)
- Architecture: [`doc/architecture.md`](doc/architecture.md)
- Demo shot list: [`doc/demo-script.md`](doc/demo-script.md)
- Submission write-up: [`doc/submission.md`](doc/submission.md)
- Demo video: [`doc/demo.md`](doc/demo.md)
- Repo map: [`doc/layout.md`](doc/layout.md)

## The two clocks

A unit transfer involves three different times. The trade date is on-chain: `ownerOf` changes in a block. The record date is the administrator's: the transfer is entered into the partnership register weeks later, or rejected. The event date is the fund's: a distribution has a record date, a capital call an effective instant.

The event date routinely falls after the trade date and before the register catches up. This project makes that interval explicit and payable:

| Query | Question | Money it gates |
| --- | --- | --- |
| `holderAsOf(tokenId, t)` | Who was on the register at `t`? | Who may claim a distribution, who owes a call |
| `isFinalAsOf(tokenId, t)` | Will that answer survive? | Whether a claim pool may be released |
| `openGapOf(tokenId)` | Is a correction in flight? | Application policy: no payout while contested |

Finality is one comparison: `isFinalAsOf(tokenId, t)` is true iff `firstEntry.effectiveAt <= t < latestEntry.effectiveAt`. A later entry closes the earlier interval; an open gap never un-settles an instant that was already final. This repo additionally refuses to pay while a gap is open — an application policy checked inside the payment transaction, not a property of the standard.

## What is implemented

| Area | State |
| --- | --- |
| `FundUnit` | ERC-721 that implements `IRegisterProjection` itself (selector `0x6309e170`), append-only entries, entry-per-version, as-of lookup, finality check, admission offset cap |
| `FundSettlement` | `IProjectionSettlement` (`0xf4a7d71b`), registrar-only gap lifecycle, deadline and settlement period, EIP-191 attestation verification, atomic admission, permissionless finalize |
| `RegistrarAttestation` | Kit's `AttestationProofVerifier`: one attestor, profile id, secp256k1 over the binding digest |
| `AsOfTreasury` | Distribution pools keyed `(tokenId, instant)`, capital calls keyed `instant`, EIP-3009 collection, nonce scoped to one call, CEI ordering |
| Frontend | Four pages, real contract reads and writes; every direct write is simulated before it is sent (the relayer simulates on its side); legacy transactions, explorer links |
| `registrar-sim` | Off-chain register: signs attestations, opens gaps, sends heartbeats, can veto or stop responding |
| `relayer` | Permissionless `finalizeSettlement` relaying plus EIP-3009 gas sponsorship, no admin endpoints |
| `scripts/` | `gen-accounts`, `fund-wallets`, `deploy`, `seed`, `demo` (scenario driver writes the tx-hash evidence file) |
| Tests | 19 passing: gap lifecycle and authority, end-to-end attribution, treasury refusal paths, interface conformance, and four projection invariants |

Not implemented, and not claimed by the demo: the watchtower freshness layer (`STALE`) and mounting the Kit's own conformance suite. See [Known limits](#known-limits).

## Architecture

```mermaid
flowchart LR
  subgraph offchain[Off-chain]
    SIM[registrar-sim<br/>holds REGISTRAR_KEY]
    REL[relayer<br/>no privileges]
    APP[Web app<br/>GP / LP / auditor]
  end

  subgraph chain[QDay Aevum 44005]
    UNIT[FundUnit<br/>ERC-721 + projection]
    SET[FundSettlement<br/>only writer of the projection]
    VER[RegistrarAttestation]
    TRS[AsOfTreasury<br/>pools + attribution]
    TOK[tUSD8<br/>EIP-3009 + EIP-2612]
  end

  SIM -- signed admission --> REL
  REL -- finalizeSettlement --> SET
  APP -- declare / claim / pay --> TRS
  APP -- read projection --> UNIT
  SET -- initialize / admit --> UNIT
  SET -- verifyAdmission --> VER
  TRS -- holderAsOf, isFinalAsOf, openGapOf --> UNIT
  TRS -- receiveWithAuthorization --> TOK
  TRS -- transfer --> TOK
```

The register's source authority *is* `FundSettlement`: `FundUnit` accepts entries from nobody else. `AsOfTreasury` never writes the projection; it reads three answers inside one transaction, then moves money.

## Live deployment

Deployment evidence lives in [`deployments/44005/`](deployments/44005) — the explorer cannot verify contract sources, so `addresses.json`, `commit.txt` and `tx-hashes.md` are the record.

| Contract | Address | Deployment tx |
| --- | --- | --- |
| `RegistrarAttestation` | [`0xd891…9b6c`](https://explorer-test.qday.info/address/0xd891d4937d36086d929bc4f6b02e4ac716eb9b6c) | [`0x3c36…445d`](https://explorer-test.qday.info/tx/0x3c363bc38d388c6b9eefca69bcb2cf8b64cbfea39d36638191b0e64b8151445d) |
| `FundUnit` | [`0x8af6…069d`](https://explorer-test.qday.info/address/0x8af6ccb4ffee0d1e777e6bb07cb93e62670c069d) | [`0x1740…0009`](https://explorer-test.qday.info/tx/0x1740d3451ca7f2b8e11717448bd1b3f84a682f7a140c345c142e905fdc0b0009) |
| `FundSettlement` | [`0x2748…0f99`](https://explorer-test.qday.info/address/0x27480fc64e39817e62e864d6bd21252923b20f99) | [`0x1b95…75c1`](https://explorer-test.qday.info/tx/0x1b95a2dc2c54822bf0d19c239e9e53f2cf93d6874d10019756b31e8946a775c1) |
| `AsOfTreasury` | [`0x9bc7…c38e`](https://explorer-test.qday.info/address/0x9bc7f30bad7dba7bcbab98558e0ceef114f9c38e) | [`0x3096…f73f`](https://explorer-test.qday.info/tx/0x3096834e5117bf2810c7f2c4b6b3f5b6c70446ad9af6aeebd3c38366fd88f73f) |
| `registerId` | `0x34547114924df09ac495a22eac022c3c09ece1970ae96cc609af17cc39015930` | — |

Deployed 2026-12-11 from commit [`6050061`](deployments/44005/commit.txt); every demo step's hash is in [`tx-hashes.md`](deployments/44005/tx-hashes.md).

Explorer: <https://explorer-test.qday.info> · RPC: `https://rpc-test.qday.info` (HTTPS only, no WebSocket) · tUSD8: `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals, EIP-712 domain `tUSD8` version `2`).

### Sepolia rehearsal

The same four contracts were also deployed and run on Ethereum Sepolia, with PYUSD standing in for tUSD8 (same EIP-3009 interface, 6 decimals). There the sources are verified on Sourcify, and the run is the one shown in the [demo video](doc/demo.md). That run was driven by an earlier version of the demo script; the evidence is in [`deployments/11155111/`](deployments/11155111).

| Contract | Sepolia address (Sourcify exact match) |
| --- | --- |
| `RegistrarAttestation` | [`0x545e…899b`](https://repo.sourcify.dev/11155111/0x545e357a065fd28d9fd6151d512012f17837899b) |
| `FundUnit` | [`0xc5b3…385c`](https://repo.sourcify.dev/11155111/0xc5b32f1242bf0493d8cedf390e0a3fe2eb87385c) |
| `FundSettlement` | [`0x33de…6c46`](https://repo.sourcify.dev/11155111/0x33deef32dfbbc61c0e5d773f646abfbf90c86c46) |
| `AsOfTreasury` | [`0x3c15…def5`](https://repo.sourcify.dev/11155111/0x3c158ac1dac95f2695ba1ceade894f075144def5) |

## Quick start

Prerequisites: Node 22+, pnpm, Foundry (`forge`). The chain is Shanghai — no Cancun opcodes.

```bash
pnpm install
pnpm test                                # forge test
pnpm build:contracts                     # forge build + regenerate ABIs into packages/contracts-ts

pnpm demo:app                            # click-through demo, no wallet and no network
pnpm dry-run                             # full pipeline on anvil + mock tUSD8, no faucet needed
pnpm gen:accounts                        # role keys -> .env (never committed)
pnpm fund:wallets                        # prints addresses and balances
# claim tQDAY + tUSD8 from the Discord faucet for each address (1 tQDAY + 5 tUSD8 per address)
pnpm run deploy                          # deploy with viem -> deployments/44005 + .env
pnpm seed                                # mint #1-#4 to LP-A, first register entry each
pnpm demo                                # run the whole scenario, write tx-hashes.md
```

Frontend and services:

```bash
pnpm --filter @fund/app dev              # http://localhost:5173
pnpm --filter @fund/registrar-sim dev    # http://localhost:8787
pnpm --filter @fund/relayer dev          # http://localhost:8788
pnpm up                                  # or: docker compose up --build
```

### Click-through demo

`pnpm demo:app` serves the same four pages against an in-memory chain: no RPC, no wallet, no signatures. Pick a role in the banner (GP, Registrar, LP-A, LP-B, Relayer) and the panels accept the actions that role is allowed to take; the ones that should fail show the contract's own error name (`NotFinal`, `WrongHolder`, `Unavailable`). State lives in the tab's `sessionStorage`, so a reload keeps the walkthrough. Time inputs are prefilled with instants that sit inside the register gap, so the scenario can be clicked through in order without typing.

This is a demonstration aid, not evidence: nothing is signed and no transaction exists. On-chain claims rest only on [deployments/44005](deployments/44005) and the explorer.

### Deployment path

`deploy` and `seed` drive the chain through viem, using the artifacts `forge build` produces; `contracts/script/Deploy.s.sol` and `Seed.s.sol` mirror the same sequence as Foundry scripts. `pnpm dry-run` runs the whole thing — anvil on chain 44005, a mock tUSD8, deploy, seed, demo — and restores `.env` and `deployments/44005/` afterwards, so the pipeline can be checked without faucet funds.

`VITE_*` values are compile-time: after changing an address, rebuild the app (or its Docker image).

## Environment variables

| Variable | Used by | Meaning |
| --- | --- | --- |
| `RPC_URL` | all | `https://rpc-test.qday.info` |
| `CHAIN_ID` | all | `44005` |
| `TUSD8_ADDRESS` | deploy, scripts | settlement currency |
| `GP_KEY` | deploy, seed, demo | manager key: declares distributions and calls, funds them |
| `REGISTRAR_KEY` | deploy, registrar-sim | settlement authority: opens gaps, signs attestations, heartbeat |
| `LP_A_KEY`, `LP_B_KEY` | seed, demo | seller and buyer in the scenario |
| `RELAYER_KEY` | relayer, demo | privilege-less gas sponsor |
| `FUND_UNIT_ADDRESS`, `FUND_SETTLEMENT_ADDRESS`, `AS_OF_TREASURY_ADDRESS` | services, scripts | written by `pnpm run deploy` |
| `VITE_*_ADDRESS` | app | same addresses, injected at build time |
| `VITE_SIM_URL`, `VITE_RELAYER_URL` | app | browser-reachable service URLs |
| `REGISTRAR_SIM_URL`, `RELAYER_POLL_MS`, `RELAYER_TOKEN_IDS` | relayer | where to pull signed admissions, how often, for which units |

Secrets live only in `.env` (gitignored); `.env.example` holds public values.

## The scenario

One fund, one unit class, four tokens; token `#1` moves from LP-A to LP-B while the register lags.

| Instant | Register | Chain | Observable |
| --- | --- | --- | --- |
| `t0` | E1 confirms LP-A | issuance | `holderAsOf(t0) = A` |
| — | — | A transfers #1 to B | `ownerOf = B`, projection unchanged |
| `t0+60` | none | GP declares a 0.10 distribution | `holderAsOf = A`, `isFinalAsOf = false` |
| `t0+120` | none | GP declares a 0.25 capital call | attributed to A, provisional |
| `t0+240` | E2 admits A→B | relayer finalizes | instants `t0+60` and `t0+120` become final together |
| `t0+300` | E3 confirms B (heartbeat) | relayer finalizes | `t0+240..t0+300` final, after it still provisional |

Before E2 lands, B's claim reverts (`NotFinal`) and the money stays in the `(tokenId, t0+60)` pool. After E2, A claims 0.10 and pays 0.25 — the same transfer moves money in both directions.

## Testing

```bash
pnpm test          # 19 tests; the invariant suite takes most of the time
pnpm build:contracts && pnpm -r build
pnpm dry-run       # deploy + seed + scenario against anvil, then restores state
```

- `contracts/test/unit/FundSettlement.t.sol` — authority allow-list, one open gap per unit, cancel only by initiator strictly after the deadline, cancellation leaves ownership and projection untouched.
- `contracts/test/unit/FundCashflow.t.sol` — end-to-end: transfer, provisional distribution, refused claim by the wrong holder, finalize, claim, scoped EIP-3009 capital call, final balances.
- `contracts/test/unit/AsOfTreasuryGuards.t.sol` — every refusal the README promises: a claim while another gap is open (`Contested`), double claim, the current owner claiming a register date, a replayed EIP-3009 nonce, a future record date, a zero amount.
- `contracts/test/conformance/InterfaceConformance.t.sol` — the documented interface ids `0x6309e170` and `0xf4a7d71b`, ERC-721/ERC-165, and the unit ↔ settlement wiring.
- `contracts/test/invariant/FundUnitInvariant.t.sol` — a handler that only writes through `beginSettlement` + `finalizeSettlement`; 256 runs then assert append-only entries, strictly increasing instants, the finality comparison, and at most one open gap.

## Platform constraints

Recorded because they shaped the design, not as complaints:

- Explorer contract verification is unavailable — deployment evidence is committed to the repo instead.
- No bundler or paymaster: both directions of payment go through EIP-3009 `receiveWithAuthorization`, signed by the payer and submitted by a privilege-less relayer. The signature is bound to the fund contract, so it cannot be front-run into a plain transfer.
- `eth_getLogs` is capped at 1,000 blocks per call; clients page.
- Transactions are sent as `legacy`; EVM is Shanghai.
- Faucet limits (5 tUSD8 per address) set the demo amounts: 0.10 per unit distribution, 0.25 per unit call, 0.60 transfer price.

## Known limits

- **Watchtower freshness (`STALE`) is not implemented.** `WatchtowerFreshnessLayer` is a stub and the timeline badge currently distinguishes `FINAL` from `PROVISIONAL` only. The demo does not show `STALE`.
- **`registrar-sim` keeps pending attestations in memory.** A restart drops unsigned proofs; chain state is unaffected.
- **The Kit's own conformance suite is not vendored.** `test/conformance` verifies the interface ids and wiring instead; the upstream suite is pinned with the Kit and would be mounted next.
- **Clawback is out of scope.** Cancelling a settlement closes the dispute but leaves ownership and the projection untouched; unwinding the trade is a matter for the transfer agreement.
- **Plain EOAs, no smart accounts.** Session keys and spend caps are roadmap, not present.

## Roadmap

1. Watchtower freshness layer: EIP-712 heartbeats, key rotation, `UNKNOWN / STALE / FRESH_PENDING / REORG_SAFE`, and the timeline badge that depends on it.
2. Mount the Kit's own conformance suite next to the interface checks and the projection invariants.
3. Persist the registrar's off-chain register, and rotate the attestor key behind the profile.
4. ERC-4337 smart accounts with scoped session keys and per-period spend caps for LP payouts.
5. Mainnet readiness: verified sources where the explorer allows it, role separation between manager and administrator, and a second settlement profile for partial fills.

## Team

Michael Yip & Austin Cao · contact: GitHub [@GiraffeJP](https://github.com/GiraffeJP)

## License

[CC0 1.0 Universal](LICENSE). The vendored ERC8415-Kit is also CC0 (`contracts/lib/erc8415-kit/LICENSE`); every Solidity file in this repository carries `SPDX-License-Identifier: CC0-1.0`. The contracts on Aevum and Sepolia were compiled before the SPDX lines were switched from MIT to CC0-1.0; that comment is the only source difference, so their code is the same but the compiler's metadata hash differs from a fresh build.
