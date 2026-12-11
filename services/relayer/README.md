# relayer

Unprivileged submitter. It runs as a separate process with its own key and no admin endpoints, so the permission model — only the settlement authority opens a gap, anyone may submit `finalizeSettlement` — can be checked in the deployment itself (doc/layout.md, Principles).

It accepts an LP's EIP-3009 `receiveWithAuthorization` signature for a capital call, simulates `AsOfTreasury.payCapitalCall`, and submits it paying the gas (the testnet has no official bundler or paymaster). The authorization is bound to the treasury, unit, instant, payer and salt, so the relayer cannot redirect it.

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Liveness check; `configured` is true once `RELAYER_KEY` and `AS_OF_TREASURY_ADDRESS` are set |
| `POST /eip3009/receive` | Relay a capital-call payment: `{ tokenId, instant, payer, salt, validAfter, validBefore, nonce, v, r, s }`; returns `202 { hash }` |

Environment: `RELAYER_KEY`, `CHAIN_ID`, `RPC_URL`, `AS_OF_TREASURY_ADDRESS`, `REGISTRAR_SIM_URL` (default `http://localhost:8787`), `RELAYER_PORT` (default 8788).

Polling registrar-sim for attestations and relaying `finalizeSettlement` is on the roadmap; in the live demo the relayer account submits it from `scripts/scenario.ts`.
