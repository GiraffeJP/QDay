// 產生六個角色的 key 寫入 .env（私鑘永不入庫，.env 已被 gitignore）。
// 冪等：已有 key 的角色保留不動，只填空缺。用法：pnpm gen:accounts
// 之後到 Discord faucet 領 tQDAY 與 tUSD8（每個帳號與每個地址各限領一次：
// 1 tQDAY + 5 tUSD8）。
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const here = dirname(fileURLToPath(import.meta.url));
const ENV_PATH = join(here, "..", ".env");
const ENV_EXAMPLE = join(here, "..", ".env.example");

const ROLES = ["GP", "REGISTRAR", "LP_A", "LP_B", "RELAYER"] as const;

async function main(): Promise<void> {
  if (!existsSync(ENV_PATH)) {
    try {
      await writeFile(ENV_PATH, await readFile(ENV_EXAMPLE, "utf8"), { flag: "wx" });
      console.log(`.env 不存在，已由 .env.example 建立。`);
    } catch {
      // 併發保護；重試讀取
    }
  }
  const lines = (await readFile(ENV_PATH, "utf8")).split("\n");

  for (const role of ROLES) {
    const prefix = `${role}_KEY=`;
    const idx = lines.findIndex((l) => l.startsWith(prefix));
    const existing = idx >= 0 ? lines[idx].slice(prefix.length).trim() : "";
    if (existing) {
      console.log(`${role.padEnd(12)} 已有 key，保留`);
      continue;
    }
    const key = generatePrivateKey();
    const account = privateKeyToAccount(key);
    if (idx >= 0) lines[idx] = prefix + key;
    else lines.push(prefix + key);
    console.log(`${role.padEnd(12)} ${account.address}`);
  }

  await writeFile(ENV_PATH, lines.join("\n"));
  console.log(`\n已寫入 ${ENV_PATH}（不入庫）。下一步：Discord faucet 領取後跑 pnpm fund:wallets 核對。`);
}

void main();
