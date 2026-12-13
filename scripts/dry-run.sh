#!/usr/bin/env bash
# End-to-end check that spends no testnet funds: anvil (chain 44005) + mock tUSD8,
# running deploy → seed → demo in order, then restoring .env and deployments/44005/.
# Usage: pnpm dry-run (needs anvil, cast and jq)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PORT="${DRYRUN_PORT:-8546}"
RPC="http://127.0.0.1:$PORT"
# anvil's first default account; valid only on the local chain.
ANVIL_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80

for tool in anvil cast jq; do
  command -v "$tool" >/dev/null || { echo "[dry-run] needs $tool (Foundry + jq)"; exit 1; }
done

BACKUP_ENV="$(mktemp)"
BACKUP_EVIDENCE="$(mktemp -d)"
cp .env "$BACKUP_ENV"
cp -R deployments/44005/. "$BACKUP_EVIDENCE/"

ANVIL_PID=""
cleanup() {
  if [ -n "$ANVIL_PID" ]; then kill "$ANVIL_PID" 2>/dev/null || true; fi
  cp "$BACKUP_ENV" .env
  cp -R "$BACKUP_EVIDENCE/." deployments/44005/
  rm -rf "$BACKUP_EVIDENCE" "$BACKUP_ENV"
}
trap cleanup EXIT

forge build --root contracts >/dev/null
anvil --chain-id 44005 --port "$PORT" --silent &
ANVIL_PID=$!
sleep 2

for role in GP REGISTRAR LP_A LP_B RELAYER; do
  key="$(grep -E "^${role}_KEY=0x" .env | cut -d= -f2)"
  if [ -z "$key" ]; then echo "[dry-run] .env is missing ${role}_KEY; run pnpm gen:accounts first"; exit 1; fi
  cast send --rpc-url "$RPC" --private-key "$ANVIL_KEY" \
    "$(cast wallet address --private-key "$key")" --value 1ether >/dev/null
done

bytecode="$(jq -r .bytecode.object contracts/out/MockTUSD8.sol/MockTUSD8.json)"
mock="$(cast send --rpc-url "$RPC" --private-key "$ANVIL_KEY" --create "$bytecode" --json | jq -r .contractAddress)"

gp="$(cast wallet address --private-key "$(grep '^GP_KEY=' .env | cut -d= -f2)")"
lp_a="$(cast wallet address --private-key "$(grep '^LP_A_KEY=' .env | cut -d= -f2)")"
for holder in "$gp" "$lp_a"; do
  cast send --rpc-url "$RPC" --private-key "$ANVIL_KEY" "$mock" "mint(address,uint256)" "$holder" 5000000 >/dev/null
done

sed -e "s|^RPC_URL=.*|RPC_URL=$RPC|" -e "s|^TUSD8_ADDRESS=.*|TUSD8_ADDRESS=$mock|" .env > "$BACKUP_ENV.tmp"
mv "$BACKUP_ENV.tmp" .env

echo "[dry-run] anvil chain 44005, mock tUSD8 $mock"
pnpm run deploy
pnpm seed
pnpm demo

cp deployments/44005/tx-hashes.md /tmp/qday-dry-run-tx-hashes.md
echo "[dry-run] done. Copy of the evidence file: /tmp/qday-dry-run-tx-hashes.md (the files in the repository were restored)"
