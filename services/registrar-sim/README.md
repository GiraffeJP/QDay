# registrar-sim

Fund administrator simulator: the demo's stand-in for the off-chain register. It holds `REGISTRAR_KEY` (in `.env`, never committed), keeps an in-memory register, signs attestations, sends heartbeats, and serves a read-only register endpoint from which the relayer pulls proofs.

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Liveness check |
| `GET /register/entries` | Read-only register: entries and attestations; the relayer pulls proofs here |
| `POST /register/ratify` | Ratify a transfer (choose `effectiveAt`) and sign the attestation |
| `POST /register/veto` | Veto; after the deadline the opener cancels |
| `POST /register/heartbeat` | Send a confirmation heartbeat (same holder, later `effectiveAt`) |
| `POST /register/stop` | Stop responding: heartbeats and ratifications stop, the head turns `STALE`, pools move to the dispute path |

Environment: `REGISTRAR_KEY`, `RPC_URL`, `REGISTRAR_SIM_PORT` (default 8787).

Status: scaffold. The routes exist and the action endpoints return 501; in the live demo, `scripts/scenario.ts` signs the administrator's attestations directly.
