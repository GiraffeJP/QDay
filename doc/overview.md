# Point-in-Time Capital Accounts

This is the design document for an ERC-8415 application. Its idea is to settle private-fund distributions and capital calls by the holder the register confirms at a point in time, in tUSD8.

Status: design document. The contracts, services, deployment and demo scripts are implemented; the system architecture is in `architecture.md`, the live Aevum deployment evidence is in `deployments/44005/`, and an earlier rehearsal of the same contracts on Sepolia is in `deployments/11155111/`.

## Background

ERC-8415 defines a projection. Off-chain registers, such as land registries, licence registers, custody registers or partnership registers, update asynchronously; every change carries an effective time and a content commitment. The standard projects these changes into an append-only sequence with strictly increasing effective times. Any time after the first entry resolves to exactly one confirmed holder; for earlier times `entryAsOf` and `holderAsOf` revert, and `isFinalAsOf` returns false without reverting. Whether that answer can later be rewritten is decided by the same set of invariants.

The standard is still a draft and the upstream PR has not been merged. A usable implementation is ERC8415-Kit.

This project builds an application on top of the standard. The problem it addresses: while the register lags behind the chain, who is a fund's payout owed to?

## Why private funds

Transferring a private-fund unit involves three different times.

The trade date is set by the chain: `ownerOf` changes within one block. The registration date is set by the fund administrator: a transfer enters the partnership register only with the GP's consent, possibly weeks later, or it is refused. The event date is set by the fund: a distribution has a record date, a capital call an effective time.

An event date falling after the trade date and before the registration date is common. When it happens, who in that window gets the distribution? Today the money is held back in the fund until the register settles, the entitled party makes a claim, and someone matches the register against the transfer agreement by hand. A capital call is harder still: it is a liability, and by convention a schedule to the transfer agreement assigns the obligations of a given period to the buyer or the seller.

Solving these problems needs the same two things: who the register shows at a given time, and whether that answer can still change later. ERC-721 only answers who holds the token now, and promises nothing about the future.

## Data model

The system exposes two positions at once. `ownerOf` is the tradeable position: it moves with the market and is never blocked. `holderAsOf(tokenId, t)` is the holder the register confirms at that time, and it moves only after a change to the register has been proven.

An entry carries only the holder, the effective and superseded times, a commitment to the content, the previous entry's commitment, a locator into the register and a version. Register contents stay off chain; the chain holds commitments and locators, and partner identities and commitment terms stay in the register.

The three queries each have their own job and cannot stand in for one another.

`holderAsOf` answers who the register shows at time t; distributions are paid to, and capital calls collected from, that holder. `isFinalAsOf` answers whether a later change can still rewrite that answer; whether a distribution pool can be cleared or a payment executed depends on it. `openGapOf` and `openedAt` answer whether a change is in flight right now and since when; they mark the dispute window.

When is an instant contested: only if a gap opened at or before that instant. A gap opened later does not reach back to earlier instants. The shading on the timeline page starts at `openedAt`.

The finality rule is a comparison:

```
isFinalAsOf(tokenId, t) == true
  iff  firstEntry.effectiveAt <= t < latestEntry.effectiveAt
```

An open gap never turns an instant that is already final back into a provisional one. This project writes "no payment while a gap is open" as an application policy, checked inside the payment transaction; the standard's finality condition is only the comparison above.

The standard requires the ERC-721 contract itself to implement the projection interface, so the unit's token contract and the projection are the same contract.

## Scenario

The demo uses one fund, one unit class and four tokens (#1 to #4), and follows the transfer of #1 from A to B. Amounts are deliberately small to fit the faucet's 5 tUSD8 per address: a distribution of 0.10 per unit, a capital call of 0.25 per unit (25% of the commitment), and a transfer price of 0.60.

Times are always Unix seconds, on the same scale as `block.timestamp`, so register time and chain time compare directly. The values 1000 to 2000 in the table below are scaled-down illustrations; the implementation uses real timestamps. The profile also sets a look-ahead limit: an `effectiveAt` too far in the future is refused, because one far-future entry would stop that token's projection from ever moving forward again.

The register's clock deliberately lags behind the chain.

| Time | Register record | Meanwhile on chain | Observable state |
| ---: | --- | --- | --- |
| 1000 | E1 confirms A, the first entry | Issuance complete | `holderAsOf(1000) = A` |
| — | — | A transfers #1 to B | `ownerOf = B`, projection unchanged |
| 1500 | None yet | GP declares a distribution, recordDate = 1500 | `holderAsOf(1500) = A`, `isFinalAsOf(1500) = false` |
| 1700 | None yet | GP declares a capital call, callInstant = 1700 | Attributed to A, still provisional |
| 1800 | E2 ratifies A→B | Lands on chain, the gap closes | 1500 and 1700 become final together |
| 2000 | E3 heartbeat, still B | Lands on chain | 1800 to 2000 become final; after 2000 still provisional |

The distribution at 1500 belongs to A, even though B already held the token. Until E2 lands, `isFinalAsOf(1500)` is false: the money goes neither to B nor back, and stays in the pool keyed by `(tokenId, 1500)`. Once E2 lands the instant is final and A takes the 0.10.

The capital call at 1700 belongs to A, even though B already held the token. The contract collects 0.25 from `holderAsOf(1700)`. Settling by `ownerOf` would charge B, the wrong party.

So one transfer moves money in both directions: A receives 0.10 and pays 0.25, and B takes over only the remaining commitment. tUSD8 flows both ways between the fund and its partners.

## Transfer flow

Issuance. The first entry also carries a proof and is submitted by the administrator through `initializeRegister`. It has no predecessor to link to, so its binding version is always 1; later admissions are version 2 or more, so the two kinds of proof cannot be replayed as each other.

Normal path. The administrator opens a gap for A→B, with `expectedHolder` set to B and `snapshotHash` anchoring the register's starting state, so a gap opened for one state cannot accept a proof made for another. The deadline may be at most settlementPeriod away. This implementation follows the Kit: at most one open gap per token, opening another while one is open is refused, and there is no supersession. B holds the token as usual in the meantime and may transfer it again; the projection does not move.

Once the register records A→B and signs an attestation, anyone may submit `finalizeSettlement`. The contract checks that the proof binds the chain, contract, token, settlement, holder, snapshot, previous and new commitments, version and effective time; the remote height must be strictly above the height last consumed for that token, and a consumed proof cannot be replayed. On success the same transaction consumes the proof, records the height, appends the entry and closes the gap; on failure everything reverts. The instants 1500 and 1700, both before 1800, become final together at this moment. Closing the gap does not itself grant finality: the earlier interval is closed by the later entry under the ordinary later-admission rule, and settlement adds no separate effect.

Veto path. If the administrator chooses not to ratify, the opener cancels after the deadline; cancelling before the deadline is refused, so a record the register has already settled cannot be dropped unilaterally. `cancelSettlement` ends the dispute but leaves the projection unchanged: B is still `ownerOf`, A is still the confirmed holder at 1500, and the distribution pool still points to A. How funds are unwound belongs to the transfer agreement and commercial terms; the protocol offers no clawback, and the demo marks this as out of scope.

Permissions. `isSettlementAuthority` returns true only for the administrator's key. Neither the current token holder nor the GP qualifies, and transferring the token does not change that. `finalizeSettlement` is open to any account; verification does not read `msg.sender`.

## Distributions and capital calls

A distribution enters a pool keyed by `(tokenId, instant)`. A claim reads three things in the same transaction: `isFinalAsOf` must be true, `holderAsOf` must be the caller, and `openGapOf` must be zero (this application's policy). State is written before the external call, and the declared fixed amount is paid, not the contract balance.

A capital call runs the other way. Each call is defined as `(callInstant, amountPerUnit)`, and the payment transaction reads `holderAsOf(callInstant)`: only the holder the register confirmed at that instant can pay it. If B takes over after the call and the register has not ratified the transfer, B is not charged an amount that is not theirs; and A cannot avoid it either.

Comparison mode runs the same calculation with `ownerOf` and shows the two receipts side by side: left paid to A, right paid to B. The difference is the cost of the register's lag.

Heartbeat. What makes an instant final is any entry with a later effective time; when the holder has not changed, an entry confirming the same holder is the only source, so the profile must provide a way to produce one, and in this project the administrator sends confirming entries periodically. Without them, newer instants stay provisional. When heartbeats stop, the watchtower marks the head `STALE`, shown apart from a `FRESH_PENDING` head that is still waiting, and the pool moves to the dispute path.

## Participants

| Role | Key | Responsibilities | Mapping |
| --- | --- | --- | --- |
| GP and fund manager | EOA | Declare distributions and capital calls, set record dates and parameters | Contract owner, not the settlement authority |
| Fund administrator | Separate EOA; a simulator in the demo | Open and close gaps, sign attestations, send heartbeats, veto | `isSettlementAuthority == true` |
| LP-A | EOA | Transfer, claim its own distribution, pay its own capital call | Confirmed holder |
| LP-B | EOA | Buy, take over the remaining commitment | Already `ownerOf`, not yet `holderAsOf` |
| Relayer | Unprivileged EOA | Submit `finalizeSettlement` | Anyone may submit; submitting a proof grants no rights |
| Auditor | No sign-in | Re-check any instant | The three queries |

The demo shows the permission calls: LP-A, the GP, LP-B and the relayer each try `beginSettlement` and are refused, the administrator succeeds, and then the relayer submits `finalizeSettlement` successfully.

## Contracts

| Contract | Responsibilities | Interface |
| --- | --- | --- |
| `FundUnit` | The ERC-721 itself, also implementing the projection with built-in invariant checks; `registerId` binds the fund to the administrator's identity | `IRegisterProjection`, `0x6309e170` |
| `FundSettlement` | Sole writer of the projection: gap lifecycle, deadline and settlementPeriod, proof verification, atomic writes; the binding is publicly readable, so a relayer can compute off chain what the contract will check | `IProjectionSettlement`, `0xf4a7d71b` |
| `AsOfTreasury` | Distribution pools and capital-call attribution, three reads in one transaction, stamped receipts | Application layer |
| `RegistrarAttestation` | Attestation verifier, reusing the Kit's EIP-191 / secp256k1 version | Application layer |
| `WatchtowerFreshnessLayer` | Freshness classification, reusing the Kit's watchtower; optional, the `STALE` badge depends on it | Application layer |

The Kit's `RegisterProjection` is a separate contract keyed by tokenId and not tied to ERC-721, while the specification requires the token contract itself to implement the projection interface; so `FundUnit` folds projection storage and invariant checks into the token contract. `FundSettlement` follows the shape of the Kit's `ProjectionSettlement`, which in the Kit is the projection's source authority: writes go only through the gaps it opens. The specification also requires projection and settlement conformance to be declared separately: an implementation without the settlement interface still has a projection.

## Deployment and environment

| | |
| --- | --- |
| Network | QDay Aevum testnet, chain ID 44005 |
| RPC | `https://rpc-test.qday.info`, HTTPS only, no WebSocket |
| Explorer | `https://explorer-test.qday.info` |
| Gas | tQDAY, about 1 gwei. The faucet pays once per account and per address: 1 tQDAY plus 5 tUSD8 |
| Settlement token | tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals, EIP-712 domain `tUSD8` version 2, supports EIP-2612 and EIP-3009 |
| EVM | Shanghai; no Cancun opcodes |

The live deployment is on the Aevum testnet (`deployments/44005/`). The same contracts were also rehearsed on Ethereum Sepolia (chain ID 11155111) with PYUSD standing in for tUSD8, which has the same EIP-3009 interface and 6 decimals (`deployments/11155111/`).

Engineering notes. There is no official bundler or paymaster, so collections and payments both use EIP-3009, with an unprivileged relayer paying gas; `receiveWithAuthorization` is bound to the fund contract so a signature cannot be front-run into a plain transfer. `eth_getLogs` is limited to 1,000 blocks per call, so index queries are paged. The Aevum explorer cannot verify contract sources yet, so the README carries deployment addresses, the commit and transaction hashes. Transactions are sent as legacy transactions.

## Front end

One web app with four screens.

Fund Console, for the GP: open the fund, issue units, declare distributions and capital calls, watch in-flight transfers.

LP Portal, for partners: view positions, with confirmed and in-flight shown apart; claim distributions, pay capital calls, transfer.

Registrar Adapter, for the administrator (a simulator in the demo): ratify or veto transfers, choose `effectiveAt`, send heartbeats, stop responding.

Timeline, no sign-in: two timelines side by side, the chain's clock ticking in seconds on the left and the register's clock in days on the right, with the dispute window shaded between them. Each instant carries a `FINAL`, `PROVISIONAL` or `STALE` badge, and each badge means the money is handled differently.

## Demo content

- Issuance and the first register record, showing `RegisterInitialized` and `registerId`
- A transfers #1 to B: `ownerOf` changes at once, the projection does not move
- The GP declares a distribution: money enters the pool, the badge shows provisional
- B tries to claim and is refused, with the revert reason on screen
- The register ratifies: 1500 and 1700 become final together, A takes the distribution and pays the capital call, both amounts move at once
- Comparison mode computes the same capital call with `ownerOf` and charges B
- Receipt re-check: reading the same instant again later gives the same answer
- The administrator stops responding: the head is marked `STALE` and the pool moves to the dispute path
- Veto path: cancelled after the deadline, projection unchanged

Video pacing, about three minutes: the register's lag (20 s), the permission matrix (30 s), transfers are not frozen (20 s), the distribution enters the pool and the claim is refused (40 s), capital-call attribution and comparison mode (40 s), ratification and the two amounts (30 s), receipts and `STALE` (20 s), scope statement (10 s).

## Glossary

| Term | Source |
| --- | --- |
| register | ERC-8415 |
| confirmed holder | `holderAsOf` |
| tradeable position | `ownerOf` |
| final | `isFinalAsOf` |
| provisional | `isFinalAsOf` |
| open gap | `openGapOf` |
| contested | the gap's `openedAt` is at or before the instant |
| confirming entry (heartbeat) | an entry with the same holder and a later `effectiveAt` |
| fund administrator | this project |
| distribution, capital call | this project |
| claim pool | this project |

## References

Draft specification: ERC-8415, Asynchronous Register Projection for NFTs, draft; the upstream PR has not been merged.

Reference implementation: ERC8415-Kit (CC0), with contracts, TypeScript and Python SDKs, and a conformance suite.

Freshness layer: watchtower, EIP-712 attestations, key rotation, classes `UNKNOWN` / `STALE` / `FRESH_PENDING` / `FRESH_FINAL`. `FRESH_FINAL` is due to be renamed `REORG_SAFE` to separate reorg safety from register finality; the repo still uses the old name and the demo shows it as is.

Consumer example: `RecordDateClaim.sol`, a reference for reading in the same transaction.

Platform: Aevum Starter Kit (MIT): chain configuration, EIP-3009 gasless checkout, paged log reads.
