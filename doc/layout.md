# Repository layout

```text
QDay/
├── README.md                    # Submission entry point: problem, architecture, live deployment, reproduction steps
├── .env.example                 # Public values (RPC, token addresses); private keys are never committed
├── package.json                 # Root tasks: build / test / gen:accounts / deploy / seed / demo / demo:app / dry-run / up
├── pnpm-workspace.yaml          # TypeScript workspace members
├── compose.yaml                 # app + registrar-sim + relayer as one stack
├── hackathon.md                 # Challenge information
├── doc/
│   ├── overview.md              # Design document
│   ├── layout.md                # This file
│   ├── architecture.md          # System diagrams: roles × contracts × money flows
│   ├── demo-script.md           # Three-minute storyboard, following the pacing in overview.md
│   ├── demo.md                  # Demo video page (recording in media/)
│   └── submission.md            # DoraHacks submission text
├── contracts/                   # Foundry project
│   ├── foundry.toml             # evm_version = "shanghai"
│   ├── src/
│   │   ├── FundUnit.sol         # ERC-721 + IRegisterProjection (0x6309e170) + invariant checks
│   │   ├── FundSettlement.sol   # IProjectionSettlement (0xf4a7d71b), the projection's sole writer
│   │   ├── AsOfTreasury.sol     # Distribution pools and capital-call attribution, three reads per payment, receipts
│   │   ├── RegistrarAttestation.sol
│   │   ├── WatchtowerFreshnessLayer.sol   # Roadmap: freshness layer (not deployed)
│   │   └── interfaces/          # Early drafts of the standard interfaces; deployed code uses the Kit's
│   ├── test/
│   │   ├── unit/                # Gap lifecycle and authority, end-to-end cashflows, treasury refusal paths
│   │   ├── invariant/           # Append-only, strictly increasing effectiveAt, finality rule, one open gap
│   │   ├── conformance/         # Interface ids, ERC-721 / ERC-165, unit ↔ settlement wiring
│   │   └── mocks/               # MockTUSD8 for local dry runs
│   └── lib/
│       ├── erc8415-kit/         # ERC8415-Kit, vendored at a pinned commit (the standard is a draft)
│       └── forge-std/
├── packages/
│   ├── contracts-ts/            # ABIs generated from forge build: the single source of ABIs for TypeScript
│   └── shared/                  # Domain view models, paged getLogs, EIP-3009 types
├── app/                         # Vite + React SPA, four screens
│   ├── index.html
│   ├── Dockerfile
│   ├── vite.config.ts
│   └── src/
│       ├── main.tsx
│       ├── App.tsx              # Router: one route per screen
│       ├── pages/               # One folder per screen; private components stay in the folder
│       │   ├── console/         # Fund Console (GP)
│       │   ├── portal/          # LP Portal (LP-A / LP-B)
│       │   ├── registrar/       # Registrar Adapter (simulator controls)
│       │   └── timeline/        # Timeline (no sign-in, auditor)
│       ├── components/          # Shared across screens: Badge
│       └── lib/                 # Chain access, click-through demo chain (demo.ts), contract error names, roles
├── services/                    # Two headless services, the two non-human roles
│   ├── registrar-sim/           # Fund administrator simulator: attestations, heartbeats, stop mode;
│   │                            #   serves a read-only "register" endpoint for the relayer
│   └── relayer/                 # Unprivileged: relays finalizeSettlement and EIP-3009 payments; own key, no admin endpoints
├── scripts/
│   ├── gen-accounts.ts          # Generates the role keys and addresses into .env (never committed)
│   ├── fund-wallets.ts          # Prints each role's balances against the faucet allowance
│   ├── deploy.ts                # Deploys the contracts and writes deployments/44005/
│   ├── seed.ts                  # Mints units #1–#4 to LP-A and submits each first register entry
│   ├── scenario.ts              # Demo driver: runs the overview's sequence step by step, records every tx hash
│   ├── dry-run.sh               # deploy → seed → demo on anvil with a mock tUSD8, then restores state
│   └── verify-sourcify.sh       # Verifies deployed sources on Sourcify (used for the Sepolia rehearsal)
└── deployments/
    ├── 44005/                   # Aevum live deployment: addresses.json, commit.txt, tx-hashes.md
    └── 11155111/                # Sepolia rehearsal of the same contracts, Sourcify-verified, with the demo recording's run
```

## app/src/pages in detail

One folder per screen; the route mounts `XxxPage.tsx`, and private components and hooks stay in the folder. Anything shared moves up to `components/`.

```text
app/src/pages/
├── console/
│   ├── ConsolePage.tsx          # Open the fund, issue units, declare distributions and capital calls, in-flight list
│   ├── DeclareDistribution.tsx
│   ├── DeclareCapitalCall.tsx
│   └── InFlightList.tsx
├── portal/
│   ├── PortalPage.tsx           # Positions (confirmed and in flight apart), claim, pay, transfer
│   ├── ClaimPanel.tsx
│   ├── CallDuePanel.tsx
│   └── ReceiptCompare.tsx       # Two receipts side by side: holderAsOf versus ownerOf
├── registrar/
│   ├── RegistrarPage.tsx        # Ratify / veto, choose effectiveAt, heartbeat, stop responding
│   └── RatifyVetoPanel.tsx      # The ratify / veto / heartbeat / stop / resume actions
└── timeline/
    ├── TimelinePage.tsx         # No sign-in
    ├── ChainClock.tsx           # The chain's clock, in seconds
    ├── RegisterClock.tsx        # The register's clock
    ├── DisputeWindow.tsx        # Shading from openedAt
    └── useProjectionHistory.ts  # Reads the register entries and the open gap
```

Badge is shared (Timeline's `FINAL` / `PROVISIONAL` / `STALE` and the LP Portal's pool states both use it), so it lives in `src/components/`.

## The layers

Top level. The README is the reviewer's first stop and must stand on its own: the problem in one sentence, the architecture, deployment addresses and transaction hashes, and copyable reproduction steps. `.env.example` holds only public values; `gen-accounts.ts` generates the keys into `.env`. The root `package.json` defines the tasks, so reproduction is a short list of commands. `compose.yaml` packages the three runtime units together, the Docker delivery option the submission rules allow.

`doc/`. Design documents. `overview.md` is the source; `architecture.md` adds the diagrams the judging asks for; `demo-script.md` expands the overview's three-minute pacing into a storyboard. When the implementation departs from the documents, change one or the other; never leave a silent difference.

`contracts/`. Foundry project; the contracts match the overview's contract table. The deployed contracts import the standard interfaces from the vendored Kit, whose selectors must not change. Each test layer has its own target: `unit/` covers behavioural promises, `invariant/` the projection invariants, and `conformance/` checks the documented interface ids and the unit ↔ settlement wiring (the Kit's full suite is not vendored yet).

`packages/`. `contracts-ts` is generated and never edited by hand; the root tasks regenerate it. `shared` handles the platform limits once: paged `eth_getLogs` and EIP-3009 types, plus the domain view models (entry, gap, badge rules). The app and the services both use it.

`app/`. Vite + React SPA, four screens matching the overview's front-end section. The chain access layer is `lib/`, not the usual `services/`, so it is not confused with the top-level `services/`.

`services/`. Two processes; the folder boundary is the permission boundary. `registrar-sim` holds the administrator's key: it signs attestations, sends confirming entries (heartbeats) on a schedule, can be told to stop responding, and serves a read-only "register" endpoint so the register really is off chain; "stop responding" is the demo's `STALE` segment. `relayer` holds an unprivileged key and relays EIP-3009 authorizations, paying gas; it has no admin endpoints, so code review can confirm that anyone may submit and that submitting grants no rights.

`scripts/`. `gen-accounts.ts` generates the role keys; `fund-wallets.ts` checks balances against the faucet allowance (5 tUSD8 and 1 tQDAY per address); `deploy.ts` deploys and records the evidence; `seed.ts` issues the units and the first register entries; `scenario.ts` drives the whole demo in the overview's order and prints every transaction hash with its explorer link; `dry-run.sh` repeats the pipeline on anvil without spending testnet funds.

`deployments/`. Deployment evidence is committed: `addresses.json` (addresses, registerId, profile parameters such as settlementPeriod and the look-ahead limit), `commit.txt`, and `tx-hashes.md`. The Aevum explorer cannot verify sources yet, so on Aevum these files are the evidence; the Sepolia rehearsal of the same contracts is also verified on Sourcify. The README's address table refers to them.

## Where the design terms live

| Term in `overview.md` | Location |
| --- | --- |
| The contracts | `contracts/src/` |
| Standard interfaces (0x6309e170, 0xf4a7d71b) | `contracts/lib/erc8415-kit/` |
| Views of the three queries and badge rules | `packages/shared` |
| The four screens | `app/src/pages/{console,portal,registrar,timeline}/` |
| The roles | `app` (GP, LP-A, LP-B, auditor), `services/registrar-sim` (administrator), `services/relayer` (relayer) |
| The register is off chain and lags | The read-only register endpoint of `services/registrar-sim` |
| Heartbeat | `services/registrar-sim` heartbeat endpoint; `scenario.ts` stage 7 of 8 |
| Stop responding → `STALE` | The stop command of `services/registrar-sim` |
| Comparison mode's two receipts | `app/src/pages/portal/ReceiptCompare.tsx`; `scenario.ts` stage 8 of 8 |
| Profile parameters (settlementPeriod, look-ahead limit) | Set by `scripts/deploy.ts`, recorded in `deployments/<chainId>/addresses.json` |
| Funding within the faucet allowance | `scripts/fund-wallets.ts` |
| Deployment addresses, commit, transaction hashes | `deployments/<chainId>/` and the README |

## Reproduction path

```text
pnpm build:contracts && pnpm test
  → pnpm gen:accounts → fund the GP address
  → pnpm run deploy          (writes deployments/44005/)
  → pnpm seed                (units #1–#4 and their first register entries)
  → pnpm demo                (writes tx-hashes.md)
  → docker compose up --build (app + registrar-sim + relayer)
```

Every step's output (addresses, hashes) lands in `deployments/44005/`, and the README refers to the same path. `pnpm dry-run` runs the same path on anvil, and `pnpm demo:app` is a click-through version with no network.

## Naming and settled choices

- `pages/`, not `screens/`: the usual React convention.
- The app's chain access layer is `lib/`, not `services/`, to avoid clashing with the top-level `services/`.
- `packages/contracts-ts` is generated and never edited by hand.
- Foundry for the contracts: invariant and conformance tests are a focus. If the toolchain had to change, only the inside of `contracts/` would change.
- ERC8415-Kit is vendored at a pinned commit (the standard is a draft and the upstream PR is unmerged).
- Private keys are never committed: `.env.example` holds only public values, and `gen-accounts.ts` writes the keys into `.env`.
- Whether the app connects a real wallet or uses demo burner keys is a product decision inside `app/` and does not affect this layout.
