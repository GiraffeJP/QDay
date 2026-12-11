# registrar-sim

行政代理模擬器（demo 中「名冊在鏈外」的具體化）。持 `REGISTRAR_KEY`（.env，
不入庫），維護記憶體名冊、簽 attestation、發心跳，並掛唯讀名冊端點供
relayer 拉 proof。

| 端點 | 用途 |
| --- | --- |
| `GET /health` | 存活檢查 |
| `GET /register/entries` | 唯讀名冊：entry 與 attestation，relayer 從這裡拉 proof |
| `POST /register/ratify` | 追認轉讓（選 effectiveAt），簽 attestation |
| `POST /register/veto` | 否決；deadline 過後由開啟者取消 |
| `POST /register/heartbeat` | 送確認心跳（同 holder、更晚 effectiveAt 的 entry） |
| `POST /register/stop` | 停止回應：心跳與追認停擺，head 轉 `STALE`，池子轉爭議路徑 |

環境變數：`REGISTRAR_KEY`、`RPC_URL`、`REGISTRAR_SIM_PORT`（預設 8787）。

狀態：腳手架。路由已立，動作端點均回 501。
