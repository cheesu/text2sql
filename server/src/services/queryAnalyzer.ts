export type ChartType = "table" | "line" | "bar" | "pie" | null;

export interface ColumnMeta {
  name: string;
  type: string;
}

export interface ChartRecommendation {
  type: Exclude<ChartType, "table" | null>;
  reason: string;
  config: {
    xAxis?: string;
    yAxis?: string;
    category?: string;
    value?: string;
  };
  disabled?: boolean;
  disabledReason?: string;
}

export interface AnalysisResult {
  rowCount: number;
  columns: ColumnMeta[];
  chartType: ChartType;
  chartConfig: {
    xAxis?: string;
    yAxis?: string;
    category?: string;
    value?: string;
  } | null;
  chartRecommendations: ChartRecommendation[];
  chartReason: string | null;
  notes: string[];
}

const DATE_TYPES = new Set([
  "date",
  "datetime",
  "timestamp",
  "time",
  "year",
]);

const NUMERIC_TYPES = new Set([
  "tinyint",
  "smallint",
  "mediumint",
  "int",
  "bigint",
  "float",
  "double",
  "decimal",
]);

function isDateColumn(type: string): boolean {
  const base = type.toLowerCase().split("(")[0].trim();
  return DATE_TYPES.has(base);
}

function isNumericColumn(type: string): boolean {
  const base = type.toLowerCase().split("(")[0].trim();
  return NUMERIC_TYPES.has(base);
}

function isStringColumn(type: string): boolean {
  const base = type.toLowerCase().split("(")[0].trim();
  return (
    base.includes("char") ||
    base.includes("text") ||
    base === "enum" ||
    base === "set"
  );
}

function looksLikeCount(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("count") ||
    lower.includes("cnt") ||
    lower.includes("total") ||
    lower.includes("sum") ||
    lower.includes("avg") ||
    lower.includes("amount")
  );
}

export function analyzeResult(
  rows: Record<string, unknown>[],
  columnMeta: ColumnMeta[],
): AnalysisResult {
  const result: AnalysisResult = {
    rowCount: rows.length,
    columns: columnMeta,
    chartType: "table",
    chartConfig: null,
    chartRecommendations: [],
    chartReason: null,
    notes: [],
  };

  if (rows.length === 0 || columnMeta.length < 2) {
    return result;
  }

  // Pattern 1: date/datetime + numeric => line chart
  const dateCol = columnMeta.find((c) => isDateColumn(c.type));
  const numericCols = columnMeta.filter((c) => isNumericColumn(c.type));

  if (dateCol && numericCols.length > 0) {
    result.chartType = "line";
    result.chartConfig = {
      xAxis: dateCol.name,
      yAxis: numericCols[0].name,
    };
    result.chartReason = "날짜/시간 축 + 숫자 값 패턴이라 라인 차트를 추천합니다.";
    result.chartRecommendations = [
      {
        type: "line",
        reason: result.chartReason,
        config: { xAxis: dateCol.name, yAxis: numericCols[0].name },
      },
      {
        type: "bar",
        reason: "기간별 값을 막대로 비교할 수도 있습니다.",
        config: { category: dateCol.name, value: numericCols[0].name },
      },
    ];
    return result;
  }

  // Pattern 2: category (string) + count/numeric => bar or pie chart
  const stringCol = columnMeta.find((c) => isStringColumn(c.type));
  const countCol = numericCols.find((c) => looksLikeCount(c.name));
  const anyNumeric = numericCols[0];

  if (stringCol && (countCol || anyNumeric)) {
    const valueCol = countCol || anyNumeric;
    const canPie = rows.length <= 8;
    const recommended = canPie ? "pie" : "bar";
    // Use pie chart for small category counts, bar for larger
    result.chartType = recommended;
    result.chartConfig = {
      category: stringCol.name,
      value: valueCol.name,
    };
    result.chartReason = canPie
      ? "카테고리 수가 적어서 파이 차트로 비율을 보기 좋습니다."
      : "카테고리 수가 많아서 파이 차트는 해석이 어려워 막대 차트를 추천합니다.";

    result.chartRecommendations = [
      {
        type: "bar",
        reason: "카테고리별 값을 비교하기에 적합합니다.",
        config: { category: stringCol.name, value: valueCol.name },
      },
      {
        type: "pie",
        reason: "카테고리 비율을 보여줄 수 있습니다(카테고리 수가 적을 때 권장).",
        config: { category: stringCol.name, value: valueCol.name },
        disabled: !canPie,
        disabledReason: !canPie ? "카테고리가 많아 파이 차트가 읽기 어렵습니다." : undefined,
      },
    ];
    if (!canPie) {
      result.notes.push("카테고리가 많아 상위 N개만 차트로 보는 것이 좋습니다.");
    }
    return result;
  }

  return result;
}
