# Key transactions (chain ID 44005)

The explorer's contract verification is not available yet; this file, `addresses.json` and `commit.txt` are the deployment evidence.
Written step by step by `pnpm demo` while it runs the demo scenario; it matches the README.
Explorer: <https://explorer-test.qday.info>

| # | Step | Action | tx hash | Explorer link |
| - | --- | --- | --- | --- |
| 1 | Transfer | A → B (ownerOf changes at once, the projection does not) | 0xa176fced7e7c552d82a5c92be49a271e6461f5ea247833972512b04fef28f754 | [0xa176fced…](https://explorer-test.qday.info/tx/0xa176fced7e7c552d82a5c92be49a271e6461f5ea247833972512b04fef28f754) |
| 2 | Distribute | Into the (tokenId, recordDate) pool | 0x3b15a35666a59beb1416d3b1c1d2dffe8f4762a63f99d2203eeb04e42ae36c30 | [0x3b15a356…](https://explorer-test.qday.info/tx/0x3b15a35666a59beb1416d3b1c1d2dffe8f4762a63f99d2203eeb04e42ae36c30) |
| 3 | Refused | B's claim reverts (NotFinal) | — | — |
| 4 | Open gap | registrar beginSettlement | 0x8403407946dc5ee8a722f2ddaeaaece8a1ad31451fd01aec1da32ae8892f0fed | [0x84034079…](https://explorer-test.qday.info/tx/0x8403407946dc5ee8a722f2ddaeaaece8a1ad31451fd01aec1da32ae8892f0fed) |
| 5 | Ratify | relayer finalizeSettlement (E2; the instants become final) | 0x81c0a1f4d1228af282f33e5405191c24431ae461c4ac6ab1147de66d2b8360ed | [0x81c0a1f4…](https://explorer-test.qday.info/tx/0x81c0a1f4d1228af282f33e5405191c24431ae461c4ac6ab1147de66d2b8360ed) |
| 6 | Claim | A claims the 0.10 distribution | 0xa05a63157d9a699a44c357afaa839795e422e26a7421addfcb40c415f8012da1 | [0xa05a6315…](https://explorer-test.qday.info/tx/0xa05a63157d9a699a44c357afaa839795e422e26a7421addfcb40c415f8012da1) |
| 7 | Declare call | GP declareCapitalCall | 0x1fbc0bbee3c7267fdd3ccf0b1b5922c6f2dc7e7544c38424604c9436815f8ca3 | [0x1fbc0bbe…](https://explorer-test.qday.info/tx/0x1fbc0bbee3c7267fdd3ccf0b1b5922c6f2dc7e7544c38424604c9436815f8ca3) |
| 8 | Pay call | A authorises, the relayer submits (0.25) | 0x37219ffef57f00690edf37f8f17f245fef600ff5a85941483510d44a9fcec970 | [0x37219ffe…](https://explorer-test.qday.info/tx/0x37219ffef57f00690edf37f8f17f245fef600ff5a85941483510d44a9fcec970) |
| 9 | Heartbeat | E3 confirming entry | 0xb98a4590f7d1d74cbe65fdc8b6b5f9b62423c8d085e808cca736473c4f425930 | [0xb98a4590…](https://explorer-test.qday.info/tx/0xb98a4590f7d1d74cbe65fdc8b6b5f9b62423c8d085e808cca736473c4f425930) |

## Read-only checks

```text
holderAsOf(1796970962) = 0x2f815e7B1293EC30a3934D6ec0F3D8Ff5005301B   ← who the distribution and the call belong to
ownerOf(#1)          = 0x9532e6d836e9A474daf46923A6fd2D40DFb35916   ← ownership alone would charge the wrong partner
isFinalAsOf(1796971202) = false   ← still provisional after the heartbeat instant
B's claim refused with: NotFinal
LP-A closing tUSD8: 250000 (base units, 6 decimals)
GP closing tUSD8: 550000
```

## Out of scope for this file

- The two receipts for the distribution and the call compare `holderAsOf` with `ownerOf`; they are read-only queries and have no tx hash
- The `STALE` freshness classification (watchtower) is not implemented yet and is not shown
