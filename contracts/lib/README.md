# lib

Vendored dependencies, committed as plain files so a plain `git clone` builds without `--recurse-submodules`.

- `forge-std`: v1.17.0 (MIT). To upgrade, delete the directory, run `forge install foundry-rs/forge-std`, then remove its `.git` directory and the root `.gitmodules`.
- `erc8415-kit`: ERC8415-Kit at a pinned commit (ERC-8415 is still a draft, so the Kit is pinned rather than tracked). The deployed contracts import `IRegisterProjection` (selector 0x6309e170), `IProjectionSettlement` (selector 0xf4a7d71b), `ProjectionSettlement` and `AttestationProofVerifier` from here. `src/interfaces/` holds the earlier drafts of the two interfaces; the selectors must stay unchanged.
