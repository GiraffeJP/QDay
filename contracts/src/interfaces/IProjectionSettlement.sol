// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IProjectionSettlement — ERC-8415 結算介面（selector 0xf4a7d71b）
///
/// 腳手架暫稿：簽名依 doc/overview.md 推導，僅供型別對齊。
/// 實作前以 ERC8415-Kit pin 的介面取代本檔，selector 不可變。
interface IProjectionSettlement {
    /// @dev 發行時的第一筆 entry，由行政代理提交；binding 版號固定 1，
    ///      後續 admission 版號至少 2，兩種證明無法互換重放。
    function initializeRegister(uint256 tokenId, bytes calldata proof) external;

    /// @dev 行政代理為某狀態開 gap：expectedHolder、snapshotHash 錨定起算狀態、
    ///      deadline 不得晚於 settlementPeriod。已有開放 gap 時再開被拒。
    function beginSettlement(uint256 tokenId, address expectedHolder, bytes32 snapshotHash, uint64 deadline)
        external
        returns (bytes32 gapId);

    /// @dev 任何人可代送；驗證不讀 msg.sender。成功時同一交易消費 proof、
    ///      記錄高度、追加 entry、關閉 gap；失敗全部回退。
    function finalizeSettlement(uint256 tokenId, bytes calldata proof) external;

    /// @dev deadline 過後由開啟者取消；deadline 之前取消被拒。
    ///      結束爭議但投影不變，資金回捲屬轉讓協議（範圍外）。
    function cancelSettlement(uint256 tokenId, bytes32 gapId) external;

    /// @dev 只認行政代理 key；token 現持有人不行，GP 也不行。
    function isSettlementAuthority(address account) external view returns (bool);
}
