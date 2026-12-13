// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {FundUnit} from "../../src/FundUnit.sol";
import {FundSettlement} from "../../src/FundSettlement.sol";
import {RegistrarAttestation} from "../../src/RegistrarAttestation.sol";

/// @notice A handler that writes the projection only through `FundSettlement`: every admission takes the full path of opening a gap,
/// signing the binding and finalizing, so the invariants face real writes rather than direct storage changes.
contract ProjectionHandler is Test {
    uint256 public constant TOKEN_ID = 1;
    uint256 private constant REGISTRAR_KEY = 0x8415;

    FundUnit public immutable unit;
    FundSettlement public immutable settlement;
    address public immutable registrar;

    bool public initialized;
    uint64 public lastEffectiveAt;
    bytes32[] public admitted;

    constructor(FundUnit unit_, FundSettlement settlement_, address registrar_) {
        unit = unit_;
        settlement = settlement_;
        registrar = registrar_;
    }

    function initialize(uint64 effectiveAt) external {
        if (initialized) return;
        effectiveAt = uint64(bound(effectiveAt, 1, block.timestamp));
        bytes32 commitment = keccak256(abi.encode("E1", effectiveAt));
        bytes32 locator = keccak256(abi.encode("locator-1", effectiveAt));
        bytes memory proof = sign(settlement.initializationBinding(TOKEN_ID, commitment, locator, registrar, effectiveAt));
        vm.prank(registrar);
        settlement.initializeRegister(TOKEN_ID, commitment, locator, registrar, effectiveAt, proof);
        initialized = true;
        lastEffectiveAt = effectiveAt;
        admitted.push(commitment);
    }

    function admit(uint64 effectiveAt, bytes32 salt) external {
        if (!initialized) return;
        // Effective instants must strictly increase and may not exceed the profile's future-offset ceiling.
        uint64 ceiling = uint64(block.timestamp) + unit.maxFutureOffset();
        if (lastEffectiveAt >= ceiling) return;
        effectiveAt = uint64(bound(effectiveAt, uint256(lastEffectiveAt) + 1, ceiling));

        bytes32 commitment = keccak256(abi.encode("E", effectiveAt, salt));
        bytes32 locator = keccak256(abi.encode("locator", effectiveAt, salt));
        bytes32 settlementId = keccak256(abi.encode("gap", effectiveAt, salt));
        bytes32 snapshot = unit.currentEntry(TOKEN_ID).recordCommitment;
        uint64 deadline = uint64(block.timestamp) + 1 hours;

        vm.prank(registrar);
        settlement.beginSettlement(TOKEN_ID, settlementId, registrar, snapshot, deadline);
        bytes memory proof = sign(settlement.admissionBinding(settlementId, commitment, locator, effectiveAt));
        vm.prank(registrar);
        settlement.finalizeSettlement(settlementId, commitment, locator, effectiveAt, proof);

        lastEffectiveAt = effectiveAt;
        admitted.push(commitment);
    }

    function admittedCount() external view returns (uint256) {
        return admitted.length;
    }

    function sign(bytes32 binding) private pure returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", binding));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(REGISTRAR_KEY, digest);
        return abi.encodePacked(r, s, v);
    }
}

/// @notice The four documented projection invariants: append-only, strictly increasing effective instants, the finality comparison,
/// and at most one open gap per token. They are written as invariants and fuzzed against the handler.
contract FundUnitInvariantTest is Test {
    uint256 private constant REGISTRAR_KEY = 0x8415;

    FundUnit private unit;
    FundSettlement private settlement;
    ProjectionHandler private handler;

    function setUp() public {
        vm.warp(1_800_000_000);
        address registrar = vm.addr(REGISTRAR_KEY);
        RegistrarAttestation verifier = new RegistrarAttestation(keccak256("invariant profile"), registrar);
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 1);
        unit = new FundUnit(keccak256("invariant register"), predicted, address(this), 300);
        settlement = new FundSettlement(address(unit), address(verifier), 2 days, registrar);
        unit.mint(registrar, 1);
        handler = new ProjectionHandler(unit, settlement, registrar);
        targetContract(address(handler));
    }

    function testHandlerInitializesTheRegister() external {
        handler.initialize(12_345);
        assertEq(unit.entryCount(handler.TOKEN_ID()), 1, "handler initialized the register");
    }

    /// Invariant 3: effective instants strictly increase, so every instant has exactly one answer.
    function invariant_effectiveTimesStrictlyIncrease() external view {
        uint64 count = unit.entryCount(handler.TOKEN_ID());
        for (uint64 version = 2; version <= count; ++version) {
            assertGt(
                unit.entryAt(handler.TOKEN_ID(), version).effectiveAt,
                unit.entryAt(handler.TOKEN_ID(), version - 1).effectiveAt
            );
        }
    }

    /// Invariants 1 and 2: written entries are never rewritten, and versions are consecutive.
    function invariant_entriesAreAppendOnly() external view {
        uint64 count = unit.entryCount(handler.TOKEN_ID());
        assertEq(uint256(count), handler.admittedCount(), "entry count follows admissions");
        for (uint64 version = 1; version <= count; ++version) {
            assertEq(
                unit.entryAt(handler.TOKEN_ID(), version).recordCommitment,
                handler.admitted(version - 1),
                "admitted commitment is immutable"
            );
            assertEq(unit.entryAt(handler.TOKEN_ID(), version).version, version, "versions are consecutive");
        }
    }

    /// Finality rule: first <= t < last, unchanged by any external call.
    function invariant_finalityIsTheComparison() external view {
        uint64 count = unit.entryCount(handler.TOKEN_ID());
        if (count == 0) return;
        uint64 first = unit.entryAt(handler.TOKEN_ID(), 1).effectiveAt;
        uint64 latest = unit.entryAt(handler.TOKEN_ID(), count).effectiveAt;
        assertFalse(unit.isFinalAsOf(handler.TOKEN_ID(), latest), "latest instant is provisional");
        if (count == 1) {
            // A single entry opens only one interval, so all of it is still provisional.
            assertFalse(unit.isFinalAsOf(handler.TOKEN_ID(), first), "single entry leaves everything provisional");
            return;
        }
        assertTrue(unit.isFinalAsOf(handler.TOKEN_ID(), first), "first instant is final");
        assertTrue(unit.isFinalAsOf(handler.TOKEN_ID(), latest - 1), "instant before latest is final");
    }

    /// At most one open gap per token: after finalize it is always back to zero.
    function invariant_openGapIsSingle() external view {
        bytes32 gap = settlement.openGapOf(handler.TOKEN_ID());
        if (gap == bytes32(0)) return;
        assertEq(uint256(settlement.settlement(gap).status), uint256(1), "open gap is OPEN");
    }
}
