#!/usr/bin/env bash
# Publish verified sources for a deployment to Sourcify (no API key needed).
# Usage: CHAIN_ID=11155111 scripts/verify-sourcify.sh
# Reads deployments/<chainId>/addresses.json written by `pnpm run deploy`.
set -euo pipefail
CHAIN_ID="${CHAIN_ID:-11155111}"
FILE="deployments/${CHAIN_ID}/addresses.json"
[ -f "$FILE" ] || { echo "missing $FILE; run pnpm run deploy first" >&2; exit 1; }
for name in RegistrarAttestation FundUnit FundSettlement AsOfTreasury; do
  addr=$(node -e "console.log(require('./${FILE}').contracts['${name}'])")
  echo "== ${name} ${addr}"
  forge verify-contract --root contracts --chain "${CHAIN_ID}" --verifier sourcify \
    "${addr}" "src/${name}.sol:${name}" || echo "   (verification failed for ${name})"
done
echo "Browse: https://repo.sourcify.dev/${CHAIN_ID}/<address>"
