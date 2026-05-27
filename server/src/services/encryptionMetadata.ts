import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

interface EncryptedColumnDef {
  table: string;
  column: string;
}

let cached: EncryptedColumnDef[] | null = null;

function load(): EncryptedColumnDef[] {
  if (cached) return cached;
  const filePath = resolve(__dirname, "../data/encrypted-columns.json");
  cached = JSON.parse(readFileSync(filePath, "utf-8")) as EncryptedColumnDef[];
  return cached;
}

export function isEncryptedColumn(table: string, column: string): boolean {
  return load().some((e) => e.table === table && e.column === column);
}

export function getEncryptedColumnsForTable(table: string): string[] {
  return load()
    .filter((e) => e.table === table)
    .map((e) => e.column);
}

/**
 * 선택된 테이블 중 암호화 컬럼이 있는 것에 대해 LLM 프롬프트 텍스트를 빌드한다.
 */
export function buildEncryptionPromptSection(relevantTables: string[]): string {
  const tableSet = new Set(relevantTables);
  const entries = load().filter((e) => tableSet.has(e.table));

  if (entries.length === 0) return "";

  const lines: string[] = [];
  lines.push("## 암호화 컬럼 (Encrypted Columns) - CRITICAL");
  lines.push("아래 컬럼들은 AES 암호화되어 있습니다. 반드시 다음 규칙을 따르세요:\n");
  lines.push("- SELECT에서 읽을 때: `CAST(AES_DECRYPT(테이블.컬럼, @crypto_key) AS CHAR)` 사용");
  lines.push("- WHERE 조건에서 비교할 때: `CAST(AES_DECRYPT(테이블.컬럼, @crypto_key) AS CHAR) = '값'` 사용");
  lines.push("- 절대로 암호화 컬럼을 직접 SELECT하거나 비교하지 마세요 (바이너리 데이터가 반환됨)\n");

  const byTable = new Map<string, string[]>();
  for (const e of entries) {
    const cols = byTable.get(e.table) ?? [];
    cols.push(e.column);
    byTable.set(e.table, cols);
  }

  for (const [table, cols] of byTable) {
    lines.push(`- **${table}**: ${cols.join(", ")}`);
  }
  lines.push("");

  return lines.join("\n");
}
