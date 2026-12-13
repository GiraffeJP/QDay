// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {FundSettlement} from "../../src/FundSettlement.sol";
import {FundUnit} from "../../src/FundUnit.sol";
import {RegistrarAttestation} from "../../src/RegistrarAttestation.sol";
import {IProjectionSettlement} from "../../lib/erc8415-kit/IProjectionSettlement.sol";
import {ProjectionSettlement} from "../../lib/erc8415-kit/ProjectionSettlement.sol";

contract FundSettlementTest is Test {
    uint256 private constant REGISTRAR_KEY = 0x8415;
    address private constant SELLER = address(0xA);
    address private constant BUYER = address(0xB);
    bytes32 private constant GAP = keccak256("sale");
    bytes32 private constant OPENING_RECORD = keccak256("registered seller");
    address private registrar;
    FundUnit private unit;
    FundSettlement private engine;

    function setUp() public {
        vm.warp(2000);
        registrar = vm.addr(REGISTRAR_KEY);
        RegistrarAttestation verifier = new RegistrarAttestation(keccak256("profile"), registrar);
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 1);
        unit = new FundUnit(keccak256("register"), predicted, address(this), 300);
        engine = new FundSettlement(address(unit), address(verifier), 300, registrar);
        unit.mint(SELLER, 1);
        bytes32 binding = engine.initializationBinding(1, OPENING_RECORD, bytes32(0), SELLER, 1500);
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", binding));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(REGISTRAR_KEY, digest);
        vm.prank(registrar);
        engine.initializeRegister(1, OPENING_RECORD, bytes32(0), SELLER, 1500, abi.encodePacked(r, s, v));
        vm.prank(SELLER);
        unit.transferFrom(SELLER, BUYER, 1);
    }

    function testOnlyRegistrarCanOpenAndOnlyOneGapCanBeOpen() external {
        address[3] memory outsiders = [address(this), SELLER, BUYER];
        for (uint256 i; i < outsiders.length; ++i) {
            vm.expectRevert(ProjectionSettlement.NotSettlementAuthority.selector);
            vm.prank(outsiders[i]);
            engine.beginSettlement(1, GAP, BUYER, OPENING_RECORD, 2100);
        }
        openGap();
        assertEq(engine.openGapOf(1), GAP);
        vm.expectRevert(ProjectionSettlement.GapAlreadyOpen.selector);
        vm.prank(registrar);
        engine.beginSettlement(1, keccak256("duplicate"), BUYER, OPENING_RECORD, 2100);
    }

    function testOnlyInitiatorCanCancelAfterDeadlineAndCancellationDoesNotChangeOwnership() external {
        openGap();
        vm.warp(2100);
        vm.expectRevert(ProjectionSettlement.DeadlineOutOfRange.selector);
        vm.prank(registrar);
        engine.cancelSettlement(GAP, keccak256("veto"));

        vm.warp(2101);
        vm.expectRevert(ProjectionSettlement.NotSettlementAuthority.selector);
        vm.prank(BUYER);
        engine.cancelSettlement(GAP, keccak256("veto"));

        vm.prank(registrar);
        engine.cancelSettlement(GAP, keccak256("veto"));
        assertEq(engine.openGapOf(1), bytes32(0));
        assertEq(uint256(engine.settlement(GAP).status), uint256(IProjectionSettlement.GapStatus.CANCELLED));
        assertEq(unit.ownerOf(1), BUYER);
        assertEq(unit.holderAsOf(1, 1700), SELLER);
        assertFalse(unit.isFinalAsOf(1, 1700));
    }

    function openGap() private {
        vm.prank(registrar);
        engine.beginSettlement(1, GAP, BUYER, OPENING_RECORD, 2100);
    }
}
