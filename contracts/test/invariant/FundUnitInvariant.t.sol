// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

/// 腳手架：不變量測試掛點。
/// 覆蓋清單（doc/overview.md〈資料模型〉）：
///   - entries 只可追加（append-only）
///   - effectiveAt 嚴格遞增
///   - 終局規則：isFinalAsOf(tokenId, t) == true iff
///     firstEntry.effectiveAt <= t < latestEntry.effectiveAt
///   - 開放中的 gap 不使已終局的時點變暫定
///
/// 合約實作後：setUp 以 targetContract 接上 FundUnit／FundSettlement 的 handler，
/// 不變量案例以 invariant_* 前綴展開（此處佔位用普通 test，避免無 target 可 fuzz）。
contract FundUnitInvariantTest is Test {
    function test_scaffold_placeholder() public pure {
        assertTrue(true, unicode"腳手架佔位");
    }
}
