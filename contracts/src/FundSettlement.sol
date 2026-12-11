// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ProjectionSettlement} from "../lib/erc8415-kit/ProjectionSettlement.sol";

contract FundSettlement is ProjectionSettlement {
    constructor(address fundUnit, address verifier, uint64 period, address registrar)
        ProjectionSettlement(fundUnit, verifier, period, registrarOnly(registrar))
    {}

    function registrarOnly(address registrar) private pure returns (address[] memory accounts) {
        accounts = new address[](1);
        accounts[0] = registrar;
    }
}
