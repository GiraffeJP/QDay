// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IRegisterProjection} from "../../lib/erc8415-kit/IRegisterProjection.sol";
import {IProjectionSettlement} from "../../lib/erc8415-kit/IProjectionSettlement.sol";
import {FundUnit} from "../../src/FundUnit.sol";
import {FundSettlement} from "../../src/FundSettlement.sol";
import {RegistrarAttestation} from "../../src/RegistrarAttestation.sol";
import {AsOfTreasury, ISettlementToken} from "../../src/AsOfTreasury.sol";

contract GuardsCurrency is ISettlementToken {
    mapping(address => uint256) public balanceOf;

    function mint(address account, uint256 amount) external {
        balanceOf[account] += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function receiveWithAuthorization(
        address from, address to, uint256 amount, uint256, uint256, bytes32, uint8, bytes32, bytes32
    ) external {
        require(to == msg.sender);
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}

/// @notice `AsOfTreasury` refusal paths. The README states "three reads inside the payment transaction, state written before transfer";
/// each refusal condition is hit once here, so every claim has a matching test.
contract AsOfTreasuryGuardsTest is Test {
    uint256 private constant REGISTRAR_KEY = 0x8415;
    address private constant SELLER = address(0xA);
    address private constant BUYER = address(0xB);
    uint64 private constant FIRST = 1000;
    uint64 private constant RECORD_DATE = 1500;
    uint64 private constant ADMITTED_AT = 1800;

    address private registrar;
    FundUnit private unit;
    FundSettlement private settlement;
    GuardsCurrency private currency;
    AsOfTreasury private treasury;

    function setUp() public {
        vm.warp(2000);
        registrar = vm.addr(REGISTRAR_KEY);
        RegistrarAttestation verifier = new RegistrarAttestation(keccak256("guards"), registrar);
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 1);
        unit = new FundUnit(keccak256("guards register"), predicted, address(this), 300);
        settlement = new FundSettlement(address(unit), address(verifier), 2 days, registrar);
        currency = new GuardsCurrency();
        treasury = new AsOfTreasury(
            address(this), currency, IRegisterProjection(address(unit)), IProjectionSettlement(address(settlement))
        );

        unit.mint(SELLER, 1);
        bytes32 locator = keccak256("reference");
        bytes32 commitment = keccak256("holder A");
        bytes memory initProof = sign(settlement.initializationBinding(1, commitment, locator, SELLER, FIRST));
        vm.prank(registrar);
        settlement.initializeRegister(1, commitment, locator, SELLER, FIRST, initProof);

        vm.prank(SELLER);
        unit.transferFrom(SELLER, BUYER, 1);

        currency.mint(address(this), 1_000_000);
        AsOfTreasury.Authorization memory auth;
        treasury.declareDistribution(1, RECORD_DATE, 100_000, auth);

        bytes32 gap = keccak256("admission");
        vm.prank(registrar);
        settlement.beginSettlement(1, gap, BUYER, commitment, 2100);
        bytes32 admitted = keccak256("holder B");
        bytes32 locator2 = keccak256("reference 2");
        bytes memory admissionProof = sign(settlement.admissionBinding(gap, admitted, locator2, ADMITTED_AT));
        vm.prank(registrar);
        settlement.finalizeSettlement(gap, admitted, locator2, ADMITTED_AT, admissionProof);
    }

    function testClaimIsRefusedWhileAnotherSettlementIsOpen() external {
        bytes32 second = keccak256("second");
        vm.prank(registrar);
        settlement.beginSettlement(1, second, BUYER, keccak256("holder B"), 2100);

        assertTrue(unit.isFinalAsOf(1, RECORD_DATE));
        vm.expectRevert(AsOfTreasury.Contested.selector);
        vm.prank(SELLER);
        treasury.claimDistribution(1, RECORD_DATE);
    }

    function testClaimIsPaidOnceOnly() external {
        vm.prank(SELLER);
        treasury.claimDistribution(1, RECORD_DATE);
        vm.expectRevert(AsOfTreasury.Unavailable.selector);
        vm.prank(SELLER);
        treasury.claimDistribution(1, RECORD_DATE);
    }

    function testCurrentOwnerCannotClaimTheRegisterDate() external {
        vm.expectRevert(AsOfTreasury.WrongHolder.selector);
        vm.prank(BUYER);
        treasury.claimDistribution(1, RECORD_DATE);
    }

    function testReplayedAuthorizationIsRefused() external {
        AsOfTreasury.Authorization memory reused;
        vm.expectRevert(AsOfTreasury.AuthorizationAlreadyUsed.selector);
        treasury.declareDistribution(1, 1600, 100_000, reused);
    }

    function testRecordDateInTheFutureIsRefused() external {
        AsOfTreasury.Authorization memory auth;
        vm.expectRevert(AsOfTreasury.InvalidInstant.selector);
        treasury.declareDistribution(1, uint64(block.timestamp) + 1, 100_000, auth);
    }

    function testZeroAmountIsRefused() external {
        AsOfTreasury.Authorization memory auth;
        vm.expectRevert(AsOfTreasury.InvalidAmount.selector);
        treasury.declareDistribution(1, 1600, 0, auth);
    }

    function sign(bytes32 binding) private pure returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", binding));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(REGISTRAR_KEY, digest);
        return abi.encodePacked(r, s, v);
    }
}
