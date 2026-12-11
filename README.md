# 時點資本帳 · Point-in-Time Capital Accounts

**ERC-8415 on QDay: pay private-fund distributions and collect capital calls in tUSD8 from whoever the partnership register confirms *as of* the record date, not whoever holds the token right now.**

Aevum Builder Challenge #1 submission · built for the QDay Aevum testnet (chain 44005) and tUSD8 · live demo on Sepolia with PYUSD

> **Tested on Sepolia.** The live demo runs on the Ethereum Sepolia testnet, with PYUSD standing in for tUSD8. PYUSD has the same EIP-3009 `receiveWithAuthorization` interface and 6 decimals as tUSD8, so the same contracts and scripts run unchanged; deploying to the Aevum testnet is `pnpm run deploy && pnpm demo` with the default `CHAIN_ID=44005`. Addresses, verified sources and every demo transaction are under [Live deployment](#live-deployment).

---

## The problem

Private-fund units can now change hands on chain in one block, but the fund administrator records the transfer in the partnership register days or weeks later, and may refuse it. Distributions (with a record date) and capital calls (with a call instant) that fall inside that window still need an owner:

- Pay the distribution to the token holder, and the buyer receives money that legally belongs to the seller.
- Charge the capital call to the token holder, and the buyer pays an obligation that is still the seller's.
- Freeze the token until the register catches up, and you lose the point of on-chain units.

Today this is fixed by hand: the fund holds the money, someone compares the register with the transfer agreement, then pays out. An ERC-721 can only say who holds the token **now**; it cannot say who held it at a past instant **according to the register**, or whether that answer can still change.

## The solution

[ERC-8415](doc/overview.md) adds a register projection to the ERC-721: an append-only, strictly time-ordered list of register entries, each admitted only with the administrator's signed attestation. Three reads answer the questions money needs:

| Read | Question | Used for |
| --- | --- | --- |
| `holderAsOf(tokenId, t)` | Who did the register confirm at `t`? | Who is paid / who is charged |
| `isFinalAsOf(tokenId, t)` | Can that answer still change? | Whether a pool may be released |
| `openGapOf(tokenId)` | Is a change in flight right now? | Contested-window policy |

`AsOfTreasury` keys each distribution pool by `(tokenId, recordDate)` and each capital call by `callInstant`. Money only moves when the instant is final, no gap is open, and the payer or payee is `holderAsOf` at that instant. Until then the tUSD8 stays in the pool: not with the buyer, not refunded.

**One transfer, money in both directions.** LP-A sells unit #1 to LP-B. Before the register confirms it, the GP declares a 0.10 distribution and a 0.25 capital call. When the administrator ratifies the transfer, both instants become final at once: **LP-A** claims the 0.10 and **LP-A** pays the 0.25 (gaslessly, by EIP-3009 signature). LP-B, the current `ownerOf`, can neither claim nor be charged. A naive `ownerOf` design would get both wrong.

## How it works

```mermaid
flowchart LR
  A[LP-A] -- "transfer (instant)" --> U[FundUnit<br/>ERC-721 + ERC-8415 projection]
  ADM[Fund administrator] -- "open gap · sign attestation" --> S[FundSettlement]
  R[Relayer<br/>no privilege] -- "finalize with proof" --> S
  S -- "append entry" --> U
  GP -- "declare distribution / call<br/>(tUSD8 via EIP-3009)" --> T[AsOfTreasury]
  T -- "holderAsOf · isFinalAsOf · openGapOf" --> U
  T -- "pay / collect tUSD8" --> A
```

Full diagrams (components, roles, sequence, badge states) are in [`doc/architecture.md`](doc/architecture.md).

**Core workflow**

1. **Issue.** GP mints unit #1 to LP-A. The administrator admits the first register entry E1 (LP-A) with a signed proof.
2. **Trade.** LP-A transfers #1 to LP-B. `ownerOf` = LP-B immediately; `holderAsOf(now)` is still LP-A.
3. **Open a gap.** Only the administrator's key can open a settlement gap for A → B. The seller, buyer, GP and relayer are all refused.
4. **Declare.** GP funds a distribution pool (record date) by EIP-3009 authorization and declares a capital call (call instant).
5. **Hold.** Every claim reverts `NotFinal`: the money waits in the pool.
6. **Ratify.** The administrator signs entry E2 (A → B). An unprivileged relayer submits it; the record date and call instant become final in one transaction.
7. **Settle.** LP-B's claim reverts `WrongHolder`; LP-A claims 0.10. LP-A signs an EIP-3009 authorization and the relayer collects the 0.25 call from LP-A; charging LP-B is refused.
8. **Heartbeat and audit.** A confirming entry E3 (still LP-B) finalizes the later interval; anyone re-reads the receipts and gets the same answers.

## Live deployment

### Sepolia (live demo, PYUSD as the settlement token)

| | |
| --- | --- |
| Network | Ethereum Sepolia, chain ID 11155111 |
| Explorer | <https://sepolia.etherscan.io> |
| Settlement token | PYUSD [`0xCaC524BcA292aaade2DF8A05cC58F0a65B1B3bB9`](https://sepolia.etherscan.io/address/0xCaC524BcA292aaade2DF8A05cC58F0a65B1B3bB9) (EIP-3009, 6 decimals; EIP-712 domain "PayPal USD" v1) |

<!-- deployment:start -->
Deployed 2026-12-11 from commit [`a962f46`](https://github.com/GiraffeJP/QDay/commit/a962f466054829d081f091870fb14f9627c8f432); all four sources verified on Sourcify (exact match).

| Contract | Address | Deployment | Sourcify |
| --- | --- | --- | --- |
| FundUnit | [`0xc5b32f1242bf0493d8cedf390e0a3fe2eb87385c`](https://sepolia.etherscan.io/address/0xc5b32f1242bf0493d8cedf390e0a3fe2eb87385c) | [deploy tx](https://sepolia.etherscan.io/tx/0x8dc303764de7ccef5eb1526e1c9229d99d5793bc3ecce28b9806c1b0a4abd3e0) | [exact match](https://repo.sourcify.dev/11155111/0xc5b32f1242bf0493d8cedf390e0a3fe2eb87385c) |
| FundSettlement | [`0x33deef32dfbbc61c0e5d773f646abfbf90c86c46`](https://sepolia.etherscan.io/address/0x33deef32dfbbc61c0e5d773f646abfbf90c86c46) | [deploy tx](https://sepolia.etherscan.io/tx/0x395ad0ea02c2b356662fd6db2a247e1fbdcef134dd4c134fd46ac8d4c6b7a784) | [exact match](https://repo.sourcify.dev/11155111/0x33deef32dfbbc61c0e5d773f646abfbf90c86c46) |
| AsOfTreasury | [`0x3c158ac1dac95f2695ba1ceade894f075144def5`](https://sepolia.etherscan.io/address/0x3c158ac1dac95f2695ba1ceade894f075144def5) | [deploy tx](https://sepolia.etherscan.io/tx/0xb4d5835b595d96c6dd079bef558fd414bcc702d161dee0285ed4dcc54798cfe4) | [exact match](https://repo.sourcify.dev/11155111/0x3c158ac1dac95f2695ba1ceade894f075144def5) |
| RegistrarAttestation | [`0x545e357a065fd28d9fd6151d512012f17837899b`](https://sepolia.etherscan.io/address/0x545e357a065fd28d9fd6151d512012f17837899b) | [deploy tx](https://sepolia.etherscan.io/tx/0xe24cee34abfad5b970263e996220b653f6e23424683411a4aa63001b2f818a7c) | [exact match](https://repo.sourcify.dev/11155111/0x545e357a065fd28d9fd6151d512012f17837899b) |

**Demo run (unit #2):** all ten steps passed on chain; every transaction and `eth_call` refusal is listed in [`deployments/11155111/tx-hashes.md`](deployments/11155111/tx-hashes.md). Net PYUSD: LP-A −0.15 (received the 0.10 distribution, paid the 0.25 call), LP-B 0, GP +0.15. Recording: [`doc/demo.md`](doc/demo.md).

Key transactions: [administrator opens the gap](https://sepolia.etherscan.io/tx/0xe6ee2fd79659e8a5b5075333bf3c0a72c0c9aff942641a211f6189f617d2b45e) · [relayer finalizes E2](https://sepolia.etherscan.io/tx/0x0f4fe40f38bc4e4a424507cc5c6715e5df673f2856131da57501f868b565fe77) · [LP-A claims](https://sepolia.etherscan.io/tx/0xaa3448f1aaedef1d8021c508698e4d051804b66de91883db0e624d31021b96a6) · [LP-A pays the call gaslessly](https://sepolia.etherscan.io/tx/0xe0442cedb7b6b4fa5affcaffef17d8b85c83954c50804c7894244a3739bfde4d)

A first run (unit #1) stopped at step 5 when the load-balanced public RPC answered from a node one block behind; its log is in [`attempt-1.txt`](deployments/11155111/attempt-1.txt). The scripts now keep a time margin on public chains, and the second run completed.
<!-- deployment:end -->

### QDay Aevum testnet (target network)

| | |
| --- | --- |
| Network | QDay Aevum testnet, chain ID 44005 |
| RPC | `https://rpc-test.qday.info` (HTTPS only) |
| Explorer | <https://explorer-test.qday.info> |
| Settlement token | tUSD8 [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483) |

The code targets Aevum and was checked against it: the tUSD8 EIP-712 domain ("tUSD8" v2) matches the on-chain `DOMAIN_SEPARATOR`, and the scripts handle the Aevum RPC's stalls. With a funded `GP_KEY`, `pnpm run deploy && pnpm demo` writes the same evidence to `deployments/44005/`. The Aevum explorer cannot verify sources yet, so on Aevum `addresses.json`, `commit.txt` and `tx-hashes.md` are the evidence.

## Quick start (reproduce)

Requirements: Node 22+, pnpm 11, Foundry 1.7+.

```bash
pnpm install
pnpm build:contracts        # forge build + ABI generation into packages/contracts-ts
pnpm test                   # forge tests: as-of cashflows, settlement lifecycle
pnpm gen:accounts           # creates .env with five role keys (never committed); prints the GP address
```

**Sepolia (the live demo, PYUSD).** Fund the GP address with about 0.1 Sepolia ETH and 1 PYUSD (`0xCaC524BcA292aaade2DF8A05cC58F0a65B1B3bB9`), then:

```bash
export CHAIN_ID=11155111 GAS_TOPUP_ETH=0.02
pnpm run deploy             # deploys and writes deployments/11155111/ + addresses into .env
pnpm demo                   # runs the whole story above on chain, ~2-3 minutes
CHAIN_ID=11155111 scripts/verify-sourcify.sh   # publishes verified sources
```

**Aevum testnet (tUSD8).** Fund the GP address with tQDAY and tUSD8 from the QDay faucet (faucet.qday.info), then run `pnpm run deploy && pnpm demo` with the default `CHAIN_ID=44005`; evidence goes to `deployments/44005/`.

`pnpm run deploy` must be spelled with `run`: `pnpm deploy` is a built-in pnpm command. `pnpm demo` funds the other roles from the GP, mints a fresh unit (so it can be re-run), and writes `deployments/<chainId>/tx-hashes.md` with an explorer link per step. Steps that show a refusal (permission matrix, early claims, charging `ownerOf`) are `eth_call` checks and cost no gas.

**Rehearse locally without testnet funds** (anvil + a MockTUSD8 with the same EIP-3009 domain):

```bash
anvil --block-time 1 &
grep _KEY= .env > .env.local && printf 'RPC_URL=http://127.0.0.1:8545\nCHAIN_ID=31337\n' >> .env.local
cast rpc anvil_setBalance $(cast wallet address --private-key $(grep ^GP_KEY .env.local | cut -d= -f2)) 0xDE0B6B3A7640000
ENV_FILE=.env.local pnpm run deploy && ENV_FILE=.env.local pnpm demo
```

**Web app** (Fund Console, LP Portal, Registrar Adapter, Timeline), using a browser wallet on the deployment's chain. `pnpm run deploy` writes the `VITE_*` values, including `VITE_CHAIN_ID` (`11155111` for the Sepolia demo):

```bash
pnpm --filter @fund/relayer dev          # gasless capital-call relay on :8788
pnpm --filter @fund/app dev              # http://localhost:5173
# or, all three services in containers (Sepolia shown; omit both variables for Aevum):
CHAIN_ID=11155111 RPC_URL=https://ethereum-sepolia-rpc.publicnode.com docker compose up --build
```

The containers serve the app on `:5173` (nginx, with `/relayer/` and `/registrar-sim/` proxied), the registrar simulator on `:8787` and the relayer on `:8788`; `GET /health` on either service returns `{"ok":true}`.

## Environment variables

`.env.example` lists every variable; `pnpm gen:accounts` and `pnpm run deploy` fill in the rest.

| Variable | Used by | Meaning |
| --- | --- | --- |
| `RPC_URL` | scripts, services | Aevum RPC. Default `https://rpc-test.qday.info` |
| `CHAIN_ID` | scripts | `44005` (Aevum), `11155111` (Sepolia live demo with PYUSD) or `31337` (local anvil) |
| `EXPLORER_URL` | scripts | Explorer base for links in `tx-hashes.md` |
| `TUSD8_ADDRESS` | deploy, demo | tUSD8 on Aevum (`0x4565…3483`) |
| `SETTLEMENT_TOKEN_ADDRESS` | deploy, demo | Overrides the settlement token. Defaults: tUSD8 on 44005, PYUSD on 11155111, a deployed mock on 31337 |
| `EIP712_VERSION` | demo | EIP-712 version for tokens without `version()` (default `1`); checked against `DOMAIN_SEPARATOR()` |
| `GAS_TOPUP_ETH` | demo | Native gas the GP sends to the registrar and relayer (LPs get half). Default `0.08` |
| `USE_MOCK_TOKEN` | deploy | `1` deploys a MockTUSD8 on any chain (automatic on 31337) |
| `GP_KEY` | deploy, demo | Fund manager and deployer. The only account that needs funding |
| `REGISTRAR_KEY` | demo, registrar-sim | Fund administrator: the only settlement authority; signs attestations |
| `LP_A_KEY`, `LP_B_KEY` | demo | Seller and buyer |
| `RELAYER_KEY` | demo, relayer | Unprivileged submitter that pays gas for finalize and EIP-3009 payments |
| `FUND_UNIT_ADDRESS`, `FUND_SETTLEMENT_ADDRESS`, `AS_OF_TREASURY_ADDRESS` | demo, relayer | Written by `pnpm run deploy` |
| `VITE_CHAIN_ID` | app (build time) | `44005` (Aevum, tUSD8) or `11155111` (Sepolia, PYUSD): picks RPC, explorer, token symbol and EIP-712 domain |
| `VITE_FUND_UNIT_ADDRESS`, `VITE_FUND_SETTLEMENT_ADDRESS`, `VITE_AS_OF_TREASURY_ADDRESS`, `VITE_RPC_URL` | app (build time) | Same addresses for the web app; `VITE_RPC_URL` overrides the network's default RPC |
| `APP_PORT`, `REGISTRAR_SIM_PORT`, `RELAYER_PORT` | compose, dev | `5173`, `8787`, `8788` |
| `GAS_PRICE_GWEI` | scripts | Gas-price fallback when `eth_gasPrice` hangs (default `2`) |
| `ENV_FILE` | scripts | Use another env file (e.g. local rehearsal) instead of `.env` |

## QDay integration

| Platform feature | Use |
| --- | --- |
| **tUSD8** | The only currency: distribution pools, capital calls and their receipts. |
| **EIP-3009 `receiveWithAuthorization`** | The GP funds pools and LPs pay calls by signature. The treasury pulls the funds itself, so a signature cannot be replayed as a plain transfer. Capital-call nonces are scoped to `(chain, treasury, tokenId, instant, payer, salt)`. The relayer pays gas, because the testnet has no bundler or paymaster. |
| **Aevum EVM (Shanghai)** | solc 0.8.24 with `evm_version = shanghai`; legacy (type 0) transactions throughout. |
| **ERC-8415 (ERC8415-Kit)** | `FundUnit` implements `IRegisterProjection` on the ERC-721 itself; `FundSettlement` (Kit `ProjectionSettlement`) is its only writer; `RegistrarAttestation` (Kit `AttestationProofVerifier`) checks proofs. |
| **Platform limits** | `eth_getLogs` paged in 1,000-block windows; nonce and gas-price calls bounded with fallbacks (see [constraints](doc/architecture.md#5-known-constraints)). |

## Safety and controls

- **Least privilege.** Only the administrator key can open, initialize or cancel a gap. The GP cannot rewrite the register. The relayer cannot change what it submits.
- **Checks inside the payment transaction.** `isFinalAsOf`, `holderAsOf == payer/claimant` and "no open gap" are read in the same transaction that moves money; state is written before external calls; amounts are fixed at declaration.
- **Replay protection.** Each proof binds chain, contract, token, gap, holder, snapshot, commitments, version and `effectiveAt`; versions differ between the first entry and later admissions; each EIP-3009 nonce is single-use.
- **Bounded time.** A gap's deadline is at most 2 days out, and it can only be cancelled by its opener after that deadline. An `effectiveAt` more than 5 minutes ahead of the block is rejected, so a far-future entry cannot freeze a unit.
- **Auditable.** Anyone can re-read `holderAsOf` / `isFinalAsOf` for any instant and match it against `distributionRecipient` / `capitalCallPayer`.
- Keys live only in `.env` (git-ignored). Testnet tokens only.

## Technologies

Solidity 0.8.24 · Foundry (forge, anvil) · ERC-8415 via ERC8415-Kit · ERC-721 · EIP-3009 / EIP-712 / EIP-191 · TypeScript · viem · Vite + React · Node.js · pnpm workspaces · Docker Compose · GitHub Actions CI

## Repository layout

| Area | Path | Contents |
| --- | --- | --- |
| Contracts | `contracts/` | `FundUnit`, `FundSettlement`, `AsOfTreasury`, `RegistrarAttestation`; Kit in `lib/erc8415-kit`; tests in `test/` |
| Frontend | `app/` | Fund Console (GP), LP Portal, Registrar Adapter, Timeline (no login) |
| Services | `services/` | `relayer` (EIP-3009 gasless capital-call relay), `registrar-sim` (administrator simulator) |
| Shared | `packages/` | `contracts-ts` (generated ABIs), `shared` (domain types, paged `eth_getLogs`) |
| Scripts | `scripts/` | `gen-accounts`, `fund-wallets`, `deploy`, `scenario` (demo) |
| Evidence | `deployments/44005/` | Addresses, commit, tx hashes |
| Docs | `doc/` | [`architecture.md`](doc/architecture.md), [`demo-script.md`](doc/demo-script.md), [`overview.md`](doc/overview.md) (design, Chinese), [`layout.md`](doc/layout.md) |

## Known constraints and roadmap

Constraints: the explorer cannot verify sources; the public RPC can stall (handled with bounded calls and fallbacks); one faucet claim per account; one open gap per token; no protocol-level clawback after a veto. See [architecture § 5](doc/architecture.md#5-known-constraints).

Roadmap: the watchtower freshness layer (`STALE` heads), smart-account administrators with scoped session keys and spend limits, the Kit conformance suite in CI, live `registrar-sim` actions, pro-rata pools for multi-unit holders, ERC-8004 identities, and a mainnet pilot with a fund administrator. See [architecture § 6](doc/architecture.md#6-roadmap).

## License

[CC0 1.0 Universal](LICENSE). The vendored ERC8415-Kit is also CC0 (`contracts/lib/erc8415-kit/LICENSE`); individual Solidity files keep their `SPDX-License-Identifier` headers.
