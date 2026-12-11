# Demo video

**Recording: pending.** The screen recording of the live Sepolia run (PYUSD standing in for tUSD8) is added to this page once that run completes. It follows the storyboard in [`demo-script.md`](demo-script.md):

1. Issue a fund unit to LP-A; LP-A transfers it to LP-B (`ownerOf` moves, the register does not).
2. Only the administrator can open the settlement gap; seller, GP, buyer and relayer are refused.
3. GP declares a 0.10 distribution and a 0.25 capital call; claims are refused while the instants are provisional.
4. The relayer submits the administrator's attestation; both instants become final.
5. LP-B is refused, LP-A claims the distribution; LP-A pays the call gaslessly, charging LP-B is refused.
6. A heartbeat entry is added and the receipts are re-read unchanged.

Every step is one on-chain transaction; the hashes are listed in the README under [Live deployment](../README.md#live-deployment).

To reproduce it yourself, follow the README quick start: `pnpm run deploy && pnpm demo`.
