# Submission write-up

Aevum Builder Challenge #1 — QDay Aevum testnet (chain 44005), tUSD8.

**Name:** Point-in-Time Capital Accounts

**Tagline:** Pay private-fund distributions and collect capital calls in tUSD8 from whoever the register confirms as of the record date, not whoever holds the token now. Built on ERC-8415 on QDay.

**Team:** Michael Yip & Austin Cao · Contact: GitHub [@GiraffeJP](https://github.com/GiraffeJP)

**Links**
- GitHub: https://github.com/GiraffeJP/QDay
- Live deployment (Aevum testnet, tUSD8): https://github.com/GiraffeJP/QDay#live-deployment
- Transactions: https://github.com/GiraffeJP/QDay/blob/main/deployments/44005/tx-hashes.md
- AsOfTreasury: https://explorer-test.qday.info/address/0x9bc7f30bad7dba7bcbab98558e0ceef114f9c38e
- Sepolia rehearsal of the same contracts (Sourcify-verified): https://github.com/GiraffeJP/QDay/blob/main/deployments/11155111/tx-hashes.md
- Architecture and diagrams: https://github.com/GiraffeJP/QDay/blob/main/doc/architecture.md
- Docker: `docker compose up --build` (see README)
- Click-through demo: `pnpm demo:app` (no wallet, no network)
- Demo video: https://github.com/GiraffeJP/QDay/blob/main/doc/demo.md

## One line

Private-fund distributions and capital calls are attributed by the partnership register at the instant that matters, not by whoever holds the token when the money moves.

## The problem

A private-fund unit changes hands on-chain in one block. The partnership register confirms that transfer weeks later — or refuses it. Distributions and capital calls are dated by the fund, and those dates routinely fall **after** the trade and **before** the register catches up.

Every participant then has a different answer to "who owns this payment": the token says the buyer, the register says the seller, and the transfer agreement says something else in its schedule. Today the money is held back and reconciled by hand, and the capital call is worse than the distribution — it is a liability, so the wrong attribution charges the wrong partner and one of them has no way to refuse.

The missing primitive is not ownership. It is *the register's answer at a point in time, plus whether that answer can still change*.

## The solution

Apply ERC-8415's as-of projection to the fund's cashflows:

- `holderAsOf(tokenId, t)` decides **who** a payment belongs to.
- `isFinalAsOf(tokenId, t)` decides **whether the answer may still change**, so a claim pool can be released.
- `openGapOf(tokenId)` exposes an in-flight correction, so the payment path can refuse while a point in time is contested.

Distributions are pooled per `(tokenId, instant)`. A claim checks all three answers in one transaction and pays the confirmed holder, not the current owner. Capital calls read `holderAsOf(callInstant)` and only that holder can pay, through an EIP-3009 authorisation submitted by a privilege-less relayer.

## What is novel here

- **Two-sided attribution.** The same transfer moves money in both directions: the seller receives the distribution dated in the gap and owes the capital call dated in the same gap. Most transfer-settlement demos stop at one direction.
- **Finality as a payment gate, not a badge.** The treasury refuses to pay while an instant is provisional or contested, and the refusal is inside the transaction, not a UI convention.
- **Permissionless closing, privileged opening.** Only the administrator can open a gap; anyone can close it. Verification never reads `msg.sender`, so the relayer is genuinely privilege-less and code-reviewable.
- **Scoped gasless payments.** Both directions of cash use EIP-3009, and the capital-call nonce is derived from `(chainid, treasury, tokenId, instant, payer, salt)`, so one signature cannot be replayed against another call.

## Architecture in one paragraph

`FundUnit` is an ERC-721 that also implements `IRegisterProjection`: an append-only series of register entries per token, each carrying a holder, an effective instant, a content commitment and a link to the previous commitment. `FundSettlement` implements `IProjectionSettlement` and is the projection's only writer: the administrator opens a gap bound to an expected holder, a snapshot and a deadline; a relayer later submits a signed attestation that the register admitted the change, and the settlement admits the entry atomically. `RegistrarAttestation` verifies EIP-191 secp256k1 signatures against one attestor and one profile id. `AsOfTreasury` holds distribution pools and capital calls and reads the projection three times per payment. Full diagrams and failure modes: [`architecture.md`](architecture.md).

## Core workflows

1. **Issue and open the register** — GP mints units; the administrator submits the first entry with a signed genesis binding.
2. **Trade** — the holder transfers the token; ownership moves at once, the projection does not.
3. **Distribute** — GP declares an amount per unit at a record date and funds the pool with an EIP-3009 authorisation. Claimants read `isFinalAsOf`; a wrong holder is refused.
4. **Call capital** — GP declares an amount per unit at a call instant. The confirmed holder signs an authorisation scoped to that call; the relayer submits it; the treasury forwards to the fund.
5. **Correct the register** — the administrator opens a gap, signs the admission, a relayer finalises it. Every instant before the new entry becomes final together.
6. **Heartbeat** — a confirming entry with the same holder and a later instant moves finality forward without changing the holder.
7. **Veto** — after the deadline the initiator cancels; the dispute ends and the projection is unchanged. Unwinding the trade is out of scope and said so on camera.

## Technology

| Layer | Choice |
| --- | --- |
| Contracts | Solidity 0.8.24, Foundry, `evm_version = shanghai`, legacy transactions |
| Standard | ERC-8415 draft via the CC0 ERC8415-Kit, vendored and pinned under `contracts/lib/erc8415-kit` |
| Frontend | Vite 5, React 18, React Router, viem; four routes, no login for the auditor |
| Services | Node HTTP: `registrar-sim` (off-chain register, attestation signing) and `relayer` (permissionless finalize, EIP-3009 sponsorship) |
| Shared | `packages/shared` (domain view models, EIP-3009 types, platform limits), `packages/contracts-ts` (generated ABIs, single source of truth) |
| Delivery | pnpm workspace, Docker Compose (app + two services), GitHub Actions (tests, ABI regeneration check, workspace build) |

## Platform integration

- **ERC-8415 projection** implemented by the token contract itself, with both interfaces advertised through ERC-165 (`0x6309e170`, `0xf4a7d71b`).
- **tUSD8 / EIP-3009** on both sides of the cashflow; domain `tUSD8` version `2`; `receiveWithAuthorization` bound to the treasury so a signature cannot be front-run into a plain transfer.
- **EIP-191 attestations** for register admissions, verified on-chain against a single attestor address and a profile id.
- **Platform limits handled explicitly**: HTTPS-only RPC, no WebSocket, 1,000-block `eth_getLogs` cap (clients page), Shanghai EVM, no bundler or paymaster (hence the relayer), no explorer source verification (hence committed deployment evidence).

## Evidence to submit

| Deliverable | Where |
| --- | --- |
| Codebase | https://github.com/GiraffeJP/QDay (public) |
| Contracts and deployment | [`../deployments/44005/`](../deployments/44005) — addresses, commit, tx hashes; the Sepolia rehearsal of the same contracts is in [`../deployments/11155111/`](../deployments/11155111) |
| Reproducible run | `pnpm install && pnpm test && pnpm run deploy && pnpm seed && pnpm demo` |
| Offline proof of the pipeline | `pnpm dry-run` — anvil on chain 44005 with a mock tUSD8, run end to end without faucet funds |
| Click-through demo | `pnpm demo:app` — four pages against an in-memory chain, role switcher, contract error names preserved |
| Packaged demo | `docker compose up --build` (app + registrar simulator + relayer) |
| Demo video | [`demo.md`](demo.md) — recording of the Sepolia rehearsal; the live walkthrough follows [`demo-script.md`](demo-script.md) |
| Design | [`overview.md`](overview.md), [`architecture.md`](architecture.md) |

## Honest limits

Named on purpose; each is a roadmap item in the README rather than a claim the demo cannot support.

- Watchtower freshness (`STALE`) is a stub; the timeline shows only `FINAL` and `PROVISIONAL`.
- The Kit's upstream conformance suite is not vendored; `test/conformance` checks interface ids and wiring instead. The four projection invariants are fuzzed locally against a settlement-only handler.
- The simulator keeps pending attestations in memory.
- Ownership is an EOA; smart accounts with scoped session keys and spend caps are not implemented.

## Judging criteria, mapped

| Criterion | Where it is answered |
| --- | --- |
| UX and presentation | four plain-language routes, `simulateContract` before every send, revert reasons surfaced, explorer links on every confirmation |
| Clear, reliable demo | scripted shot list with expected state and a failure table; the same sequence is executable via `pnpm demo` |
| Verifiable on-chain activity | `deployments/44005/tx-hashes.md`, written by the scenario driver, every row linked to the explorer |
| Documentation | this file, `architecture.md`, `demo-script.md`, README with environment table and reproduction steps |
| Innovation | two-sided attribution inside a register gap; finality used as a payment gate |
| Technical quality | typed contracts + viem end to end, CEI in the treasury, scoped EIP-3009 nonces, CI running tests and an ABI-drift check |
| Real-world utility | private-fund administration is the concrete buyer: allocation, calls, and the reconciliation spreadsheet it replaces |
| Safety and controls | registrar-only gap opening, permissionless closing, deadline inside the settlement period, proof bound to chain, settlement and snapshot, application policy refusing payment while contested |
