# registrar-sim

Fund administrator simulator: the demo's stand-in for the off-chain register. It holds `REGISTRAR_KEY` (in `.env`, never committed), keeps an in-memory register, signs attestations, sends heartbeats, and serves a read-only register endpoint from which the relayer pulls proofs.

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Liveness check; `configured` says whether the key and addresses are set, `pending` is the number of signatures waiting to be relayed |
| `GET /register/entries?tokenId=1` | Read-only register: current entry, open gap, admissions waiting to be relayed; the relayer pulls proofs here |
| `POST /register/ratify` | Sign an admission for `{tokenId, settlementId, commitment, reference, effectiveAt}` and queue it for the relayer |
| `POST /register/heartbeat` | Open a new gap for the current holder, then sign an entry with the same holder and a later effective instant |
| `POST /register/veto` | Veto: after the deadline the opener calls `cancelSettlement` |
| `POST /register/stop` | Stop responding: later ratify / heartbeat calls return 503; `POST /register/resume` resumes |

Environment: `REGISTRAR_KEY`, `RPC_URL`, `REGISTRAR_SIM_PORT` (default 8787).

Status: implemented. Admissions waiting to be relayed live in memory and are lost on restart; on-chain state is unaffected.
The `STALE` freshness classification (watchtower) is not implemented yet; `stop` only halts ratification.
