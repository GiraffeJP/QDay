# 關鍵交易（chain ID 44005）

瀏覽器的合約驗證功能尚未可用；本檔與 `addresses.json`、`commit.txt` 是部署證據。
部署與 demo 每一步的 tx hash 由 `scripts/scenario.ts` 與部署腳本填入，
與 README 及影片對應。explorer：<https://explorer-test.qday.info>

| # | 步驟 | 動作 | tx hash | explorer 連結 |
| - | --- | --- | --- | --- |
| 1 | 發行 | initializeRegister（E1 確認 A） | — | — |
| 2 | 轉讓 | A → B（ownerOf 立刻變，投影未動） | — | — |
| 3 | 分配 | 進 (tokenId, recordDate) 池 | — | — |
| 4 | 被拒 | B 認領 revert | — | — |
| 5 | 追認 | finalize（E2，gap 關閉，時點終局） | — | — |
| 6 | 認領 | A 領分配 0.10 | — | — |
| 7 | 繳款 | A 繳出資 0.25 | — | — |
| 8 | 心跳 | E3 確認 entry | — | — |
