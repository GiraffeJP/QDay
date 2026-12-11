// faucet 額度內的資金核對：印出各角色地址與餘額（tQDAY、tUSD8）。
// faucet 本身是 Discord 人工動作（每個帳號與每個地址各限領一次，1 tQDAY + 5 tUSD8）。
// 用法：pnpm gen:accounts → Discord 領取 → pnpm fund:wallets
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createPublicClient, defineChain, formatUnits, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, CHAIN_NAME, DEFAULT_RPC_URL, TUSD8_ADDRESS } from "@fund/shared";

const here = dirname(fileURLToPath(import.meta.url));
const ENV_PATH = join(here, "..", ".env");

const ROLES = ["GP", "REGISTRAR", "LP_A", "LP_B", "RELAYER"] as const;

const chain = defineChain({
  id: CHAIN_ID,
  name: CHAIN_NAME,
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [DEFAULT_RPC_URL] } },
});

const TUSD8_ABI = [
  {
    name: "balanceOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

async function main(): Promise<void> {
  let env: string;
  try {
    env = await readFile(ENV_PATH, "utf8");
  } catch {
    console.error(`找不到 ${ENV_PATH}；先跑 pnpm gen:accounts`);
    process.exit(1);
  }

  const keys = new Map<string, string>();
  for (const line of env.split("\n")) {
    const m = line.match(/^([A-Z_]+_KEY)=(0x[0-9a-fA-F]{64})$/);
    if (m) keys.set(m[1], m[2]);
  }
  if (keys.size === 0) {
    console.error(".env 裡沒有角色 key；先跑 pnpm gen:accounts");
    process.exit(1);
  }

  const client = createPublicClient({ chain, transport: http(DEFAULT_RPC_URL) });
  console.log(`RPC：${DEFAULT_RPC_URL}（${chain.name}）\n`);

  for (const role of ROLES) {
    const key = keys.get(`${role}_KEY`);
    if (!key) {
      console.log(`${role.padEnd(12)}（.env 缺 ${role}_KEY）`);
      continue;
    }
    const account = privateKeyToAccount(key as `0x${string}`);
    const [tqday, tusd8] = await Promise.all([
      client.getBalance({ address: account.address }),
      client.readContract({
        address: TUSD8_ADDRESS,
        abi: TUSD8_ABI,
        functionName: "balanceOf",
        args: [account.address],
      }),
    ]);
    console.log(
      `${role.padEnd(12)} ${account.address}  tQDAY ${formatUnits(tqday, 18).padStart(10)}  tUSD8 ${formatUnits(tusd8, 6)}`,
    );
  }
  console.log("\n額度提醒：faucet 每個帳號與每個地址各限領一次（1 tQDAY + 5 tUSD8）。");
}

void main();
