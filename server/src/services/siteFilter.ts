import type { ColumnInfo } from "../db/schema.js";

/**
 * site_id를 가진 테이블 목록을 반환한다.
 */
export function findTablesWithSiteId(columns: Record<string, ColumnInfo[]>): string[] {
  const tables: string[] = [];
  for (const [table, cols] of Object.entries(columns)) {
    if (cols.some((c) => c.column_name === "site_id")) {
      tables.push(table);
    }
  }
  return tables;
}

/**
 * LLM 프롬프트에 site_id 필터 규칙을 추가한다.
 */
export function buildSiteIdPromptSection(columns: Record<string, ColumnInfo[]>): string {
  const siteId = process.env.DEFAULT_SITE_ID;
  if (!siteId) return "";

  const tablesWithSiteId = findTablesWithSiteId(columns);
  if (tablesWithSiteId.length === 0) return "";

  const lines: string[] = [];
  lines.push("## site_id 필터 (Multi-tenant Isolation) - CRITICAL");
  lines.push(`- 아래 테이블을 쿼리할 때 반드시 \`site_id = ${siteId}\` 조건을 포함하세요.`);
  lines.push(`- 해당 테이블: ${tablesWithSiteId.join(", ")}`);
  lines.push("");

  return lines.join("\n");
}
