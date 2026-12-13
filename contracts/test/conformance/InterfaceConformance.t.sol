// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC165} from "forge-std/interfaces/IERC165.sol";
import {IERC721} from "forge-std/interfaces/IERC721.sol";
import {IRegisterProjection} from "../../lib/erc8415-kit/IRegisterProjection.sol";
import {IProjectionSettlement} from "../../lib/erc8415-kit/IProjectionSettlement.sol";
import {FundUnit} from "../../src/FundUnit.sol";
import {FundSettlement} from "../../src/FundSettlement.sol";
import {RegistrarAttestation} from "../../src/RegistrarAttestation.sol";

/// @notice Interface conformance: which contract implements each standard interface, and whether the selectors match the documents.
/// The documents (README, doc/overview.md, doc/architecture.md) state 0x6309e170 and 0xf4a7d71b;
/// they are constants here, so the test fails as soon as either the documents or the code drift.
contract InterfaceConformanceTest is Test {
    uint256 private constant REGISTRAR_KEY = 0x8415;
    bytes4 private constant REGISTER_PROJECTION_ID = 0x6309e170;
    bytes4 private constant PROJECTION_SETTLEMENT_ID = 0xf4a7d71b;
    bytes4 private constant ERC165_ID = 0x01ffc9a7;
    bytes4 private constant ERC721_ID = 0x80ac58cd;

    FundUnit private unit;
    FundSettlement private settlement;

    function setUp() public {
        RegistrarAttestation verifier = new RegistrarAttestation(keccak256("profile"), vm.addr(REGISTRAR_KEY));
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 1);
        unit = new FundUnit(keccak256("register"), predicted, address(this), 300);
        settlement = new FundSettlement(address(unit), address(verifier), 2 days, vm.addr(REGISTRAR_KEY));
    }

    function testRegisterProjectionIsImplementedByTheTokenItself() external view {
        assertTrue(unit.supportsInterface(REGISTER_PROJECTION_ID), "documented register projection id");
        assertTrue(unit.supportsInterface(type(IRegisterProjection).interfaceId), "compiled interface id");
        assertEq(REGISTER_PROJECTION_ID, type(IRegisterProjection).interfaceId, "documented id matches the interface");
    }

    function testFundUnitAdvertisesErc721AndErc165() external view {
        assertTrue(unit.supportsInterface(ERC721_ID), "erc721");
        assertTrue(unit.supportsInterface(ERC165_ID), "erc165");
    }

    function testSettlementAdvertisesItsStandardInterface() external view {
        assertTrue(settlement.supportsInterface(PROJECTION_SETTLEMENT_ID), "documented settlement id");
        assertTrue(
            settlement.supportsInterface(type(IProjectionSettlement).interfaceId), "compiled interface id"
        );
        assertEq(
            PROJECTION_SETTLEMENT_ID, type(IProjectionSettlement).interfaceId, "documented id matches the interface"
        );
    }

    function testUnknownInterfacesAreRefused() external view {
        assertFalse(unit.supportsInterface(0xffffffff), "unit refuses unknown id");
        assertFalse(settlement.supportsInterface(0xffffffff), "settlement refuses unknown id");
    }

    function testProjectionWiringIsReadable() external view {
        assertEq(settlement.projection(), address(unit));
        assertEq(unit.registerId(), keccak256("register"));
        assertEq(settlement.settlementPeriod(), 2 days);
        assertTrue(unit.supportsInterface(type(IERC165).interfaceId));
        assertTrue(IERC721(address(unit)).balanceOf(address(this)) == 0);
    }
}
