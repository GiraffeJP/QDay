// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

/// Scaffold: hook for invariant tests.
/// Coverage list (doc/overview.md, Data model):
///   - entries are append-only
///   - effectiveAt is strictly increasing
///   - finality rule: isFinalAsOf(tokenId, t) == true iff
///     firstEntry.effectiveAt <= t < latestEntry.effectiveAt
///   - an open gap never turns a final instant provisional
///
/// Next: setUp wires FundUnit / FundSettlement handlers with targetContract,
/// and the cases become invariant_* functions (a plain test stands in so there is no target-less fuzzing).
contract FundUnitInvariantTest is Test {
    function test_scaffold_placeholder() public pure {
        assertTrue(true, "scaffold placeholder");
    }
}
