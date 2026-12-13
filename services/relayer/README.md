# relayer

Unprivileged submitter. It runs as a separate process with its own key and no admin endpoints, so the permission model — only the settlement authority opens a gap, anyone may submit `finalizeSettlement` — can be checked in the deployment itself (doc/layout.md, Principles).

It accepts an LP's EIP-3009 `receiveWithAuthorization` signature for a capital call, simulates `AsOfTreasury.payCapitalCall`, and submits it paying the gas (the testnet has no official bundler or paymaster). The authorization is bound to the treasury, unit, instant, payer and salt, so the relayer cannot redirect it.

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Liveness check; `configured` says whether the key and addresses are all set |
| `POST /eip3009/receive` | Relay an EIP-3009 capital-call payment (`payCapitalCall`) |

Polling starts from `REGISTRAR_SIM_URL`, runs every `RELAYER_POLL_MS` (default 5000) and watches
`RELAYER_TOKEN_IDS` (default `1,2,3,4`); the same proof is not resent within 60 seconds.

Environment: `RELAYER_KEY`, `CHAIN_ID`, `RPC_URL`, `AS_OF_TREASURY_ADDRESS`, `REGISTRAR_SIM_URL` (default `http://localhost:8787`), `RELAYER_PORT` (default 8788).

Status: implemented. Relaying grants no rights: `finalizeSettlement` verification never reads `msg.sender`.
