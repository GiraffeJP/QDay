// Generates keys for the roles into .env (private keys are never committed; .env is git-ignored).
// Idempotent: roles that already have a key keep it; only gaps are filled. Usage: pnpm gen:accounts
// Then claim tQDAY and tUSD8 from the faucet (once per account and per address:
// 1 tQDAY + 5 tUSD8).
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
      console.log(`.env did not exist; created it from .env.example.`);
    } catch {
      // Guard against a concurrent writer; read again
    }
  }
  const lines = (await readFile(ENV_PATH, "utf8")).split("\n");

  for (const role of ROLES) {
    const prefix = `${role}_KEY=`;
    const idx = lines.findIndex((l) => l.startsWith(prefix));
    const existing = idx >= 0 ? lines[idx].slice(prefix.length).trim() : "";
    if (existing) {
      console.log(`${role.padEnd(12)} key present, kept`);
      continue;
    }
    const key = generatePrivateKey();
    const account = privateKeyToAccount(key);
    if (idx >= 0) lines[idx] = prefix + key;
    else lines.push(prefix + key);
    console.log(`${role.padEnd(12)} ${account.address}`);
  }

  await writeFile(ENV_PATH, lines.join("\n"));
  console.log(`\nWrote ${ENV_PATH} (not committed). Next: fund the addresses, then run pnpm fund:wallets to check.`);
}

void main();
