# Demo video

[**▶ Watch the recording (MP4, 66 s)**](https://github.com/GiraffeJP/QDay/raw/main/doc/media/demo-sepolia.mp4)

Recorded from the live Sepolia run on 2026-12-11 (PYUSD standing in for tUSD8). It shows:

1. The four deployed contracts, each verified on Sourcify (exact match).
2. A replay of the real `pnpm demo` output, line by line: every row is one Sepolia transaction or one `eth_call` refusal. The full table with Etherscan links is [`deployments/11155111/tx-hashes.md`](../deployments/11155111/tx-hashes.md).
3. The app's Timeline page reading fund unit #2 straight from Sepolia: E1 (LP-A) and E2 (LP-B) final, the E3 heartbeat provisional.
4. The result: one transfer moves money both ways. LP-A, the seller, received the 0.10 distribution and paid the 0.25 capital call; LP-B, the buyer, was neither paid nor charged.

![Timeline page reading unit #2 from Sepolia](media/timeline-sepolia.png)

The steps follow the storyboard in [`demo-script.md`](demo-script.md):

1. Issue a fund unit to LP-A; LP-A transfers it to LP-B (`ownerOf` moves, the register does not).
2. Only the administrator can open the settlement gap; seller, GP, buyer and relayer are refused.
3. GP declares a 0.10 distribution and a 0.25 capital call; claims are refused while the instants are provisional.
4. The relayer submits the administrator's attestation; both instants become final.
5. LP-B is refused, LP-A claims the distribution; LP-A pays the call gaslessly, charging LP-B is refused.
6. A heartbeat entry is added and the receipts are re-read unchanged.

To reproduce it yourself, follow the README quick start: `pnpm run deploy && pnpm demo`.
