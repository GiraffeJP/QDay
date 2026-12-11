# 時點資本帳

本文檔是 ERC-8415 的設計文件。其主要思路是解決私募基金的分配與出資，按名冊確認的時點歸屬，以 tUSD8 結算。

文件狀態：設計稿。合約、部署與 demo 腳本已實作；系統架構見 `architecture.md`，部署證據見 `deployments/44005/`。

## 背景

ERC-8415 定義了一種投影。鏈外的名冊，例如房屋登記、授權名冊、保管名冊或合夥人名冊，然而更新是非同步的；每一次變更都帶一個生效時點與內容承諾。標準把這些變更投影成一條只可追加、生效時點嚴格遞增的序列。第一筆 entry 之後的任何時點都解析出唯一一個名冊確認人；更早的時點，`entryAsOf` 與 `holderAsOf` 會 revert，`isFinalAsOf` 回傳 false 而不 revert。這個答案日後會不會被改寫，由同一組不變量判定。

標準目前是 Draft，上游 PR 尚未合併。可用的實作在 ERC8415-Kit。

本專案在標準之上做應用，該應用嘗試解決的問題是：在名冊落後於鏈的這段期間，基金的派息的歸屬問題。

## 為什麼選擇私募基金場景

私募基金的單位轉讓牽涉三個不同的時間。

交易日由鏈決定，`ownerOf` 在一個區塊內就改變。登記日由行政代理決定，轉讓要經 GP 同意才記入合夥人名冊，可能是數週之後，也可能被拒絕。事件日由基金決定，分配有 record date，出資有生效時點。

事件日落在交易日之後、登記日之前的窗口很常見。如果這種情況發生，分配要給窗口內的哪個角色？現行做法是把錢保留在基金，等名冊確立後由有權者提出請求，然後依賴於人工比對名冊與轉讓協議。出資則是更加麻煩的場景，它是一筆負債，慣例是靠轉讓協議的附表把某段期間的義務分給買方或賣方。

因此解決這些問題實質需要是相同的：需要知道某個時點名冊上是誰，以及在隨後的時間內該結果是否還會發生變更。ERC-721 只回答現在誰持有，而無法對未來做出承諾和保證。

## 資料模型

系統同時暴露兩個部位。`ownerOf` 是可交易部位，隨市場移動，任何時候都不被封鎖。`holderAsOf(tokenId, t)` 是名冊在該時點確認的人，只有在名冊的變更被證明之後才會移動。

entry 只攜帶 holder、生效與被取代時點、對內容的 commitment、前一筆的 commitment、名冊裡的 locator 與版號。名冊內容不上鏈，鏈上是承諾與定位；合夥人身分與出資條款留在名冊裡。

三個查詢各有用途，不能互相替代。

`holderAsOf` 回答 t 時刻名冊上是誰，分配付給誰、出資向誰收都靠它。`isFinalAsOf` 回答這個答案還會不會被後來的變更改寫，分配池能不能清算、放款能不能執行靠它。`openGapOf` 與 `openedAt` 回答此刻有沒有變更在途、從何時開始，用來標記爭議窗口。

爭議中的判定：gap 在該時點當時或之前開啟，該時點才算爭議中；之後才開啟的 gap 不波及更早的時點。timeline 頁面的陰影從 `openedAt` 起算。

終局規則是一個比較：

```
isFinalAsOf(tokenId, t) == true
  iff  firstEntry.effectiveAt <= t < latestEntry.effectiveAt
```

開放中的 gap 不會使已經終局的時點變成暫定。本專案把「有 gap 就不付款」寫成應用政策，在付款交易內檢查；標準的終局條件只有上面那條比較。

標準要求投影介面由 ERC-721 合約本身實作，因此單位的 token 合約與投影是同一個合約。

## 場景設定

示範用一個基金、一類單位、四個 token（#1 到 #4），追蹤 #1 由 A 轉讓給 B 的過程。金額刻意壓小，配合 faucet 每個地址 5 tUSD8 的上限：分配每單位 0.10，出資每單位 0.25（承諾額的 25%），轉讓價 0.60。

時點一律是 Unix 秒，與 `block.timestamp` 同尺度，名冊時間與鏈上時間可以直接比較。下表的 1000 到 2000 是縮小的示意值，實作用真實時間戳記。profile 另設前瞻上限，過遠的未來 effectiveAt 會被拒絕，因為一筆遠期 entry 會讓該 token 的投影永久無法再前進。

名冊的時鐘刻意落後於鏈。

| 時點 | 名冊紀錄                | 鏈上同時發生                    | 可觀察狀態                                          |
| ---: | ----------------------- | ------------------------------- | --------------------------------------------------- |
| 1000 | E1 確認 A，第一筆 entry | 發行完成                        | `holderAsOf(1000) = A`                              |
|    — | —                       | A 把 #1 轉給 B                  | `ownerOf = B`，投影未動                             |
| 1500 | 尚無                    | GP 宣告分配，recordDate = 1500  | `holderAsOf(1500) = A`，`isFinalAsOf(1500) = false` |
| 1700 | 尚無                    | GP 宣告出資，callInstant = 1700 | 歸屬 A，仍是暫定                                    |
| 1800 | E2 追認 A→B             | 到鏈，gap 關閉                  | 1500 與 1700 同時變終局                             |
| 2000 | E3 確認心跳，仍是 B     | 到鏈                            | 1800 到 2000 變終局，2000 之後仍暫定                |

1500 的分配屬於 A，儘管 token 當時已在 B 手上。E2 到鏈之前 `isFinalAsOf(1500)` 為 false，錢既不進 B 也不退回，留在以 `(tokenId, 1500)` 為鍵的分配池；E2 到鏈後該時點終局，A 才把 0.10 領走。

1700 的出資屬於 A，即使 B 當時已經持有 token。合約向 `holderAsOf(1700)` 收取 0.25。若改用 `ownerOf` 結算，會向 B 收，收錯人。

同一筆轉讓因此同時改變兩個方向的錢：A 收 0.10，A 付 0.25，B 只承接剩餘的承諾額。基金與合夥人之間的 tUSD8 是雙向流動。

## 轉讓流程

發行。第一筆 entry 也帶 proof，由行政代理以 `initializeRegister` 提交。它沒有前一筆可以連結，binding 版號固定為 1，後續 admission 的版號至少是 2，兩種證明無法互換重放。

正常路徑。行政代理為 A→B 開一個 gap，`expectedHolder` 設為 B，`snapshotHash` 錨定名冊的起算狀態，這樣為某個狀態開的 gap 收不到為另一個狀態產生的證明。deadline 不得晚於 settlementPeriod。本實作跟隨 Kit：一個 token 至多一個開放 gap，已有 gap 時再開會被拒，不提供 supersession。B 在這段期間照常持有並可再轉讓，投影不動。

名冊把 A→B 記入並簽出 attestation 後，任何人都可以代送 finalize。合約驗證 proof 綁定了鏈、合約、token、settlement、holder、snapshot、前後 commitment、版號與生效時點；遠端高度必須嚴格高於該 token 上次消費的高度，proof 一經消費不可重放。成功時在同一個交易裡消費 proof、記錄高度、追加 entry、關閉 gap，失敗則全部回退。1500 與 1700 這兩個早於 1800 的時點在此刻一起變成終局。關閉 gap 本身不授予終局：先前的區間由後到的 entry 關閉，走的是平常的 later-admission 規則，結算動作沒有另外賦予效力。

否決路徑。行政代理選擇不追認，deadline 過後由開啟者取消，deadline 之前取消會被拒，避免名冊已經定案的紀錄被單方面丟下。`cancelSettlement` 結束爭議，但投影不變：B 仍是 `ownerOf`，A 仍是 1500 的確認人，分配池仍指向 A。資金如何回捲屬於轉讓協議與商業條款，協議不提供 clawback，這一塊在 demo 中標為範圍外。

權限。`isSettlementAuthority` 只對行政代理的 key 回傳 true。token 現在持有人不行，GP 也不行，轉讓 token 不會改變這個判斷。`finalizeSettlement` 開放給任何帳號，驗證不讀 `msg.sender`。

## 分配與出資

分配以 `(tokenId, instant)` 為鍵進入池子。認領時在同一個交易裡讀三次：`isFinalAsOf` 必須為 true，`holderAsOf` 必須是呼叫者，`openGapOf` 必須為零（本應用的政策）。狀態在外部呼叫之前寫入，金額依宣告時的定額支付，不依合約餘額。

出資反向。每次 call 定義為 `(callInstant, amountPerUnit)`，繳款交易內讀 `holderAsOf(callInstant)`，只有那個時點被名冊確認的人付得成。B 在 call 之後接手、名冊未追認時，不會被扣到一筆不屬於他的錢；A 也躲不掉。

對照模式把同一筆計算改用 `ownerOf`，畫面上兩張收據並列：左邊付給 A，右邊付給 B。差額就是名冊落後的代價。

心跳。讓一個時點變終局的是任何一筆生效時點更晚的 entry；holder 沒有變動時，確認同一個 holder 的 entry 是唯一的來源，所以 profile 要提供產生它的方法，本專案由行政代理定期送出確認 entry。沒有它，較新的時點停在暫定。心跳停止時，watchtower 把 head 標為 `STALE`，與仍在等待的 `FRESH_PENDING` 分開顯示，池子轉入爭議路徑。

## 參與者

| 角色          | key                     | 職責                                   | 對應                                  |
| ------------- | ----------------------- | -------------------------------------- | ------------------------------------- |
| GP 與基金經理 | EOA                     | 宣告分配與出資、設 record date 與參數  | 合約 owner，不是 settlement authority |
| 行政代理      | 獨立 EOA，demo 為模擬器 | 開關 gap、簽 attestation、發心跳、否決 | `isSettlementAuthority == true`       |
| LP-A          | EOA                     | 轉讓、認領自己那期分配、繳自己那期出資 | 名冊確認人                            |
| LP-B          | EOA                     | 買入、承接承諾額                       | `ownerOf` 已是他，`holderAsOf` 還不是 |
| Relayer       | 無特權 EOA              | 代送 finalize                          | 任何人可代送，送 proof 不授予權利     |
| 稽核者        | 免登入                  | 重查任何時點                           | 三個查詢                              |

demo 會示範五次呼叫：LP-A、GP、LP-B 分別嘗試 `beginSettlement` 都被拒，行政代理成功；接著由 relayer 代送 finalize 也成功。

## 合約

| 合約                       | 職責                                                                                                                                     | 介面                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `FundUnit`                 | ERC-721 本體，同時實作投影並內建不變量檢查；`registerId` 綁定基金與行政代理身分                                                          | `IRegisterProjection`，`0x6309e170`   |
| `FundSettlement`           | 投影的唯一寫入者。gap 生命週期、deadline 與 settlementPeriod、proof 驗證、原子寫入；binding 對外可讀，relayer 可在鏈下先算出合約要驗什麼 | `IProjectionSettlement`，`0xf4a7d71b` |
| `AsOfTreasury`             | 分配池與出資歸屬，同交易內三次讀取，蓋章收據                                                                                             | 應用層                                |
| `RegistrarAttestation`     | attestation 驗證器，沿用 Kit 的 EIP-191／secp256k1 版本                                                                                  | 應用層                                |
| `WatchtowerFreshnessLayer` | 新鮮度分類，沿用 Kit 的 watchtower；可選，`STALE` 徽章依賴此合約                                                                         | 應用層                                |

Kit 的 `RegisterProjection` 是獨立合約、以 tokenId 為鍵、不綁 ERC-721，而規格要求投影介面由 token 合約本身實作，所以 `FundUnit` 把投影儲存與不變量檢查併入 token 合約；`FundSettlement` 沿用 Kit `ProjectionSettlement` 的形態，在 Kit 中它是投影的 source authority，寫入只經過它開的 gap。規格同時要求投影與結算兩種一致性各自宣告：沒有結算介面的實作仍然有投影。

## 部署與環境

|        |                                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------- |
| 網路   | QDay Aevum Testnet，chain ID 44005                                                                                        |
| RPC    | `https://rpc-test.qday.info`，僅 HTTPS，無 WebSocket                                                                      |
| 瀏覽器 | `https://explorer-test.qday.info`                                                                                         |
| Gas    | tQDAY，約 1 gwei。Discord faucet 每個帳號與每個地址各限領一次，1 tQDAY 加 5 tUSD8                                         |
| 結算幣 | tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`，6 位小數，EIP-712 domain 為 `tUSD8` 版本 2，支援 EIP-2612 與 EIP-3009 |
| EVM    | Shanghai，不可使用 Cancun opcode                                                                                          |

工程上的幾點。官方沒有 bundler 與 paymaster，收款與付款都走 EIP-3009，由無特權 relayer 代付 gas，`receiveWithAuthorization` 綁定基金合約，避免簽名被搶成一般轉帳。`eth_getLogs` 每次上限 1,000 個區塊，索引查詢要自行分段。瀏覽器的合約驗證功能尚未可用，README 需要放部署地址、commit 與 tx hash。交易以 legacy 類型送出。

## 前端

一個 web app，四個畫面。

Fund Console 給 GP：開基金、發單位、宣告分配與出資、看在途清單。

LP Portal 給合夥人：看部位，已確認與在途分開顯示，認領分配，繳出資，轉讓。

Registrar Adapter 給行政代理，demo 中是模擬器：追認或否決轉讓、選 effectiveAt、發心跳、停止回應。

Timeline 免登入：兩條時間軸並排，左邊是鏈的時鐘以秒走，右邊是名冊的時鐘以天走，中間的陰影區是爭議窗口。每個時點標一枚 `FINAL`、`PROVISIONAL` 或 `STALE` 徽章，徽章對應錢的不同處置。

## Demo 內容

- 發行與第一筆名冊紀錄，顯示 `RegisterInitialized` 與 `registerId`
- A 把 #1 轉給 B，`ownerOf` 立刻改變，投影顯示未動
- GP 宣告分配，錢進入池子，徽章顯示暫定
- B 嘗試認領被拒，畫面顯示 revert 原因
- 名冊追認，1500 與 1700 同時終局，A 領走分配、A 繳出資，兩筆錢同時動
- 對照模式把同一筆出資改用 `ownerOf` 計算，向 B 收
- 收據重查：同一時點事後再讀，答案不變
- 行政代理停止回應，head 標為 `STALE`，池子轉爭議路徑
- 否決路徑：deadline 過後取消，投影不變

拍攝節奏大約三分鐘：開場講名冊落後（20 秒）、權限矩陣（30 秒）、轉讓不凍結（20 秒）、分配進池與認領被拒（40 秒）、出資歸屬與對照模式（40 秒）、名冊追認與兩筆錢（30 秒）、收據與 `STALE`（20 秒）、邊界聲明（10 秒）。

## 名詞

| 中文       | 英文                       | 出處                                   |
| ---------- | -------------------------- | -------------------------------------- |
| 名冊       | register                   | ERC-8415                               |
| 名冊確認人 | confirmed holder           | `holderAsOf`                           |
| 可交易部位 | tradeable position         | `ownerOf`                              |
| 終局       | final                      | `isFinalAsOf`                          |
| 暫定       | provisional                | `isFinalAsOf`                          |
| 在途       | open gap                   | `openGapOf`                            |
| 爭議中     | contested                  | gap 的 `openedAt` 早於或等於該時點     |
| 確認心跳   | confirming entry           | 同 holder、更晚 `effectiveAt` 的 entry |
| 行政代理   | fund administrator         | 本專案                                 |
| 分配、出資 | distribution、capital call | 本專案                                 |
| 分配池     | claim pool                 | 本專案                                 |

## 參考

規範草案：ERC-8415, Asynchronous Register Projection for NFTs，Draft，上游 PR 尚未合併。

參考實作：ERC8415-Kit（CC0），含合約、TypeScript 與 Python SDK、conformance suite。

新鮮度層：watchtower，EIP-712 attestation、key rotation，分類 `UNKNOWN`／`STALE`／`FRESH_PENDING`／`FRESH_FINAL`。討論中同意把 `FRESH_FINAL` 改名 `REORG_SAFE`，以區分 reorg 安全與名冊終局，repo 目前仍是舊名，demo 按現名顯示。

消費端範例：`RecordDateClaim.sol`，同交易讀取的參考寫法。

平台：Aevum Starter Kit（MIT），鏈設定、EIP-3009 gasless checkout、分段讀取 log。
