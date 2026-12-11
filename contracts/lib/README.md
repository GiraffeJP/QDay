# lib

forge 依賴落點。

- `forge-std`：已 vendor v1.17.0（MIT），純檔案入庫——plain `git clone` 即可 build，
  無需 `--recurse-submodules`。升級：刪除本目錄後 `forge install foundry-rs/forge-std`
  並移除其 `.git` 目錄與根層 `.gitmodules`。
- `erc8415-kit`：尚未引入。實作期以 `forge install <erc8415-kit-repo>@<commit>`
  pin commit（標準仍是 Draft、上游未合併，必須 pin）；引入後在 `foundry.toml`
  補 remapping，並以 Kit 的介面取代 `src/interfaces/` 的暫稿——
  selector（0x6309e170／0xf4a7d71b）不可變。
