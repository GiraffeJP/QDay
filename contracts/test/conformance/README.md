# Conformance

ERC8415-Kit 的 conformance suite 跑在本專案的合約上：

- `FundUnit` 實作 `IRegisterProjection`（selector 0x6309e170）
- `FundSettlement` 實作 `IProjectionSettlement`（selector 0xf4a7d71b）

前置：Kit 以 forge dependency pin 進 `contracts/lib/erc8415-kit`
（見 `foundry.toml` 的說明與 `lib/README.md`）。引入後把 suite 的
宣告與案例接進本資料夾，`pnpm test` 即納入。

狀態：腳手架佔位，Kit pin 後展開。
