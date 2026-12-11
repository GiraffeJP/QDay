# Demo script (3–5 minutes)

For the Demo Day call. Every on-chain beat matches a row in `deployments/44005/tx-hashes.md` (written by `pnpm demo`), so each claim can be shown on the explorer. Run `pnpm demo` live, or replay the recorded run and open the links.

| # | Time | Screen | Say | Show / do | Evidence |
| --- | ---: | --- | --- | --- | --- |
| 1 | 0:00–0:20 | Timeline | "A fund unit trades in one block. The partnership register confirms it weeks later. Who gets the money paid in between?" | Two clocks side by side: chain (seconds) and register (days); shaded contested window | — |
| 2 | 0:20–0:50 | Terminal / Registrar Adapter | "Only the fund administrator can open a settlement gap." | Permission matrix: seller, GP, buyer and relayer refused with `NotSettlementAuthority`; the administrator succeeds | Step 3 (eth_call) and step 4 tx |
| 3 | 0:50–1:10 | LP Portal | "Trading is never frozen." | LP-A transfers #1 to LP-B: `ownerOf` = LP-B, `holderAsOf(now)` = LP-A | Step 2 tx |
| 4 | 1:10–1:50 | Fund Console, then LP Portal | "The GP declares a 0.10 tUSD8 distribution and a 0.25 call. Nobody can touch the money yet." | `declareDistribution` funded by EIP-3009; `declareCapitalCall`; LP-B and LP-A claims refused with `NotFinal`; badge `PROVISIONAL` | Step 5 txs, step 6 |
| 5 | 1:50–2:20 | Registrar Adapter | "The administrator ratifies A → B. A relayer with no privileges submits the proof." | `finalizeSettlement` by the relayer; record date and call instant turn `FINAL` together | Step 7 tx |
| 6 | 2:20–3:00 | LP Portal, comparison mode | "Both payments follow the register, not the token." | LP-B claim refused `WrongHolder`; LP-A claims 0.10. Comparison: charging `ownerOf` (LP-B) refused; LP-A pays 0.25 by signature, relayer pays gas | Step 8–9 txs |
| 7 | 3:00–3:30 | Timeline | "Receipts never change, and the register keeps a heartbeat." | Heartbeat E3 finalizes the next interval; auditor re-reads `holderAsOf(recordDate)` = LP-A, recipient = LP-A, payer = LP-A | Step 10 txs |
| 8 | 3:30–3:50 | README | "What's out of scope, and what's next." | No protocol clawback after a veto; roadmap: watchtower `STALE`, smart-account administrators with session keys, mainnet pilot | — |

**Net result to call out:** LP-A −0.15 tUSD8 (received 0.10, paid 0.25), LP-B 0, GP +0.15. An `ownerOf`-based design would have paid LP-B and charged LP-B.

**Edge cases to mention if asked:** a veto (`cancelSettlement` only by the opener and only after the deadline) leaves the projection unchanged; a far-future `effectiveAt` is rejected; proofs cannot be replayed across gaps, tokens, chains or entry versions; EIP-3009 nonces are single-use and scoped to the treasury.
