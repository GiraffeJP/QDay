# Demo shot list

Runtime target: 3:00–3:30. Screen: one browser window, 1440×900, four tabs open in this order — `Timeline`, `Fund Console`, `LP Portal`, `Registrar Adapter`. Wallet connected to QDay Aevum (44005). Every transaction hash shown must also appear in [`../deployments/44005/tx-hashes.md`](../deployments/44005/tx-hashes.md); `pnpm demo` produces that file by running the same sequence.

Rehearse with `pnpm demo:app` (click-through, no wallet) to get the pacing, then `pnpm dry-run` (anvil + mock tUSD8, restores state) to check the real pipeline. Neither replaces the deployed addresses: the recording must show explorer links from `deployments/44005/tx-hashes.md`.

Pre-flight: `pnpm run deploy && pnpm seed`, faucet funds on all five addresses, `pnpm demo` completed once so the addresses and hashes are known, services up (`registrar-sim`, `relayer`), app rebuilt with the deployment addresses.

## 0:00–0:20 — Two clocks

| | |
| --- | --- |
| Screen | `Timeline`, unit #1 |
| Action | Point at the chain clock (seconds) and the register clock (the latest entry's effective time), then at the shaded dispute window |
| Expected state | One entry, badge `PROVISIONAL`; `holderAsOf` = LP-A |
| Narration | "The trade settles in a block. The register confirms weeks later. Every instant after the last entry is still provisional — and money dated there has no final owner yet." |

## 0:20–0:50 — Who may open a gap

| | |
| --- | --- |
| Screen | `Timeline` → terminal, then `Registrar Adapter` |
| Action | Run the five calls in `pnpm demo`'s authority block, or show the Explorer for the recorded hashes |
| Expected state | LP-A, GP and LP-B each revert `NotSettlementAuthority`; the administrator succeeds (`SettlementStarted`); the relayer submits `finalizeSettlement` successfully |
| Narration | "Four keys try to touch the register. Three are refused. The fourth opens the gap — and the finalize is open to anyone, because verification never reads the sender." |

Evidence: three failed calls have no hash; the successful `beginSettlement` and `finalizeSettlement` hashes are rows 4 and 5 of `tx-hashes.md`.

## 0:50–1:10 — A transfer that does not freeze

| | |
| --- | --- |
| Screen | `LP Portal` |
| Action | LP-A transfers unit #1 to LP-B; switch the tab back to `Timeline` |
| Expected state | `ownerOf` is LP-B immediately; the entry list and badges are unchanged; `holderAsOf` still LP-A |
| Narration | "The tradeable position moves at once. The confirmed holder does not, and the unit never stops being transferable." |

## 1:10–1:50 — Distribution into the pool, claim refused

| | |
| --- | --- |
| Screen | `Fund Console` → `LP Portal` |
| Action | GP declares a distribution of 0.10 tUSD8 dated between the two entries; LP-B then tries to claim the same instant |
| Expected state | `DistributionDeclared` with the pool keyed `(1, recordDate)`; the badge is `PROVISIONAL`; LP-B's claim reverts `NotFinal` in the wallet's simulation, and the money stays in the pool |
| Narration | "The record date sits inside the gap. The register says LP-A, so LP-B cannot withdraw — and the funds are not refunded either. They wait in the pool keyed by unit and instant." |

## 1:50–2:30 — Attribution, and what ownership alone would do

| | |
| --- | --- |
| Screen | `LP Portal` — pay call, then compare |
| Action | GP declares a 0.25 tUSD8 call at a second instant; LP-A signs the EIP-3009 authorization; the relayer submits it; then open the comparison panel for the same instant |
| Expected state | The call is paid by LP-A (`CapitalCallPaid`), submitted by the relayer, gas paid by the relayer; the comparison shows two receipts: `holderAsOf` → LP-A, `ownerOf` → LP-B |
| Narration | "The buyer held the unit at the call instant; the register had not caught up. Charging `ownerOf` would bill the wrong partner. The same transfer therefore moves money in both directions: one distribution in, one call out." |

## 2:30–2:55 — Ratify, and both instants settle together

| | |
| --- | --- |
| Screen | `Registrar Adapter` → `Timeline` → `LP Portal` |
| Action | Administrator signs the admission at `E2` and hands it to the relayer; relayer finalizes; LP-A claims the distribution; then send one confirming heartbeat `E3` |
| Expected state | `SettlementFinalized` for E2; `isFinalAsOf(recordDate)` and `isFinalAsOf(callInstant)` both flip to true in the same block; LP-A's claim succeeds; after E3, the interval up to E3 is final and later instants remain provisional |
| Narration | "One entry closes the interval. Both earlier instants become final at the same moment — the distribution and the call settle together, not one at a time. A confirming entry keeps the register moving without changing the holder." |

## 2:55–3:10 — Re-read the receipts, state the boundary

| | |
| --- | --- |
| Screen | `Timeline`, same instant re-queried |
| Action | Re-read `holderAsOf` / `isFinalAsOf` for the same instants; open the veto path in `Registrar Adapter` (do not execute) |
| Expected state | Same answers as before, now `FINAL`; the veto path shows that cancelling after the deadline closes the dispute but changes neither ownership nor the projection |
| Narration | "Same question, same answer, now final. Cancelling would end the dispute and change nothing else — unwinding the trade belongs to the transfer agreement, and is out of scope here." |

## Cut from this recording

- **`STALE`/watchtower segment.** `WatchtowerFreshnessLayer` is a stub and the timeline never emits `STALE`; do not claim it on camera. It is roadmap item 1 in the README.
- **Simulator stop/resume.** Usable as a live aside (`POST /register/stop`) but it produces no on-chain state, so it earns no screen time in a three-minute cut.

## If something fails on camera

| Symptom | Cause | Fix before re-recording |
| --- | --- | --- |
| `Configure the FundUnit address first` | app built without `VITE_*` addresses | rebuild the app after `pnpm run deploy` |
| Claim reverts `Contested` | a gap is still open for that unit | finalize or cancel it first |
| `NotFinal` on claim after E2 | claim instant not strictly before the latest entry's `effectiveAt` | send a heartbeat later than the claim instant |
| Relayer never finalizes | simulator has no pending proof, or `REGISTRAR_SIM_URL` unreachable | `GET /register/entries?tokenId=1` and check `pending` |
| Authorisation rejected | treasury address changed since signing | re-sign against the current `AS_OF_TREASURY_ADDRESS` |
