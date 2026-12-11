// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IRegisterProjection — ERC-8415 投影介面（selector 0x6309e170）
///
/// 腳手架暫稿：結構與簽名依 doc/overview.md 推導，僅供型別對齊。
/// 實作前以 ERC8415-Kit pin 的介面取代本檔，selector 不可變。
interface IRegisterProjection {
    struct Entry {
        address holder;             // 名冊確認人
        uint64 effectiveAt;          // 生效時點，Unix 秒，嚴格遞增
        uint64 supersededAt;         // 被取代時點
        bytes32 contentCommitment;    // 名冊內容承諾
        bytes32 prevCommitment;      // 前一筆的承諾
        string locator;              // 名冊內的定位
        uint64 version;              // binding 版號
    }

    struct Gap {
        bytes32 gapId;
        address expectedHolder;      // 為誰開的 gap
        bytes32 snapshotHash;        // 錨定名冊起算狀態
        uint64 openedAt;             // gap 開啟時點
        uint64 deadline;             // 不得晚於 settlementPeriod
    }

    /// @dev t 時刻名冊上是誰。分配付給誰、出資向誰收都靠它。
    ///      早於第一筆 entry 的時點 revert。
    function holderAsOf(uint256 tokenId, uint64 t) external view returns (address);

    /// @dev 這個答案還會不會被後來的變更改寫。
    ///      終局規則：firstEntry.effectiveAt <= t < latestEntry.effectiveAt。
    ///      早於第一筆 entry 的時點回 false，不 revert。
    function isFinalAsOf(uint256 tokenId, uint64 t) external view returns (bool);

    /// @dev t 時刻生效的 entry。早於第一筆 entry 的時點 revert。
    function entryAsOf(uint256 tokenId, uint64 t) external view returns (Entry memory);

    /// @dev 此刻有沒有變更在途。一 token 至多一個開放 gap；無 gap 回零值。
    function openGapOf(uint256 tokenId) external view returns (Gap memory);

    /// @dev 在途 gap 從何時開啟；無 gap 時為零。爭議窗口陰影從這裡起算。
    function openedAt(uint256 tokenId) external view returns (uint64);
}
