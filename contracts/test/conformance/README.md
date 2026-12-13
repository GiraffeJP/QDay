# Conformance

The ERC8415-Kit conformance suite is meant to run against this project's contracts:

- `FundUnit` implements `IRegisterProjection` (selector 0x6309e170)
- `FundSettlement` implements `IProjectionSettlement` (selector 0xf4a7d71b)

The Kit is vendored in `contracts/lib/erc8415-kit` (see `contracts/lib/README.md`). Wiring the suite's declarations and cases into this folder makes `pnpm test` pick them up.

Status: `InterfaceConformance.t.sol` implements the interface-level checks: the documented selectors
`0x6309e170` / `0xf4a7d71b`, ERC-721 / ERC-165, and the FundUnit ↔ FundSettlement
binding and parameters. The Kit's full conformance suite is not vendored into this repository; it goes here once wired in.
