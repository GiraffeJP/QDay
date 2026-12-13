// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

/// @title IProjectionSettlement — ERC-8415 settlement interface (selector 0xf4a7d71b)
///
/// Scaffold draft: signatures derived from doc/overview.md, for type alignment only.
/// The deployed contracts use the pinned ERC8415-Kit interface instead; selectors must not change.
interface IProjectionSettlement {
    /// @dev First entry at issuance, submitted by the administrator; its binding version is always 1,
    ///      later admissions are version 2 or more, so the two kinds of proof cannot be replayed as each other.
    function initializeRegister(uint256 tokenId, bytes calldata proof) external;

    /// @dev The administrator opens a gap for a state: expectedHolder and snapshotHash anchor the starting state,
    ///      the deadline is at most settlementPeriod away. Opening a second gap while one is open is refused.
    function beginSettlement(uint256 tokenId, address expectedHolder, bytes32 snapshotHash, uint64 deadline)
        external
        returns (bytes32 gapId);

    /// @dev Anyone may submit; verification does not read msg.sender. On success the same transaction consumes the proof,
    ///      records the height, appends the entry and closes the gap; on failure everything reverts.
    function finalizeSettlement(uint256 tokenId, bytes calldata proof) external;

    /// @dev After the deadline the opener cancels; cancelling before the deadline is refused.
    ///      This ends the dispute without changing the projection; unwinding funds belongs to the transfer agreement (out of scope).
    function cancelSettlement(uint256 tokenId, bytes32 gapId) external;

    /// @dev Only the administrator key; neither the current token holder nor the GP may.
    function isSettlementAuthority(address account) external view returns (bool);
}
