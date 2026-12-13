// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {AttestationProofVerifier} from "../lib/erc8415-kit/AttestationProofVerifier.sol";

contract RegistrarAttestation is AttestationProofVerifier {
    constructor(bytes32 profileId, address registrar) AttestationProofVerifier(profileId, registrar) {}
}
