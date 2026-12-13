// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {RegisterProjection} from "../lib/erc8415-kit/RegisterProjection.sol";
import {IERC165} from "forge-std/interfaces/IERC165.sol";
import {IERC721, IERC721TokenReceiver} from "forge-std/interfaces/IERC721.sol";

contract FundUnit is RegisterProjection, IERC721 {
    error Unauthorized();
    error InvalidToken();
    error InvalidRecipient();
    error UnexpectedValue();
    error EffectiveTimeTooFarAhead();

    address public immutable manager;
    uint64 public immutable maxFutureOffset;
    mapping(uint256 => address) private owners;
    mapping(address => uint256) private balances;
    mapping(uint256 => address) private approvals;
    mapping(address => mapping(address => bool)) private operators;

    constructor(bytes32 registerIdentifier, address settlementAuthority, address fundManager, uint64 futureOffset)
        RegisterProjection(registerIdentifier, settlementAuthority)
    {
        if (fundManager == address(0)) revert Unauthorized();
        manager = fundManager;
        maxFutureOffset = futureOffset;
    }

    function supportsInterface(bytes4 id) public pure override(RegisterProjection, IERC165) returns (bool) {
        return id == type(IERC721).interfaceId || super.supportsInterface(id);
    }

    function mint(address recipient, uint256 tokenId) external {
        if (msg.sender != manager) revert Unauthorized();
        if (recipient == address(0)) revert InvalidRecipient();
        if (owners[tokenId] != address(0)) revert InvalidToken();
        owners[tokenId] = recipient;
        ++balances[recipient];
        emit Transfer(address(0), recipient, tokenId);
    }

    function ownerOf(uint256 tokenId) public view returns (address owner) {
        owner = owners[tokenId];
        if (owner == address(0)) revert InvalidToken();
    }

    function balanceOf(address owner) external view returns (uint256) {
        if (owner == address(0)) revert InvalidRecipient();
        return balances[owner];
    }

    function approve(address approved, uint256 tokenId) external payable {
        if (msg.value != 0) revert UnexpectedValue();
        address owner = ownerOf(tokenId);
        if (msg.sender != owner && !operators[owner][msg.sender]) revert Unauthorized();
        approvals[tokenId] = approved;
        emit Approval(owner, approved, tokenId);
    }

    function getApproved(uint256 tokenId) external view returns (address) {
        ownerOf(tokenId);
        return approvals[tokenId];
    }

    function setApprovalForAll(address operator, bool approved) external {
        operators[msg.sender][operator] = approved;
        emit ApprovalForAll(msg.sender, operator, approved);
    }

    function isApprovedForAll(address owner, address operator) external view returns (bool) {
        return operators[owner][operator];
    }

    function transferFrom(address from, address to, uint256 tokenId) public payable {
        if (msg.value != 0) revert UnexpectedValue();
        address owner = ownerOf(tokenId);
        if (to == address(0)) revert InvalidRecipient();
        if (from != owner || (msg.sender != owner && approvals[tokenId] != msg.sender && !operators[owner][msg.sender])) {
            revert Unauthorized();
        }
        delete approvals[tokenId];
        --balances[from];
        ++balances[to];
        owners[tokenId] = to;
        emit Transfer(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) external payable {
        safeTransferFrom(from, to, tokenId, "");
    }

    function safeTransferFrom(address from, address to, uint256 tokenId, bytes memory data) public payable {
        transferFrom(from, to, tokenId);
        if (to.code.length != 0
            && IERC721TokenReceiver(to).onERC721Received(msg.sender, from, tokenId, data)
                != IERC721TokenReceiver.onERC721Received.selector) revert InvalidRecipient();
    }

    function _validateAdmission(uint256 tokenId, uint64 effectiveAt) internal view override {
        ownerOf(tokenId);
        if (effectiveAt > block.timestamp + maxFutureOffset) revert EffectiveTimeTooFarAhead();
    }
}
