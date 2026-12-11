# relayer

無特權代送者。與 registrar-sim 是分開的 process、分開的 key、無管理端點——
「只有 settlement authority 能開 gap、任何人可代送 finalize」的權限形態
在部署上就可查證（doc/layout.md〈原則〉）。

兩個職責：

1. 輪詢 registrar-sim 的唯讀名冊端點（`GET /register/entries`），拉到
   attestation 後代送 `finalizeSettlement`（驗證不讀 msg.sender）。
2. 接收 LP 的 EIP-3009 `receiveWithAuthorization` 簽名，驗綁定基金合約後
   代付 gas 送出（官方無 bundler／paymaster，收款與付款都走 EIP-3009）。

| 端點 | 用途 |
| --- | --- |
| `GET /health` | 存活檢查 |
| `POST /eip3009/receive` | EIP-3009 代付提交 |

環境變數：`RELAYER_KEY`、`RPC_URL`、`REGISTRAR_SIM_URL`（預設
`http://localhost:8787`）、`RELAYER_PORT`（預設 8788）。

狀態：腳手架。路由已立，動作端點回 501。
