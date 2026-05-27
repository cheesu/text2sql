import type { SchemaContext } from "./queryGenerator.js";

export interface ErrorAnalysis {
  category: "unknown_column" | "unknown_table" | "syntax" | "other";
  suggestions: string[];
}

/**
 * DB 에러 메시지를 분석하여 카테고리와 제안을 반환한다.
 */
export function analyzeDbError(error: string, schemaCtx: SchemaContext): ErrorAnalysis {
  // Unknown column 'xxx' in 'field list'
  const colMatch = error.match(/Unknown column '([^']+)'/i);
  if (colMatch) {
    const badCol = colMatch[1].split(".").pop() ?? colMatch[1];
    const suggestions = findSimilarColumns(badCol, schemaCtx);
    return { category: "unknown_column", suggestions };
  }

  // Table 'xxx' doesn't exist
  const tableMatch = error.match(/Table '(?:[^.]+\.)?([^']+)' doesn't exist/i);
  if (tableMatch) {
    const badTable = tableMatch[1];
    const suggestions = findSimilarTables(badTable, schemaCtx);
    return { category: "unknown_table", suggestions };
  }

  // Syntax error
  if (/syntax/i.test(error)) {
    return { category: "syntax", suggestions: ["SQL 구문 오류입니다. 쿼리를 확인해주세요."] };
  }

  return { category: "other", suggestions: [] };
}

function findSimilarColumns(target: string, schemaCtx: SchemaContext): string[] {
  const lower = target.toLowerCase();
  const matches: string[] = [];

  for (const [table, cols] of Object.entries(schemaCtx.columns)) {
    for (const col of cols) {
      const colName = col.column_name.toLowerCase();
      if (colName.includes(lower) || lower.includes(colName) || levenshtein(colName, lower) <= 3) {
        matches.push(`${table}.${col.column_name}`);
      }
    }
  }

  return matches.slice(0, 5);
}

function findSimilarTables(target: string, schemaCtx: SchemaContext): string[] {
  const lower = target.toLowerCase();
  return schemaCtx.tables
    .map((t) => t.table_name)
    .filter((name) => {
      const n = name.toLowerCase();
      return n.includes(lower) || lower.includes(n) || levenshtein(n, lower) <= 4;
    })
    .slice(0, 5);
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0) as number[]);

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }

  return dp[m][n];
}

/**
 * LLM에 보낼 재시도 프롬프트를 빌드한다.
 */
export function buildRetryPrompt(
  question: string,
  originalSql: string,
  dbError: string,
  suggestions: string[],
  schemaText: string,
  domainText: string,
): string {
  const suggestionText = suggestions.length > 0
    ? `\n## 제안 (Suggestions)\n${suggestions.map((s) => `  - ${s}`).join("\n")}`
    : "";

  return `You generated SQL that failed when executed against the database. Fix the SQL based on the error message.

${domainText}

${schemaText}

## DB Error
${dbError}
${suggestionText}

## Original SQL (failed)
${originalSql}

## User Question
${question}

## Rules
- Fix the specific error mentioned above
- Use ONLY column names from the schema
- Generate a single SELECT statement
- Include LIMIT if needed (default 200)

## Response Format
Return ONLY a JSON object:
{"sql": "<fixed SQL>", "explanation": "<what was fixed>"}`;
}
