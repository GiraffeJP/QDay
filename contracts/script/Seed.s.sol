// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {FundUnit} from "../src/FundUnit.sol";
import {FundSettlement} from "../src/FundSettlement.sol";

contract Seed is Script {
    function run() external {
        FundUnit unit = FundUnit(vm.envAddress("FUND_UNIT_ADDRESS"));
        FundSettlement settlement = FundSettlement(vm.envAddress("FUND_SETTLEMENT_ADDRESS"));
        require(settlement.projection() == address(unit), "Wrong settlement");
        uint256 managerKey = vm.envUint("GP_KEY");
        uint256 registrarKey = vm.envUint("REGISTRAR_KEY");
        address holder = vm.addr(vm.envUint("LP_A_KEY"));
        // The first entry's instant must lie in the past: the distribution record date and the callInstant
        // may not be later than block.timestamp, and they must be later than the first entry to fall inside the projection.
        uint64 effectiveAt = uint64(block.timestamp) - 10 minutes;

        for (uint256 tokenId = 1; tokenId <= 4; ++tokenId) {
            if (unit.entryCount(tokenId) != 0) continue;
            try unit.ownerOf(tokenId) returns (address existing) {
                require(existing == holder, "Unexpected token owner");
            } catch {
                vm.broadcast(managerKey);
                unit.mint(holder, tokenId);
            }
            bytes32 referenceId = keccak256(abi.encode(unit.registerId(), tokenId));
            bytes32 commitment = keccak256(abi.encode(referenceId, holder, effectiveAt));
            bytes32 binding = settlement.initializationBinding(tokenId, commitment, referenceId, holder, effectiveAt);
            bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", binding));
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(registrarKey, digest);
            vm.broadcast(registrarKey);
            settlement.initializeRegister(tokenId, commitment, referenceId, holder, effectiveAt, abi.encodePacked(r, s, v));
        }
    }
}
