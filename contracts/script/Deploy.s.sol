// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {IRegisterProjection} from "../lib/erc8415-kit/IRegisterProjection.sol";
import {IProjectionSettlement} from "../lib/erc8415-kit/IProjectionSettlement.sol";
import {FundUnit} from "../src/FundUnit.sol";
import {FundSettlement} from "../src/FundSettlement.sol";
import {RegistrarAttestation} from "../src/RegistrarAttestation.sol";
import {AsOfTreasury, ISettlementToken} from "../src/AsOfTreasury.sol";

contract Deploy is Script {
    function run() external returns (FundUnit unit, FundSettlement settlement, AsOfTreasury treasury) {
        uint256 key = vm.envUint("GP_KEY");
        address manager = vm.addr(key);
        address registrar = vm.addr(vm.envUint("REGISTRAR_KEY"));
        address currency = vm.envAddress("TUSD8_ADDRESS");
        bytes32 registerId = keccak256(abi.encode(block.chainid, manager, registrar, vm.getNonce(manager)));
        address predictedSettlement = vm.computeCreateAddress(manager, vm.getNonce(manager) + 2);

        vm.startBroadcast(key);
        RegistrarAttestation verifier = new RegistrarAttestation(keccak256("QDay fund attestation v1"), registrar);
        unit = new FundUnit(registerId, predictedSettlement, manager, 5 minutes);
        settlement = new FundSettlement(address(unit), address(verifier), 2 days, registrar);
        require(address(settlement) == predictedSettlement, "Settlement address mismatch");
        treasury = new AsOfTreasury(
            manager, ISettlementToken(currency), IRegisterProjection(address(unit)), IProjectionSettlement(address(settlement))
        );
        vm.stopBroadcast();
    }
}
