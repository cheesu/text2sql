import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

interface DomainDictionary {
  valueMapping: Record<string, Record<string, string>>;
  columnAlias: Record<string, string>;
  tableAlias: Record<string, string>;
}

let cached: DomainDictionary | null = null;

export function loadDictionary(): DomainDictionary {
  if (cached) return cached;
  const filePath = resolve(__dirname, "../data/domain-dictionary.json");
  cached = JSON.parse(readFileSync(filePath, "utf-8")) as DomainDictionary;
  return cached;
}

/**
 * 질문에서 한글 테이블 별칭을 감지하여 실제 테이블명 목록을 반환한다.
 */
export function resolveTableAliases(question: string): string[] {
  const dict = loadDictionary();
  const q = question.toLowerCase();
  const resolved = new Set<string>();

  for (const [alias, tableName] of Object.entries(dict.tableAlias)) {
    if (q.includes(alias.toLowerCase())) {
      resolved.add(tableName);
    }
  }

  // columnAlias에서 테이블명도 추출
  for (const [alias, ref] of Object.entries(dict.columnAlias)) {
    if (q.includes(alias.toLowerCase())) {
      const table = ref.split(".")[0];
      if (table) resolved.add(table);
    }
  }

  return [...resolved];
}

/**
 * 선택된 테이블에 해당하는 value mapping을 LLM 프롬프트 텍스트로 빌드한다.
 */
export function buildDictionaryPromptSection(relevantTables: string[]): string {
  const dict = loadDictionary();
  const tableSet = new Set(relevantTables);
  const lines: string[] = [];

  lines.push("## 한글-DB 값 매핑 (Korean Value Mapping)");
  lines.push("아래 매핑을 참고하여 한글 표현을 정확한 DB 값으로 변환하세요.\n");

  // value mapping
  let hasMapping = false;
  for (const [tableCol, mapping] of Object.entries(dict.valueMapping)) {
    const table = tableCol.split(".")[0];
    if (!tableSet.has(table)) continue;
    hasMapping = true;
    lines.push(`### ${tableCol}`);
    for (const [korean, dbValue] of Object.entries(mapping)) {
      lines.push(`  - "${korean}" → '${dbValue}'`);
    }
    lines.push("");
  }

  if (!hasMapping) {
    lines.push("(선택된 테이블에 해당하는 값 매핑 없음)\n");
  }

  // column alias
  const relevantAliases: string[] = [];
  for (const [alias, ref] of Object.entries(dict.columnAlias)) {
    const table = ref.split(".")[0];
    if (tableSet.has(table)) {
      relevantAliases.push(`  - "${alias}" → ${ref}`);
    }
  }
  if (relevantAliases.length > 0) {
    lines.push("### 한글 컬럼 별칭 (Column Alias)");
    lines.push(...relevantAliases);
    lines.push("");
  }

  return lines.join("\n");
}
