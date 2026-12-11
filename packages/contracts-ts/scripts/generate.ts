// 生成物產生器：contracts/out（forge build 的 artifacts）→ src/abis/<Contract>.json + src/index.ts。
// TS 端唯一真相來源，不手抄 ABI。用法：pnpm --filter @fund/contracts-ts generate
//（根任務 build / build:contracts 內含）。
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const CONTRACTS_OUT = join(here, "..", "..", "..", "contracts", "out");
const CONTRACTS_SRC = join(here, "..", "..", "..", "contracts", "src");
const SRC_DIR = join(here, "..", "src");

const HEADER =
  "// 生成物 — 由 `pnpm --filter @fund/contracts-ts generate` 重產，不手改。\n";

/** 只取 contracts/src 底下原始檔的 artifact（排除 forge-std、script、test）。 */
async function listSrcFiles(rel = "", acc: Set<string> = new Set()): Promise<Set<string>> {
  const entries = await readdir(join(CONTRACTS_SRC, rel), { withFileTypes: true });
  for (const e of entries) {
    const child = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) await listSrcFiles(child, acc);
    else if (e.name.endsWith(".sol")) acc.add(child);
  }
  return acc;
}

async function main(): Promise<void> {
  await mkdir(join(SRC_DIR, "abis"), { recursive: true });

  if (!existsSync(CONTRACTS_OUT)) {
    await writeFile(join(SRC_DIR, "index.ts"), HEADER + "export const abis = {} as const;\n");
    console.warn("[contracts-ts] 找不到 contracts/out（forge 未安裝或尚未 build）；寫入空 index。");
    return;
  }

  const srcFiles = await listSrcFiles();
  const names: string[] = [];

  async function walk(rel = ""): Promise<void> {
    const dir = join(CONTRACTS_OUT, rel);
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        await walk(child);
      } else if (e.name.endsWith(".json") && srcFiles.has(rel)) {
        const artifact = JSON.parse(await readFile(join(dir, e.name), "utf8")) as { abi?: unknown };
        if (!artifact.abi) continue;
        const contract = e.name.replace(/\.json$/, "");
        await writeFile(
          join(SRC_DIR, "abis", `${contract}.json`),
          JSON.stringify(artifact.abi, null, 2) + "\n",
        );
        names.push(contract);
      }
    }
  }

  await walk();

  const imports = names.map((n) => `import ${n} from "./abis/${n}.json";\n`).join("");
  const map = `export const abis = {\n${names.map((n) => `  ${n},`).join("\n")}\n} as const;\n`;
  await writeFile(join(SRC_DIR, "index.ts"), HEADER + imports + "\n" + map);
  console.log(`[contracts-ts] 產出 ${names.length} 個 ABI：${names.join(", ") || "（無）"}`);
}

void main();
