const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

function buildErrorMessage(
  body: { error?: string; details?: string[] } | null,
  fallback: string,
): string {
  if (!body?.error) return fallback;
  const hasDetails = Array.isArray(body.details) && body.details.length > 0;
  const suffix = hasDetails ? `: ${body.details.join(", ")}` : "";
  return `${body.error}${suffix}`;
}

export interface QueryMeta {
  normalizedQuestion?: string;
  domainNotes?: string[];
  llmUsage?: {
    model?: string;
    inputTokens?: number;
    outputTokens?: number;
  };
  timings?: {
    totalMs: number;
    llmMs: number;
    schemaMs: number;
    postProcessMs: number;
  };
}

export interface GenerateQueryResponse {
  sql: string;
  explanation: string;
  meta?: QueryMeta;
}

export interface ExecuteQueryResponse {
  columns: string[];
  rows: Record<string, unknown>[];
  analysis?: unknown;
  chartType?: string | null;
  chartConfig?: unknown;
  timings?: unknown;
}

export interface RunQueryResponse extends ExecuteQueryResponse {
  executed: boolean;
  sql: string;
  explanation: string;
  meta?: QueryMeta;
}

export interface TableSchema {
  table_name: string;
  table_type: string;
  table_rows: number | null;
  table_comment: string;
}

export interface SchemaRelation {
  constraint_name: string;
  table_name: string;
  column_name: string;
  referenced_table_name: string;
  referenced_column_name: string;
}

export interface SchemaResponse {
  tables: TableSchema[];
  relations: SchemaRelation[];
}

export async function generateQuery(
  question: string
): Promise<GenerateQueryResponse> {
  const res = await fetch(`${API_BASE}/api/query/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `SQL 생성 실패: ${res.statusText}`);
  }
  return res.json();
}

export async function executeQuery(
  sql: string
): Promise<ExecuteQueryResponse> {
  const res = await fetch(`${API_BASE}/api/query/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sql }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(buildErrorMessage(body, `쿼리 실행 실패: ${res.statusText}`));
  }
  const data = await res.json();
  // 서버 응답의 metadata.columns [{name,type}] → string[] 변환
  const columns: string[] =
    data.metadata?.columns?.map((c: { name: string }) => c.name) ??
    (data.rows?.length > 0 ? Object.keys(data.rows[0]) : []);
  return {
    columns,
    rows: data.rows ?? [],
    analysis: data.analysis,
    chartType: data.chartType ?? null,
    chartConfig: data.chartConfig ?? null,
    timings: data.timings,
  };
}

export async function retryQuery(
  question: string,
  originalSql: string,
  dbError: string,
  suggestions: string[] = [],
): Promise<GenerateQueryResponse> {
  const res = await fetch(`${API_BASE}/api/query/retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, originalSql, dbError, suggestions }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `SQL 재생성 실패: ${res.statusText}`);
  }
  return res.json();
}

export async function runQuery(
  question: string,
  autoExecute = true,
): Promise<RunQueryResponse> {
  const res = await fetch(`${API_BASE}/api/query/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, autoExecute }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(buildErrorMessage(body, `원샷 실행 실패: ${res.statusText}`));
  }

  const data = await res.json();
  const columns: string[] =
    data.metadata?.columns?.map((c: { name: string }) => c.name) ??
    (data.rows?.length > 0 ? Object.keys(data.rows[0]) : []);

  return {
    executed: Boolean(data.executed),
    sql: data.sql,
    explanation: data.explanation ?? "",
    meta: data.meta,
    columns,
    rows: data.rows ?? [],
    analysis: data.analysis,
    chartType: data.chartType ?? null,
    chartConfig: data.chartConfig ?? null,
    timings: data.timings,
  };
}

export async function getSchema(): Promise<SchemaResponse> {
  const res = await fetch(`${API_BASE}/api/schema/tables`);
  if (!res.ok) throw new Error(`Get schema failed: ${res.statusText}`);
  return res.json();
}

export interface EnhancedTable {
  table_name: string;
  table_comment: string | null;
  description: string;
  columnDescriptions: Record<string, string>;
  examples: { label: string; question: string }[];
}

export interface EnhancedSchemaResponse {
  tables: EnhancedTable[];
  relations: SchemaRelation[];
}

export interface Suggestion {
  text: string;
  type: string;
  target: string;
}

export async function getEnhancedSchema(): Promise<EnhancedSchemaResponse> {
  const res = await fetch(`${API_BASE}/api/schema/enhanced`);
  if (!res.ok) throw new Error(`Enhanced schema failed: ${res.statusText}`);
  return res.json();
}

export async function getSuggestions(): Promise<Suggestion[]> {
  const res = await fetch(`${API_BASE}/api/schema/suggestions`);
  if (!res.ok) throw new Error(`Suggestions failed: ${res.statusText}`);
  const data = await res.json();
  return data.suggestions ?? [];
}
