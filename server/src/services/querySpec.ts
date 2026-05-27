import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

type Aggregation = "avg" | "min" | "max";

interface MetricDefinition {
  id: string;
  label: string;
  description: string;
  table: string;
  valueExpression: string;
  defaultAggregation: Aggregation;
  baseFilters: string[];
  groupByDimensions: Record<string, string>;
}

interface MetricSpec {
  metricId: string | null;
  aggregation?: Aggregation;
  groupBy?: string[];
  targetAnalysisGroupId?: number;
  confidence?: number;
  reason?: string;
}

interface CompiledMetricQuery {
  sql: string;
  explanation: string;
}

let cachedCatalog: MetricDefinition[] | null = null;

export function loadMetricCatalog(): MetricDefinition[] {
  if (cachedCatalog) return cachedCatalog;
  const filePath = resolve(__dirname, "../data/metrics-catalog.json");
  cachedCatalog = JSON.parse(readFileSync(filePath, "utf-8")) as MetricDefinition[];
  return cachedCatalog;
}

export function buildMetricCatalogPromptSection(catalog: MetricDefinition[]): string {
  const lines: string[] = [];
  lines.push("## Metric Catalog");
  lines.push("You MUST choose one metricId from below when the question asks a known metric.");
  lines.push("");
  for (const metric of catalog) {
    lines.push(`- id: ${metric.id}`);
    lines.push(`  label: ${metric.label}`);
    lines.push(`  description: ${metric.description}`);
    lines.push(`  table: ${metric.table}`);
    lines.push(`  defaultAggregation: ${metric.defaultAggregation}`);
    lines.push(`  allowedGroupBy: ${Object.keys(metric.groupByDimensions).join(", ") || "(none)"}`);
    lines.push("");
  }
  return lines.join("\n");
}

export function buildMetricSpecPrompt(
  question: string,
  domainText: string,
  metricCatalogText: string,
): string {
  return `You are a query planner that maps user questions into a canonical metric spec.

${domainText}

${metricCatalogText}

## Rules
- If question asks analysis "소요시간/걸린시간/완료까지 시간", prefer metricId "first_analysis_lead_time_minutes".
- If question explicitly asks processing/runtime/execution time, prefer metricId "first_analysis_processing_time_minutes".
- If question asks pending/waiting analysis ETA or expected completion ("대기중", "언제 완료", "몇분 후 완료", "예상"), prefer metricId "pending_analysis_eta_minutes".
- If question asks "날짜별/일자별 분석 통계", prefer metricId "hqn_daily_analysis_stats".
- If question asks "오늘/금일 분석 통계", prefer metricId "hqn_today_analysis_stats".
- If no catalog metric matches, return metricId as null and confidence as 0.
- Keep groupBy empty unless user explicitly asks breakdown by date/site/status.
- If user mentions a specific analysis number (e.g., "123번 분석"), set targetAnalysisGroupId to that number.
- confidence must be between 0 and 1.

## User Question
${question}

## Response format
Return ONLY JSON with exact fields:
{"metricId":"<id or null>","aggregation":"avg|min|max","groupBy":["dim1"],"targetAnalysisGroupId":123,"confidence":0.0,"reason":"brief"}
`;
}

export function parseMetricSpec(raw: string): MetricSpec {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return { metricId: null, confidence: 0 };
  }
  const parsed = JSON.parse(jsonMatch[0]) as MetricSpec;
  return {
    metricId: parsed.metricId ?? null,
    aggregation: parsed.aggregation,
    groupBy: Array.isArray(parsed.groupBy) ? parsed.groupBy : [],
    targetAnalysisGroupId: typeof parsed.targetAnalysisGroupId === "number"
      ? parsed.targetAnalysisGroupId
      : undefined,
    confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0,
    reason: parsed.reason,
  };
}

function extractTargetAnalysisGroupId(question: string): number | undefined {
  const m = /(\d+)\s*번\s*분석/i.exec(question);
  if (!m?.[1]) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : undefined;
}

export function inferMetricSpecHeuristically(question: string): MetricSpec | null {
  const q = question ?? "";
  const asksAnalysis = /(분석|analysis)/i.test(q);
  const asksWaiting = /(대기|in_queue|pending|큐)/i.test(q);
  const asksEta = /(예상|예정|eta|언제\s*완료|몇\s*분\s*후|얼마나\s*걸)/i.test(q);
  if (!(asksAnalysis && asksWaiting && asksEta)) {
    const asksDaily = /(날짜별|일자별|일별)/i.test(q) && /(통계|건수|추이|현황)/i.test(q);
    if (asksAnalysis && asksDaily) {
      return {
        metricId: "hqn_daily_analysis_stats",
        aggregation: "avg",
        groupBy: [],
        confidence: 0.99,
        reason: "Heuristic daily analysis stats intent match",
      };
    }

    const asksToday = /(오늘|금일|today)/i.test(q) && /(통계|건수|추이|현황)/i.test(q);
    if (asksAnalysis && asksToday) {
      return {
        metricId: "hqn_today_analysis_stats",
        aggregation: "avg",
        groupBy: [],
        confidence: 0.99,
        reason: "Heuristic today analysis stats intent match",
      };
    }

    return null;
  }

  return {
    metricId: "pending_analysis_eta_minutes",
    aggregation: "avg",
    groupBy: [],
    targetAnalysisGroupId: extractTargetAnalysisGroupId(q),
    confidence: 0.99,
    reason: "Heuristic ETA intent match",
  };
}

export function compileMetricSpec(spec: MetricSpec, catalog: MetricDefinition[]): CompiledMetricQuery | null {
  if (!spec.metricId) return null;

  const metric = catalog.find((m) => m.id === spec.metricId);
  if (!metric) return null;
  if (metric.id === "hqn_daily_analysis_stats") {
    const sql = `SELECT
  DATE_FORMAT(CONVERT_TZ(a.requested_at, '+00:00', '+09:00'), '%Y-%m-%d') AS analysis_date,
  COUNT(*) AS analysis_count,
  COUNT(DISTINCT a.analysis_group_id) AS analysis_group_count,
  SUM(CASE WHEN a.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_count
FROM product_hqn_analysis a
WHERE a.requested_at IS NOT NULL
GROUP BY DATE_FORMAT(CONVERT_TZ(a.requested_at, '+00:00', '+09:00'), '%Y-%m-%d')
ORDER BY analysis_date ASC
LIMIT 200`;

    return {
      sql,
      explanation: "HQN 분석 요청일시를 KST 기준 날짜(YYYY-MM-DD)로 집계한 날짜별 분석 통계입니다.",
    };
  }

  if (metric.id === "hqn_today_analysis_stats") {
    const sql = `SELECT
  DATE_FORMAT(CONVERT_TZ(NOW(), '+00:00', '+09:00'), '%Y-%m-%d') AS analysis_date,
  COUNT(*) AS analysis_count,
  COUNT(DISTINCT a.analysis_group_id) AS analysis_group_count,
  SUM(CASE WHEN a.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_count
FROM product_hqn_analysis a
WHERE a.requested_at IS NOT NULL
  AND DATE(CONVERT_TZ(a.requested_at, '+00:00', '+09:00')) = DATE(CONVERT_TZ(NOW(), '+00:00', '+09:00'))
LIMIT 200`;

    return {
      sql,
      explanation: "오늘(KST) HQN 분석 통계입니다. 날짜별 통계와 동일한 기준으로 집계합니다.",
    };
  }

  if (metric.id === "pending_analysis_eta_minutes") {
    const hasTarget = typeof spec.targetAnalysisGroupId === "number";
    const finalTargetFilter = hasTarget
      ? `WHERE q.analysis_group_id = ${spec.targetAnalysisGroupId}`
      : "";
    const statusScope = hasTarget
      ? "a.status IN ('IN_PROGRESS', 'PENDING', 'IN_QUEUE', 'COMPLETED', 'FAILED', 'CANCELED')"
      : "a.status IN ('IN_PROGRESS', 'PENDING', 'IN_QUEUE')";
    const sql = `SELECT
  q.analysis_group_id,
  q.analysis_id,
  q.status,
  q.revision,
  q.queue_position,
  ROUND(b.avg_lead_minutes, 2) AS expected_minutes_per_analysis,
  ROUND(
    CASE
      WHEN q.status = 'IN_PROGRESS' THEN 0
      WHEN q.status IN ('COMPLETED', 'FAILED', 'CANCELED') THEN 0
      ELSE (
        CASE
          WHEN ip.elapsed_minutes IS NULL THEN 0
          ELSE GREATEST(0, b.avg_lead_minutes - ip.elapsed_minutes)
        END
        + ((q.queue_position - 1) * b.avg_lead_minutes)
      )
    END,
    2
  ) AS expected_start_after_minutes,
  ROUND(
    CASE
      WHEN q.status = 'COMPLETED' THEN 0
      WHEN q.status IN ('FAILED', 'CANCELED') THEN NULL
      WHEN q.status = 'IN_PROGRESS' THEN GREATEST(0, b.avg_lead_minutes - COALESCE(q.elapsed_minutes, 0))
      ELSE (
        CASE
          WHEN ip.elapsed_minutes IS NULL THEN 0
          ELSE GREATEST(0, b.avg_lead_minutes - ip.elapsed_minutes)
        END
        + (q.queue_position * b.avg_lead_minutes)
      )
    END,
    2
  ) AS expected_complete_after_minutes,
  CASE
    WHEN q.status = 'COMPLETED' THEN q.completed_at
    WHEN q.status IN ('FAILED', 'CANCELED') THEN NULL
    ELSE DATE_ADD(
      NOW(),
      INTERVAL ROUND(
        CASE
          WHEN q.status = 'IN_PROGRESS' THEN GREATEST(0, b.avg_lead_minutes - COALESCE(q.elapsed_minutes, 0))
          ELSE (
            CASE
              WHEN ip.elapsed_minutes IS NULL THEN 0
              ELSE GREATEST(0, b.avg_lead_minutes - ip.elapsed_minutes)
            END
            + (q.queue_position * b.avg_lead_minutes)
          )
        END,
        0
      ) MINUTE
    )
  END AS expected_completed_at
FROM (
  SELECT
    a.analysis_group_id,
    a.id AS analysis_id,
    a.status,
    a.revision,
    a.completed_at,
    CASE
      WHEN a.status = 'IN_PROGRESS' THEN TIMESTAMPDIFF(MINUTE, a.started_at, NOW())
      ELSE NULL
    END AS elapsed_minutes,
    SUM(CASE WHEN a.status IN ('PENDING', 'IN_QUEUE') THEN 1 ELSE 0 END)
      OVER (
        ORDER BY CASE WHEN a.status = 'IN_PROGRESS' THEN 0 ELSE 1 END, a.requested_at ASC, a.id ASC
      ) AS queue_position
  FROM product_hqn_analysis a
  INNER JOIN (
    SELECT analysis_group_id, MAX(revision) AS latest_revision
    FROM product_hqn_analysis
    GROUP BY analysis_group_id
  ) lr
    ON lr.analysis_group_id = a.analysis_group_id
   AND lr.latest_revision = a.revision
  WHERE ${statusScope}
) q
CROSS JOIN (
  SELECT COALESCE(NULLIF(AVG(rc.lead_minutes), 0), 30) AS avg_lead_minutes
  FROM (
    SELECT TIMESTAMPDIFF(MINUTE, a.started_at, a.completed_at) AS lead_minutes
    FROM product_hqn_analysis a
    WHERE a.revision = 1
      AND a.status = 'COMPLETED'
      AND a.started_at IS NOT NULL
      AND a.completed_at IS NOT NULL
    ORDER BY a.completed_at DESC
    LIMIT 100
  ) rc
) b
LEFT JOIN (
  SELECT TIMESTAMPDIFF(MINUTE, a.started_at, NOW()) AS elapsed_minutes
  FROM product_hqn_analysis a
  INNER JOIN (
    SELECT analysis_group_id, MAX(revision) AS latest_revision
    FROM product_hqn_analysis
    GROUP BY analysis_group_id
  ) lr
    ON lr.analysis_group_id = a.analysis_group_id
   AND lr.latest_revision = a.revision
  WHERE a.status = 'IN_PROGRESS'
    AND a.started_at IS NOT NULL
  ORDER BY a.started_at ASC
  LIMIT 1
) ip ON 1 = 1
${finalTargetFilter}
ORDER BY
  CASE WHEN q.status = 'IN_PROGRESS' THEN 0 ELSE 1 END ASC,
  q.queue_position ASC
LIMIT 200`;

    return {
      sql,
      explanation:
        "최근 완료 건의 실행시간(started_at~completed_at) 평균과 최신 리비전 상태를 기준으로 ETA를 계산합니다. 특정 분석번호 조회 시 완료/실패 상태도 함께 반환합니다. (단일 처리 슬롯 가정)",
    };
  }

  const aggregation: Aggregation = spec.aggregation ?? metric.defaultAggregation;
  const aggFn = aggregation.toUpperCase();
  const valueAlias = `${aggregation}_${metric.id}`;

  const requestedGroupBy = spec.groupBy ?? [];
  const allowed = metric.groupByDimensions;
  const selectedGroupBy = requestedGroupBy.filter((dim) => dim in allowed);
  const groupExprs = selectedGroupBy.map((dim) => `${allowed[dim]} AS ${dim}`);
  const groupCols = selectedGroupBy.map((dim) => allowed[dim]);

  const selectParts = [...groupExprs, `${aggFn}(${metric.valueExpression}) AS ${valueAlias}`];
  const lines: string[] = [];
  lines.push(`SELECT ${selectParts.join(", ")}`);
  lines.push(`FROM ${metric.table} a`);
  lines.push(`WHERE ${metric.baseFilters.join("\n  AND ")}`);
  if (groupCols.length > 0) {
    lines.push(`GROUP BY ${groupCols.join(", ")}`);
    lines.push(`ORDER BY ${valueAlias} DESC`);
  }

  const explanation = groupCols.length > 0
    ? `${metric.label}를 ${selectedGroupBy.join(", ")} 기준으로 집계합니다.`
    : `${metric.label}를 ${aggregation.toUpperCase()}로 집계합니다.`;

  return {
    sql: lines.join("\n"),
    explanation,
  };
}

export type { MetricSpec, CompiledMetricQuery };
