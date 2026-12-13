// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IRegisterProjection} from "../../lib/erc8415-kit/IRegisterProjection.sol";
import {IProjectionSettlement} from "../../lib/erc8415-kit/IProjectionSettlement.sol";
import {FundUnit} from "../../src/FundUnit.sol";
import {FundSettlement} from "../../src/FundSettlement.sol";
import {RegistrarAttestation} from "../../src/RegistrarAttestation.sol";
import {AsOfTreasury, ISettlementToken} from "../../src/AsOfTreasury.sol";

contract TestCurrency is ISettlementToken {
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

contract FundCashflowTest is Test {
    uint256 private constant REGISTRAR_KEY = 0x8415;
    address private constant SELLER = address(0xA);
    address private constant BUYER = address(0xB);
    address private constant RELAYER = address(0xC);

    function testCashflowsFollowTheFinalRegisterInsteadOfTokenOwnership() external {
        vm.warp(2000);
        address registrar = vm.addr(REGISTRAR_KEY);
        RegistrarAttestation verifier = new RegistrarAttestation(keccak256("test profile"), registrar);
        address expectedSettlement = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 1);
        FundUnit unit = new FundUnit(keccak256("test register"), expectedSettlement, address(this), 300);
        FundSettlement settlement = new FundSettlement(address(unit), address(verifier), 3 days, registrar);
        TestCurrency currency = new TestCurrency();
        AsOfTreasury treasury = new AsOfTreasury(
            address(this), currency, IRegisterProjection(address(unit)), IProjectionSettlement(address(settlement))
        );
        unit.mint(SELLER, 1);
        bytes32 original = keccak256("original");
        bytes memory proof = sign(settlement.initializationBinding(1, original, bytes32(0), SELLER, 1000));
        vm.prank(registrar);
        settlement.initializeRegister(1, original, bytes32(0), SELLER, 1000, proof);
        vm.prank(SELLER);
        unit.transferFrom(SELLER, BUYER, 1);
        assertEq(unit.ownerOf(1), BUYER);
        assertEq(unit.holderAsOf(1, 1500), SELLER);

        bytes32 gap = keccak256("transfer");
        vm.prank(registrar);
        settlement.beginSettlement(1, gap, BUYER, original, 2100);
        currency.mint(address(this), 100_000);
        currency.mint(SELLER, 250_000);
        AsOfTreasury.Authorization memory auth;
        treasury.declareDistribution(1, 1500, 100_000, auth);
        treasury.declareCapitalCall(1700, 250_000);

        vm.expectRevert(AsOfTreasury.NotFinal.selector);
        vm.prank(BUYER);
        treasury.claimDistribution(1, 1500);

        bytes32 accepted = keccak256("accepted");
        proof = sign(settlement.admissionBinding(gap, accepted, bytes32(0), 1800));
        vm.prank(RELAYER);
        settlement.finalizeSettlement(gap, accepted, bytes32(0), 1800, proof);
        assertTrue(unit.isFinalAsOf(1, 1500));
        assertTrue(unit.isFinalAsOf(1, 1700));
        assertFalse(unit.isFinalAsOf(1, 1800));

        vm.prank(SELLER);
        treasury.claimDistribution(1, 1500);
        bytes32 salt = keccak256("payment salt");
        vm.expectRevert(AsOfTreasury.AuthorizationScopeMismatch.selector);
        treasury.payCapitalCall(1, 1700, SELLER, salt, auth);
        auth.nonce = treasury.capitalCallNonce(1, 1700, SELLER, salt);
        vm.prank(RELAYER);
        treasury.payCapitalCall(1, 1700, SELLER, salt, auth);
        assertEq(currency.balanceOf(SELLER), 100_000);
        assertEq(currency.balanceOf(BUYER), 0);
        assertEq(currency.balanceOf(address(this)), 250_000);
    }

    function sign(bytes32 binding) private pure returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", binding));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(REGISTRAR_KEY, digest);
        return abi.encodePacked(r, s, v);
    }
}
