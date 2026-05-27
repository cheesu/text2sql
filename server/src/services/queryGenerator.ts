import { getTableList, getTableDetail, getRelations } from "../db/schema.js";
import type { TableInfo, ColumnInfo, RelationInfo } from "../db/schema.js";
import { chatCompletionWithMeta, type LlmUsageMeta } from "./llmClient.js";
import { extractDomainHints, buildDomainSemanticsText } from "./semanticLayer.js";
import { resolveTableAliases, buildDictionaryPromptSection } from "./domainDictionary.js";
import { isEncryptedColumn, buildEncryptionPromptSection } from "./encryptionMetadata.js";
import { matchJoinPatterns, getRequiredTables, buildJoinPromptSection } from "./joinPatterns.js";
import { loadTableDescriptions } from "./tableDescriptions.js";
import { buildSiteIdPromptSection } from "./siteFilter.js";
import {
  loadMetricCatalog,
  buildMetricCatalogPromptSection,
  buildMetricSpecPrompt,
  parseMetricSpec,
  inferMetricSpecHeuristically,
  compileMetricSpec,
} from "./querySpec.js";
import { validateSQL } from "../middleware/sqlSafety.js";
import { performance } from "node:perf_hooks";

interface SchemaContext {
  tables: TableInfo[];
  columns: Record<string, ColumnInfo[]>;
  relations: RelationInfo[];
}

interface GenerateResult {
  sql: string;
  explanation: string;
  meta?: {
    normalizedQuestion?: string;
    domainNotes?: string[];
    llmUsage?: LlmUsageMeta;
    timings?: {
      totalMs: number;
      llmMs: number;
      schemaMs: number;
      postProcessMs: number;
    };
  };
}

type Cached<T> = { at: number; value: T };
const SCHEMA_TTL_MS = 5 * 60 * 1000;
let cachedTableList: Cached<TableInfo[]> | null = null;
let cachedRelations: Cached<RelationInfo[]> | null = null;
const cachedColumnsByTable = new Map<string, Cached<ColumnInfo[]>>();

async function getCachedTableList(): Promise<TableInfo[]> {
  const now = Date.now();
  if (cachedTableList && now - cachedTableList.at < SCHEMA_TTL_MS) return cachedTableList.value;
  const tables = await getTableList();
  cachedTableList = { at: now, value: tables };
  return tables;
}

async function getCachedRelations(): Promise<RelationInfo[]> {
  const now = Date.now();
  if (cachedRelations && now - cachedRelations.at < SCHEMA_TTL_MS) return cachedRelations.value;
  const rels = await getRelations();
  cachedRelations = { at: now, value: rels };
  return rels;
}

async function getCachedColumns(tableName: string): Promise<ColumnInfo[]> {
  const now = Date.now();
  const cached = cachedColumnsByTable.get(tableName);
  if (cached && now - cached.at < SCHEMA_TTL_MS) return cached.value;
  const cols = await getTableDetail(tableName);
  cachedColumnsByTable.set(tableName, { at: now, value: cols });
  return cols;
}

function tokenize(text: string): string[] {
  return (text ?? "")
    .toLowerCase()
    .split(/[\s/.,;:()[\]{}"'`~!@#$%^&*+=|\\<>?-]+/g)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 80);
}

function pickRelevantTables(allTables: TableInfo[], question: string, maxTables = 12): string[] {
  const tokens = new Set(tokenize(question));
  const aliasedTables = new Set(resolveTableAliases(question));

  // JOIN 패턴에서 필수 테이블 추출
  const joinPatterns = matchJoinPatterns(question);
  const joinRequiredTables = new Set(getRequiredTables(joinPatterns));

  const score = (t: TableInfo): number => {
    const name = t.table_name.toLowerCase();
    const comment = (t.table_comment ?? "").toLowerCase();
    let s = 0;

    // JOIN 패턴 필수 테이블은 최고 점수
    if (joinRequiredTables.has(t.table_name)) s += 15;

    // 한글 별칭으로 매칭된 테이블은 높은 점수
    if (aliasedTables.has(t.table_name)) s += 10;

    for (const tok of tokens) {
      if (name.includes(tok)) s += 6;
      if (comment.includes(tok)) s += 2;
    }
    if (/(analysis|분석)/i.test(question) && (name.includes("analysis") || comment.includes("analysis"))) s += 3;
    if (/(user|member|환자|patient)/i.test(question) && (name.includes("user") || name.includes("member") || name.includes("patient"))) s += 2;
    return s;
  };

  return [...allTables]
    .map((t) => ({ name: t.table_name, s: score(t), rows: t.table_rows ?? 0 }))
    .sort((a, b) => (b.s - a.s) || (b.rows - a.rows) || a.name.localeCompare(b.name))
    .slice(0, maxTables)
    .map((x) => x.name);
}

async function buildSchemaContext(tableNames: string[]): Promise<SchemaContext> {
  const allTables = await getCachedTableList();
  const relations = await getCachedRelations();

  const tables = allTables.filter((t) => tableNames.includes(t.table_name));

  const columns: Record<string, ColumnInfo[]> = {};
  for (const table of tables) {
    columns[table.table_name] = await getCachedColumns(table.table_name);
  }

  const picked = new Set(tableNames);
  const filteredRelations = relations.filter(
    (r) => picked.has(r.table_name) && picked.has(r.referenced_table_name),
  );

  return { tables, columns, relations: filteredRelations };
}

function formatSchemaForPrompt(ctx: SchemaContext): string {
  const lines: string[] = ["## Database Schema\n"];
  const descriptions = loadTableDescriptions();

  for (const table of ctx.tables) {
    const desc = descriptions[table.table_name];
    const tableComment = desc?.description ?? table.table_comment ?? "";
    lines.push(`### ${table.table_name}${tableComment ? ` -- ${tableComment}` : ""}`);

    const cols = ctx.columns[table.table_name] ?? [];
    for (const col of cols) {
      const colDesc = desc?.columns?.[col.column_name];
      const parts = [
        `  - ${col.column_name}: ${col.column_type}`,
        col.column_key === "PRI" ? "PK" : "",
        col.column_key === "MUL" ? "FK" : "",
        col.is_nullable === "NO" ? "NOT NULL" : "",
        isEncryptedColumn(table.table_name, col.column_name) ? "[ENCRYPTED - use CAST(AES_DECRYPT(..., @crypto_key) AS CHAR)]" : "",
        colDesc ? `"${colDesc}"` : (col.column_comment ? `"${col.column_comment}"` : ""),
      ].filter(Boolean);
      lines.push(parts.join(" "));
    }
    lines.push("");
  }

  if (ctx.relations.length > 0) {
    lines.push("### Foreign Key Relations");
    for (const rel of ctx.relations) {
      lines.push(
        `  - ${rel.table_name}.${rel.column_name} -> ${rel.referenced_table_name}.${rel.referenced_column_name}`,
      );
    }
  }

  return lines.join("\n");
}

function buildPlanPrompt(question: string, schemaText: string, domainText: string): string {
  return `You are a senior data analyst. Read the user's question and the MariaDB schema, then produce a concise query plan.

${domainText}

${schemaText}

## Rules
- Use ONLY tables/columns that exist in the schema above
- The plan must be practical (join path, filters, grouping, metrics)
- Keep it short and explicit

## User Question
${question}

## Response Format
Return ONLY a JSON object with exactly these fields:
{"selectedTables": ["table1","table2"], "joins": ["..."], "filters": ["..."], "groupBy": ["..."], "metrics": ["..."], "orderBy": ["..."], "limit": 200}`;
}

function buildSqlPrompt(question: string, schemaText: string, domainText: string, planJson: string): string {
  return `You are a SQL expert. Given the following MariaDB schema, generate a single SELECT query that answers the user's question.

${domainText}

${schemaText}

## Query Plan (authoritative guidance)
${planJson}

## Rules
- Generate only a single SELECT statement
- Do NOT use INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, CREATE, GRANT, REVOKE
- Include a LIMIT clause if the result could be large (default LIMIT 200)
- Use appropriate JOINs based on foreign key relations
- Use Korean-friendly aliases when the question is in Korean
- CRITICAL: Use ONLY column names that exist in the schema above. NEVER guess or assume column names. If a column does not exist in the schema, do NOT reference it.
- When doing UNION across tables, check that each table actually has the referenced column. Different tables may use different column names for similar concepts (e.g., "status" vs "status_name").

## User Question
${question}

## Response Format
Return ONLY a JSON object with exactly these fields:
{"sql": "<the SQL query>", "explanation": "<brief explanation of what the query does>"}`;
}

function parseGenerateResponse(raw: string): GenerateResult {
  // Extract JSON from the response (handle markdown code blocks)
  const jsonMatch = raw.match(/\{[\s\S]*"sql"\s*:[\s\S]*"explanation"\s*:[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("LLM 응답에서 SQL을 추출할 수 없습니다.");
  }

  const parsed = JSON.parse(jsonMatch[0]) as { sql: string; explanation: string };
  if (!parsed.sql || typeof parsed.sql !== "string") {
    throw new Error("LLM 응답에 유효한 SQL이 없습니다.");
  }

  return { sql: parsed.sql.trim(), explanation: parsed.explanation ?? "" };
}

function extractJson(raw: string): string {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("LLM 응답에서 JSON을 추출할 수 없습니다.");
  return jsonMatch[0];
}

function applySemanticSqlFixes(sql: string, question: string): { sql: string; notes: string[] } {
  const hints = extractDomainHints(question);
  const notes: string[] = [];
  let fixed = sql;

  if (hints.analysisIdKind === "group" && typeof hints.analysisNumber === "number") {
    const n = hints.analysisNumber;
    const reEq = new RegExp(`\\b([\\w.]*analysis_id)\\s*=\\s*${n}\\b`, "gi");
    const reIn = new RegExp(`\\b([\\w.]*analysis_id)\\s+IN\\s*\\((\\s*${n}\\s*(?:,\\s*\\d+\\s*)*)\\)`, "gi");
    const before = fixed;
    fixed = fixed.replace(reEq, (m) => m.replace(/analysis_id/gi, "analysis_group_id"));
    fixed = fixed.replace(reIn, (m) => m.replace(/analysis_id/gi, "analysis_group_id"));
    if (fixed !== before) notes.push("도메인 규칙에 따라 analysis_id 조건을 analysis_group_id로 교정했습니다.");
  }

  // 날짜별/일자별 집계는 KST(UTC+9) 기준 버킷으로 보정
  if (/(날짜별|일자별|일별)/i.test(question)) {
    const before = fixed;
    fixed = fixed.replace(
      /\bDATE\s*\(\s*([\w.]+(?:requested_at|created_at|completed_at|started_at|study_date_time))\s*\)/gi,
      "DATE(CONVERT_TZ($1, '+00:00', '+09:00'))",
    );
    if (fixed !== before) {
      notes.push("날짜별 집계를 KST(UTC+9) 기준으로 보정했습니다.");
    }
  }

  return { sql: fixed, notes };
}

async function generateFromMetricSpec(
  question: string,
  anchorTime: Date,
): Promise<{ result: GenerateResult; llmMs: number } | null> {
  const hints = extractDomainHints(question, anchorTime);
  const domainText = buildDomainSemanticsText(hints);
  const catalog = loadMetricCatalog();
  const catalogText = buildMetricCatalogPromptSection(catalog);
  const prompt = buildMetricSpecPrompt(question, domainText, catalogText);

  const llmStart = performance.now();
  const res = await chatCompletionWithMeta(prompt);
  const llmMs = Math.round(performance.now() - llmStart);
  const llmSpec = parseMetricSpec(res.text);
  const heuristicSpec = inferMetricSpecHeuristically(question);
  const llmConfidence = llmSpec.confidence ?? 0;
  const spec = heuristicSpec ?? (llmSpec.metricId && llmConfidence >= 0.75 ? llmSpec : llmSpec);
  const confidence = spec.confidence ?? llmConfidence;
  if (!spec.metricId || confidence < 0.75) return null;

  const compiled = compileMetricSpec(spec, catalog);
  if (!compiled) return null;

  const validation = validateSQL(compiled.sql);
  if (!validation.valid) return null;

  return {
    llmMs,
    result: {
      sql: validation.sanitizedSql,
      explanation: compiled.explanation,
      meta: {
        normalizedQuestion: question,
        domainNotes: [
          ...(hints.notes ?? []),
          `Metric spec 경로를 사용했습니다(metricId=${spec.metricId}, confidence=${confidence.toFixed(2)}).`,
        ],
        llmUsage: res.usage,
        timings: {
          totalMs: llmMs,
          llmMs,
          schemaMs: 0,
          postProcessMs: 0,
        },
      },
    },
  };
}

async function generateOnce(
  question: string,
  anchorTime: Date,
): Promise<{ result: GenerateResult; llmUsage?: LlmUsageMeta; llmMs: number }> {
  const t0 = performance.now();

  const hints = extractDomainHints(question, anchorTime);
  const domainText = buildDomainSemanticsText(hints);

  const allTables = await getCachedTableList();
  const pickedTableNames = pickRelevantTables(allTables, question, 12);
  const schemaCtx = await buildSchemaContext(pickedTableNames);
  const schemaText = formatSchemaForPrompt(schemaCtx);

  const dictionaryText = buildDictionaryPromptSection(pickedTableNames);
  const encryptionText = buildEncryptionPromptSection(pickedTableNames);
  const joinPatterns = matchJoinPatterns(question);
  const joinText = buildJoinPromptSection(joinPatterns);
  const siteIdText = buildSiteIdPromptSection(schemaCtx.columns);
  const fullDomainText = [domainText, dictionaryText, encryptionText, joinText, siteIdText].filter(Boolean).join("\n\n");

  const planPrompt = buildPlanPrompt(question, schemaText, fullDomainText);
  const planStart = performance.now();
  const planRes = await chatCompletionWithMeta(planPrompt);
  const planMs = performance.now() - planStart;

  const planJson = extractJson(planRes.text);

  const sqlPrompt = buildSqlPrompt(question, schemaText, fullDomainText, planJson);
  const sqlStart = performance.now();
  const sqlRes = await chatCompletionWithMeta(sqlPrompt);
  const sqlMs = performance.now() - sqlStart;

  const parsed = parseGenerateResponse(sqlRes.text);

  const post = applySemanticSqlFixes(parsed.sql, question);
  parsed.sql = post.sql;

  const totalMs = performance.now() - t0;
  const llmMs = planMs + sqlMs;

  parsed.meta = {
    normalizedQuestion: question,
    domainNotes: [...(hints.notes ?? []), ...post.notes],
    llmUsage: {
      model: sqlRes.usage.model ?? planRes.usage.model,
      inputTokens: (planRes.usage.inputTokens ?? 0) + (sqlRes.usage.inputTokens ?? 0) || undefined,
      outputTokens: (planRes.usage.outputTokens ?? 0) + (sqlRes.usage.outputTokens ?? 0) || undefined,
    },
    timings: {
      totalMs: Math.round(totalMs),
      llmMs: Math.round(llmMs),
      schemaMs: Math.round(totalMs - llmMs),
      postProcessMs: 0,
    },
  };

  return { result: parsed, llmUsage: parsed.meta.llmUsage, llmMs: Math.round(llmMs) };
}

export async function generateSQL(
  question: string,
  opts?: { anchorTime?: Date },
): Promise<GenerateResult> {
  const t0 = performance.now();
  const anchorTime = opts?.anchorTime ?? new Date();

  const metricSpecResult = await generateFromMetricSpec(question, anchorTime);
  if (metricSpecResult) {
    const totalMs = performance.now() - t0;
    if (metricSpecResult.result.meta?.timings) {
      metricSpecResult.result.meta.timings.totalMs = Math.round(totalMs);
      metricSpecResult.result.meta.timings.postProcessMs = Math.max(
        0,
        Math.round(totalMs - metricSpecResult.llmMs),
      );
    }
    return metricSpecResult.result;
  }

  const first = await generateOnce(question, anchorTime);

  // Lightweight repair loop: safety + semantic sanity
  const validation = validateSQL(first.result.sql);
  if (validation.valid && validation.sanitizedSql !== first.result.sql) {
    first.result.sql = validation.sanitizedSql;
    first.result.meta = first.result.meta ?? {};
    first.result.meta.domainNotes = [...(first.result.meta.domainNotes ?? []), "LIMIT 누락을 감지해 기본 LIMIT 200을 적용했습니다."];
  }

  if (validation.valid) {
    const totalMs = performance.now() - t0;
    if (first.result.meta?.timings) {
      first.result.meta.timings.totalMs = Math.round(totalMs);
      first.result.meta.timings.postProcessMs = Math.round(totalMs - (first.result.meta.timings.llmMs + first.result.meta.timings.schemaMs));
    }
    return first.result;
  }

  // One retry with explicit errors
  const hints = extractDomainHints(question, anchorTime);
  const domainText = buildDomainSemanticsText(hints);
  const allTables = await getCachedTableList();
  const pickedTableNames = pickRelevantTables(allTables, question, 12);
  const schemaCtx = await buildSchemaContext(pickedTableNames);
  const schemaText = formatSchemaForPrompt(schemaCtx);

  const repairPrompt = `You generated SQL but it failed safety validation. Fix it.

${domainText}

${schemaText}

## Validation Errors
${validation.errors.join("\n")}

## Previous SQL
${first.result.sql}

## User Question
${question}

## Response Format
Return ONLY a JSON object:
{"sql": "<fixed SQL>", "explanation": "<brief explanation>"}`;

  const llmStart = performance.now();
  const repairRes = await chatCompletionWithMeta(repairPrompt);
  const llmMs = performance.now() - llmStart;
  const repaired = parseGenerateResponse(repairRes.text);

  const post = applySemanticSqlFixes(repaired.sql, question);
  repaired.sql = post.sql;
  const validation2 = validateSQL(repaired.sql);
  if (!validation2.valid) {
    throw new Error(`SQL 생성/수정에 실패했습니다: ${validation2.errors.join(", ")}`);
  }

  repaired.sql = validation2.sanitizedSql;
  const totalMs = performance.now() - t0;
  repaired.meta = {
    normalizedQuestion: question,
    domainNotes: [...(hints.notes ?? []), ...post.notes, "1회 재시도로 안전 규칙을 통과하도록 SQL을 수정했습니다."],
    llmUsage: repairRes.usage,
    timings: {
      totalMs: Math.round(totalMs),
      llmMs: Math.round(first.llmMs + llmMs),
      schemaMs: 0,
      postProcessMs: 0,
    },
  };
  return repaired;
}

/**
 * DB 실행 에러 기반으로 SQL을 재생성한다.
 */
export async function regenerateFromError(
  question: string,
  originalSql: string,
  dbError: string,
  suggestions: string[],
  opts?: { anchorTime?: Date },
): Promise<GenerateResult> {
  const { buildRetryPrompt: buildDbRetryPrompt } = await import("./errorRetry.js");
  const t0 = performance.now();

  const anchorTime = opts?.anchorTime ?? new Date();
  const hints = extractDomainHints(question, anchorTime);
  const domainText = buildDomainSemanticsText(hints);
  const allTables = await getCachedTableList();
  const pickedTableNames = pickRelevantTables(allTables, question, 12);
  const schemaCtx = await buildSchemaContext(pickedTableNames);
  const schemaText = formatSchemaForPrompt(schemaCtx);

  const dictionaryText = buildDictionaryPromptSection(pickedTableNames);
  const encryptionText = buildEncryptionPromptSection(pickedTableNames);
  const fullDomainText = [domainText, dictionaryText, encryptionText].filter(Boolean).join("\n\n");

  const retryPrompt = buildDbRetryPrompt(question, originalSql, dbError, suggestions, schemaText, fullDomainText);

  const llmStart = performance.now();
  const res = await chatCompletionWithMeta(retryPrompt);
  const llmMs = performance.now() - llmStart;
  const parsed = parseGenerateResponse(res.text);

  const post = applySemanticSqlFixes(parsed.sql, question);
  parsed.sql = post.sql;

  const validation = validateSQL(parsed.sql);
  if (!validation.valid) {
    throw new Error(`SQL 재생성 실패: ${validation.errors.join(", ")}`);
  }
  parsed.sql = validation.sanitizedSql;

  const totalMs = performance.now() - t0;
  parsed.meta = {
    normalizedQuestion: question,
    domainNotes: [...(hints.notes ?? []), ...post.notes, `DB 에러(${dbError.slice(0, 80)})를 기반으로 SQL을 자동 수정했습니다.`],
    llmUsage: res.usage,
    timings: {
      totalMs: Math.round(totalMs),
      llmMs: Math.round(llmMs),
      schemaMs: 0,
      postProcessMs: 0,
    },
  };
  return parsed;
}

export { formatSchemaForPrompt };
export type { SchemaContext, GenerateResult };
