# Repo 版面

```text
QDay/
├── README.md                    # 提交入口：問題、架構圖、部署地址／commit／tx hash、重現步驟
├── .env.example                 # RPC、tUSD8 地址、角色地址；私鑰不入庫
├── package.json                 # 根任務：build / test / deploy / seed / demo / up
├── pnpm-workspace.yaml          # TS 工作區成員宣告
├── compose.yaml                 # app + registrar-sim + relayer 打包成一套
├── hackathon.md                 # 既有，比賽資訊
├── doc/
│   ├── overview.md              # 既有，設計稿
│   ├── layout.md               # 本文
│   ├── architecture.md         # 系統圖：角色 × 合約 × 錢流（評分要求 flowchart）
│   └── demo-script.md          # 三分鐘分鏡，對應 overview 的節奏表
├── contracts/                   # Foundry 專案
│   ├── foundry.toml             # evm_version = "shanghai"；legacy 交易；僅 HTTPS RPC
│   ├── src/
│   │   ├── FundUnit.sol         # ERC-721 本體 + IRegisterProjection（0x6309e170）+ 不變量檢查
│   │   ├── FundSettlement.sol   # IProjectionSettlement（0xf4a7d71b），投影唯一寫入者
│   │   ├── AsOfTreasury.sol     # 分配池與出資歸屬，同交易三次讀取，蓋章收據
│   │   ├── RegistrarAttestation.sol
│   │   ├── WatchtowerFreshnessLayer.sol
│   │   └── interfaces/          # 標準介面，自 Kit pin，不自行改寫 selector
│   ├── script/
│   │   ├── Deploy.s.sol         # 五合約 + registerId 綁定 + profile 參數；產出寫 deployments/
│   │   └── Seed.s.sol            # token #1–#4 發行 + initializeRegister（binding 版號 1）
│   ├── test/
│   │   ├── unit/                # gap 開關、deadline 與否決、五次權限呼叫、CEI
│   │   ├── invariant/           # append-only、effectiveAt 嚴格遞增、終局比較式、gap 單開
│   │   └── conformance/         # Kit conformance suite 跑在 FundUnit 與 FundSettlement 上
│   └── lib/
│       └── erc8415-kit/         # forge git dependency，pin commit（標準仍是 Draft）
├── packages/
│   ├── contracts-ts/            # forge build 產出的 ABI 與型別，全 TS 端唯一真相來源
│   └── shared/                  # 領域視圖模型、分段 getLogs、EIP-3009、legacy 送交易
├── app/                         # Vite + React SPA，四畫面
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
│       ├── main.tsx
│       ├── App.tsx              # router：四條 route 各掛一頁
│       ├── pages/               # 一畫面一資料夾，私有組件留在資料夾內
│       │   ├── console/          # Fund Console（GP）
│       │   ├── portal/          # LP Portal（LP-A／LP-B）
│       │   ├── registrar/       # Registrar Adapter（模擬器控制面）
│       │   └── timeline/        # Timeline（免登入，稽核者）
│       ├── components/          # 跨頁共用：Badge、交易列、地址顯示
│       ├── hooks/               # 跨頁共用 hooks
│       └── lib/                 # 讀合約、角色切換、與 packages/shared 的橋
├── services/                    # 兩個無頭服務，對應角色表裡兩個非人類角色
│   ├── registrar-sim/           # 行政代理模擬器：簽 attestation、心跳 cron、停止回應；
│   │                            #   掛唯讀「名冊」HTTP 端點，relayer 從中拉 proof
│   └── relayer/                 # 無特權：代送 finalize、EIP-3009 代付；獨立 key、無管理端點
├── scripts/
│   ├── gen-accounts.ts          # 產生六個角色的 key 與地址，寫入 .env（不入庫）
│   ├── fund-wallets.ts          # faucet 額度內配置 tUSD8 與 tQDAY
│   └── scenario.ts              # demo 情境驅動器：按 overview 時序逐步執行，印 tx hash
└── deployments/
    └── 44005/                   # 部署證據層：瀏覽器不能驗原始碼，這裡是真相
        ├── addresses.json       # 合約地址、registerId、profile 參數
        ├── commit.txt           # 部署當下 commit
        └── tx-hashes.md         # 關鍵交易清單，與 README 和 demo 每步對應
```

## app/src/pages 細部

一畫面一資料夾，route 掛在 `XxxPage.tsx`，私有組件與 hooks 留在資料夾內；跨頁共用的上提 `components/` 與 `hooks/`。

```text
app/src/pages/
├── console/
│   ├── ConsolePage.tsx          # 開基金、發單位、宣告分配與出資、在途清單
│   ├── DeclareDistribution.tsx
│   └── InFlightList.tsx
├── portal/
│   ├── PortalPage.tsx           # 部位（已確認／在途分開）、認領、繳款、轉讓
│   ├── ClaimPanel.tsx
│   ├── CallDuePanel.tsx
│   └── ReceiptCompare.tsx       # 兩張收據對照：holderAsOf 對 ownerOf
├── registrar/
│   ├── RegistrarPage.tsx        # 追認／否決、選 effectiveAt、心跳、停止回應
│   ├── RatifyVetoPanel.tsx
│   └── HeartbeatControl.tsx
└── timeline/
    ├── TimelinePage.tsx         # 免登入
    ├── ChainClock.tsx           # 鏈的時鐘，秒走
    ├── RegisterClock.tsx        # 名冊的時鐘，天走
    ├── DisputeWindow.tsx        # 從 openedAt 起算的陰影
    └── useProjectionHistory.ts  # 分段 getLogs、entry 重放
```

Badge 是跨頁組件（Timeline 的 `FINAL`／`PROVISIONAL`／`STALE`，LP Portal 的池子狀態都用它），放 `src/components/`。

## 各層說明

頂層入口。README 是評審第一站，必須自給自足：問題一句話、架構圖、部署地址與 tx hash、可複製的重現步驟。`.env.example` 只放公開值，私鑘由 `gen-accounts.ts` 產生寫入 `.env`。根 `package.json` 定義任務，一列指令走完重現動線。`compose.yaml` 把三個執行單元包成一套，對應提交要求允許的 Docker 交付選項。

`doc/`。設計文件層。`overview.md` 是源頭，`architecture.md` 補評分要求的 flowchart，`demo-script.md` 把 overview 的三分鐘節奏表展開成分鏡。實作偏離文件時，先改文件或改程式，不留暗差。

`contracts/`。Foundry 專案，五個合約對應 overview 的合約表。`interfaces/` 自 Kit pin commit 引入，selector 不可改寫。測試三層各有對象：`unit/` 覆蓋行為承諾，`invariant/` 覆蓋投影不變量，`conformance/` 用 Kit 的 suite 證明 FundUnit 與 FundSettlement 符合標準——這是「Integration depth」的現成證據。腳本命名跟 forge 慣例用 `.s.sol`。

`packages/`。`contracts-ts` 是生成物，不手改，重新生成走根任務。`shared` 把平台限制的處理只寫一次：分段 `eth_getLogs`、EIP-3009 簽名與提交（domain `tUSD8` 版本 2）、legacy 交易；加上領域視圖模型（entry、gap、徽章分類規則）。app 與 services 都消費它。

`app/`。Vite + React SPA，四個畫面對應 overview 的前端表。鏈上存取層放 `lib/` 而非常見的 `services/`，避免與頂層 `services/` 同名混淆。

`services/`。兩個 process，資料夾邊界即權限邊界。`registrar-sim` 持行政代理 key：簽 attestation、定期送確認 entry（心跳）、可被命令停止回應，同時掛唯讀的「名冊」HTTP 端點，讓名冊真的在鏈外，relayer 從端點拉 proof；「停止回應」對應 demo 的 `STALE` 段落。`relayer` 持無特權 key，只做兩件事：拉到 attestation 後代送 finalize，接收 EIP-3009 authorization 代付 gas；沒有管理端點，code review 可直接驗證「任何人可代送、代送不授予權利」。

`scripts/`。`gen-accounts.ts` 產生六個角色的 key；`fund-wallets.ts` 在 faucet 額度（每址 5 tUSD8、1 tQDAY）內配置資金；`scenario.ts` 按 overview 時序逐步驅動整個 demo，印出每步 tx hash 與 explorer 連結。影片用 UI 操作拍，驗收與重現用腳本跑，兩者產出同一組 hash。

`deployments/`。瀏覽器的合約驗證不可用，部署證據必須入庫：`addresses.json`（地址、registerId、profile 參數如 settlementPeriod 與前瞻上限）、`commit.txt`、`tx-hashes.md`。README 的地址表由此生成或引用。

## 設計詞彙的落點

| `overview.md` 的詞彙                       | 落點                                                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 五個合約                                   | `contracts/src/`                                                                                     |
| 標準介面（0x6309e170、0xf4a7d71b）         | `contracts/src/interfaces/`，自 Kit pin                                                              |
| 三個查詢的視圖與徽章分類                   | `packages/shared`                                                                                    |
| 四個畫面                                   | `app/src/pages/{console,portal,registrar,timeline}/`                                                 |
| 六個角色                                   | `app`（GP、LP-A、LP-B、稽核者）、`services/registrar-sim`（行政代理）、`services/relayer`（relayer） |
| 名冊在鏈外、非同步落後                     | `services/registrar-sim` 的唯讀名冊端點，relayer 從中拉 proof                                        |
| 心跳                                       | `services/registrar-sim` 的 cron                                                                     |
| 停止回應 → `STALE`                         | `services/registrar-sim` 的停止命令                                                                  |
| 對照模式兩張收據                           | `app/src/pages/portal/ReceiptCompare.tsx`                                                            |
| profile 參數（settlementPeriod、前瞻上限） | `Deploy.s.sol` 寫入，記錄於 `deployments/44005/addresses.json`                                       |
| faucet 額度內的資金配置                    | `scripts/fund-wallets.ts`                                                                            |
| 部署地址、commit、tx hash                  | `deployments/44005/` 與 README                                                                       |

## 重現動線

```text
forge build && forge test
  → Deploy.s.sol（產出寫入 deployments/44005/）
  → Seed.s.sol
  → gen-accounts.ts → fund-wallets.ts
  → compose up（app + registrar-sim + relayer）
  → 操作走 app 四畫面；驗收跑 scenario.ts
```

每一環的輸出（地址、hash）落到 `deployments/44005/`，README 引用同一路徑，demo 影片裡出現的 hash 與 `tx-hashes.md` 一致。

## 命名與既定選擇

- `pages/` 而非 `screens/`：跟隨 React 生態慣例（CRA 與 react-router 起手式的標準結構）。
- app 的鏈上存取層叫 `lib/` 而非 `services/`：避開與頂層 `services/` 同名。
- `packages/contracts-ts` 是生成物，不手改。
- 合約工具鏈用 Foundry：invariant 與 conformance 測試是重點展示項。若 Aevum Starter Kit 綁定 Hardhat，只替換 `contracts/` 內部，頂層形狀不變。
- Kit 以 forge git dependency 引入並 pin commit（標準仍是 Draft、上游未合併）。若 Kit 不可作為依賴，vendor 進 `contracts/src/interfaces/` 並標明出處與版本。
- 私鑘永不入庫：`.env.example` 只記公開值（RPC、tUSD8 地址、角色地址），key 由 `gen-accounts.ts` 產生寫入 `.env`。
- app 接真錢包或 demo burner keys，是 `app/` 內部的產品決定，不影響本版面。
