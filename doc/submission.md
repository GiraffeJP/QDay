# DoraHacks submission text

Copy into the BUIDL form for the Aevum Builder Challenge #1.

**Name:** Point-in-Time Capital Accounts (時點資本帳)

**Tagline:** Pay private-fund distributions and collect capital calls in tUSD8 from whoever the register confirms as of the record date, not whoever holds the token now. Built on ERC-8415 on QDay.

**Team:** Michael Yip & Austin Cao · Contact: GitHub [@GiraffeJP](https://github.com/GiraffeJP)

**Links**
- GitHub: https://github.com/GiraffeJP/QDay
- Live deployment (Sepolia, PYUSD): https://github.com/GiraffeJP/QDay#live-deployment
- Transactions: https://github.com/GiraffeJP/QDay/blob/main/deployments/11155111/tx-hashes.md
- AsOfTreasury: https://sepolia.etherscan.io/address/0x3c158ac1dac95f2695ba1ceade894f075144def5 (verified: https://repo.sourcify.dev/11155111/0x3c158ac1dac95f2695ba1ceade894f075144def5)
- Architecture and diagrams: https://github.com/GiraffeJP/QDay/blob/main/doc/architecture.md
- Docker: `docker compose up --build` (see README)
- Demo video: https://github.com/GiraffeJP/QDay/blob/main/doc/demo.md

**Deployment note**
Tested on Sepolia: the live demo runs on the Ethereum Sepolia testnet with PYUSD standing in for tUSD8. PYUSD has the same EIP-3009 `receiveWithAuthorization` interface and 6 decimals as tUSD8, so the contracts and scripts are unchanged, and deploying to the Aevum testnet is the same two commands with the default chain ID 44005.

**Problem**
Fund units can change hands on chain in one block, but the fund administrator records the transfer in the partnership register weeks later, or refuses it. Distributions and capital calls dated inside that window still need an owner. Paying `ownerOf` sends the seller's money to the buyer and charges the buyer for the seller's obligation; freezing the token defeats the point of on-chain units. Today it is fixed by hand.

**Solution**
The fund unit is an ERC-721 that also implements ERC-8415's register projection: an append-only, time-ordered history that only moves when the administrator's signed attestation is admitted. `AsOfTreasury` keys distribution pools by (unit, record date) and capital calls by call instant, and in the same transaction checks `isFinalAsOf`, `holderAsOf` and that no settlement is in flight. Until the instant is final, tUSD8 waits in the pool. One transfer moves money both ways: the seller receives the 0.10 distribution and pays the 0.25 call, the buyer is neither paid nor charged.

**How it uses QDay**
- tUSD8 is the only currency; the GP funds pools and LPs pay calls with EIP-3009 `receiveWithAuthorization`, submitted by an unprivileged relayer that pays gas (the testnet has no paymaster).
- Capital-call authorizations are scoped to chain, treasury, unit, instant, payer and salt, and only the treasury can pull them.
- Contracts compiled for Aevum's Shanghai EVM; legacy transactions; paged `eth_getLogs`; deployment evidence recorded in the repo because the explorer cannot verify sources.

**Architecture**
FundUnit (ERC-721 + IRegisterProjection) · FundSettlement (ERC8415-Kit ProjectionSettlement, sole writer, administrator-only gaps, 2-day deadlines) · RegistrarAttestation (EIP-191 proof verifier) · AsOfTreasury (pools and calls in tUSD8) · relayer service · Vite/React app (Fund Console, LP Portal, Registrar Adapter, Timeline). Diagrams: `doc/architecture.md`.

**Core workflow (all on chain on Sepolia, hashes in `deployments/11155111/tx-hashes.md`)**
Issue unit to LP-A → LP-A transfers to LP-B (ownerOf moves, register does not) → only the administrator can open the settlement gap (seller, GP, buyer, relayer refused) → GP declares distribution and capital call → claims refused while provisional → relayer submits the administrator's attestation, both instants become final → LP-B refused, LP-A claims → LP-A pays the call gaslessly, charging LP-B refused → heartbeat entry, receipts re-read unchanged.

**Safety**
Least-privilege roles, checks inside the payment transaction, state written before transfers, proofs bound to chain/contract/token/gap/version, single-use scoped EIP-3009 nonces, bounded gap deadlines, rejection of far-future register entries, keys only in a git-ignored `.env`.

**Technologies**
Solidity 0.8.24, Foundry, ERC-8415 / ERC8415-Kit, ERC-721, EIP-3009, EIP-712, EIP-191, TypeScript, viem, React, Vite, Node.js, Docker Compose, GitHub Actions.

**What's next**
Watchtower freshness layer (`STALE` heads), smart-account administrators with scoped session keys and spend limits, the Kit conformance suite in CI, pro-rata pools for multi-unit holders, ERC-8004 identities, and a mainnet pilot with a fund administrator.
