// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {IRegisterProjection} from "../lib/erc8415-kit/IRegisterProjection.sol";
import {IProjectionSettlement} from "../lib/erc8415-kit/IProjectionSettlement.sol";

interface ISettlementToken {
    function transfer(address to, uint256 value) external returns (bool);
    function receiveWithAuthorization(
        address from, address to, uint256 value, uint256 validAfter,
        uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s
    ) external;
}

contract AsOfTreasury {
    error Unauthorized();
    error InvalidAmount();
    error InvalidInstant();
    error AlreadyDeclared();
    error Unavailable();
    error Contested();
    error NotFinal();
    error WrongHolder();
    error TransferFailed();
    error AuthorizationAlreadyUsed();
    error AuthorizationScopeMismatch();

    struct Authorization {
        uint256 validAfter;
        uint256 validBefore;
        bytes32 nonce;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    address public immutable manager;
    ISettlementToken public immutable token;
    IRegisterProjection public immutable projection;
    IProjectionSettlement public immutable settlement;
    mapping(uint256 => mapping(uint64 => uint256)) public distributions;
    mapping(uint256 => mapping(uint64 => address)) public distributionRecipient;
    mapping(uint64 => uint256) public capitalCalls;
    mapping(uint256 => mapping(uint64 => address)) public capitalCallPayer;
    mapping(address => mapping(bytes32 => bool)) private usedAuthorizations;

    event DistributionDeclared(uint256 indexed tokenId, uint64 indexed instant, uint256 amount);
    event DistributionClaimed(uint256 indexed tokenId, uint64 indexed instant, address indexed holder, uint256 amount);
    event CapitalCallDeclared(uint64 indexed instant, uint256 amount);
    event CapitalCallPaid(uint256 indexed tokenId, uint64 indexed instant, address indexed holder, uint256 amount);

    constructor(address fundManager, ISettlementToken currency, IRegisterProjection register, IProjectionSettlement engine) {
        if (fundManager == address(0)) revert Unauthorized();
        manager = fundManager;
        token = currency;
        projection = register;
        settlement = engine;
    }

    function declareDistribution(uint256 tokenId, uint64 instant, uint256 amount, Authorization calldata authorization)
        external
    {
        if (msg.sender != manager) revert Unauthorized();
        validateDeclaration(instant, amount);
        if (distributions[tokenId][instant] != 0) revert AlreadyDeclared();
        projection.entryAsOf(tokenId, instant);
        distributions[tokenId][instant] = amount;
        collect(manager, amount, authorization);
        emit DistributionDeclared(tokenId, instant, amount);
    }

    function claimDistribution(uint256 tokenId, uint64 instant) external {
        uint256 amount = distributions[tokenId][instant];
        if (amount == 0 || distributionRecipient[tokenId][instant] != address(0)) revert Unavailable();
        if (!projection.isFinalAsOf(tokenId, instant)) revert NotFinal();
        address holder = projection.holderAsOf(tokenId, instant);
        if (holder != msg.sender) revert WrongHolder();
        if (settlement.openGapOf(tokenId) != bytes32(0)) revert Contested();
        distributionRecipient[tokenId][instant] = holder;
        if (!token.transfer(holder, amount)) revert TransferFailed();
        emit DistributionClaimed(tokenId, instant, holder, amount);
    }

    function declareCapitalCall(uint64 instant, uint256 amount) external {
        if (msg.sender != manager) revert Unauthorized();
        validateDeclaration(instant, amount);
        if (capitalCalls[instant] != 0) revert AlreadyDeclared();
        capitalCalls[instant] = amount;
        emit CapitalCallDeclared(instant, amount);
    }

    function payCapitalCall(uint256 tokenId, uint64 instant, address payer, bytes32 salt, Authorization calldata authorization)
        external
    {
        uint256 amount = capitalCalls[instant];
        if (amount == 0 || capitalCallPayer[tokenId][instant] != address(0)) revert Unavailable();
        if (!projection.isFinalAsOf(tokenId, instant)) revert NotFinal();
        address holder = projection.holderAsOf(tokenId, instant);
        if (payer != holder) revert WrongHolder();
        if (settlement.openGapOf(tokenId) != bytes32(0)) revert Contested();
        if (authorization.nonce != capitalCallNonce(tokenId, instant, payer, salt)) revert AuthorizationScopeMismatch();
        capitalCallPayer[tokenId][instant] = holder;
        collect(holder, amount, authorization);
        if (!token.transfer(manager, amount)) revert TransferFailed();
        emit CapitalCallPaid(tokenId, instant, holder, amount);
    }

    function capitalCallNonce(uint256 tokenId, uint64 instant, address payer, bytes32 salt) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), tokenId, instant, payer, salt));
    }

    function validateDeclaration(uint64 instant, uint256 amount) private view {
        if (amount == 0) revert InvalidAmount();
        if (instant > block.timestamp) revert InvalidInstant();
    }

    function collect(address payer, uint256 amount, Authorization calldata auth) private {
        if (usedAuthorizations[payer][auth.nonce]) revert AuthorizationAlreadyUsed();
        usedAuthorizations[payer][auth.nonce] = true;
        token.receiveWithAuthorization(
            payer, address(this), amount, auth.validAfter, auth.validBefore, auth.nonce, auth.v, auth.r, auth.s
        );
    }
}
