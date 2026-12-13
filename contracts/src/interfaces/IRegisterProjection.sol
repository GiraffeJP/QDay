// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

/// @title IRegisterProjection — ERC-8415 projection interface (selector 0x6309e170)
///
/// Scaffold draft: structs and signatures derived from doc/overview.md, for type alignment only.
/// The deployed contracts use the pinned ERC8415-Kit interface instead; selectors must not change.
interface IRegisterProjection {
    struct Entry {
        address holder;             // holder confirmed by the register
        uint64 effectiveAt;          // effective time, Unix seconds, strictly increasing
        uint64 supersededAt;         // time it was superseded
        bytes32 contentCommitment;    // commitment to the register contents
        bytes32 prevCommitment;      // commitment of the previous entry
        string locator;              // locator inside the register
        uint64 version;              // binding version
    }

    struct Gap {
        bytes32 gapId;
        address expectedHolder;      // holder the gap was opened for
        bytes32 snapshotHash;        // anchors the register's starting state
        uint64 openedAt;             // time the gap opened
        uint64 deadline;             // at most settlementPeriod away
    }

    /// @dev Who the register shows at time t. Distributions are paid to, and capital calls charged to, this holder.
    ///      Reverts for times before the first entry.
    function holderAsOf(uint256 tokenId, uint64 t) external view returns (address);

    /// @dev Whether a later change can still rewrite this answer.
    ///      Finality rule: firstEntry.effectiveAt <= t < latestEntry.effectiveAt.
    ///      Returns false, without reverting, for times before the first entry.
    function isFinalAsOf(uint256 tokenId, uint64 t) external view returns (bool);

    /// @dev The entry in effect at time t. Reverts for times before the first entry.
    function entryAsOf(uint256 tokenId, uint64 t) external view returns (Entry memory);

    /// @dev Whether a change is in flight now. At most one open gap per token; zero value when none.
    function openGapOf(uint256 tokenId) external view returns (Gap memory);

    /// @dev When the open gap started; zero when none. The dispute-window shading starts here.
    function openedAt(uint256 tokenId) external view returns (uint64);
}
