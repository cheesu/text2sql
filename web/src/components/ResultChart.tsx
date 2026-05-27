"use client";

import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { useMemo, useState } from "react";

interface ResultChartProps {
  columns: string[];
  rows: Record<string, unknown>[];
  analysis?: unknown;
}

type ChartType = "line" | "bar" | "pie" | "none";
type SortMode = "value_desc" | "value_asc" | "category_asc";

const COLORS = [
  "#3b82f6", "#ef4444", "#10b981", "#f59e0b", "#8b5cf6",
  "#ec4899", "#06b6d4", "#f97316", "#14b8a6", "#6366f1",
];

const MAX_CHART_ROWS = 200;
const DEFAULT_TOP_N = 20;
const PIE_MAX_CATEGORIES = 8;

function isDateLike(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return /^\d{4}[-/]\d{2}[-/]\d{2}/.test(value);
}

function isNumeric(value: unknown): boolean {
  if (typeof value === "number") return true;
  if (typeof value === "string") return !isNaN(Number(value)) && value.trim() !== "";
  return false;
}

interface ChartOption {
  type: Exclude<ChartType, "none">;
  xKey: string;
  yKey: string;
  rationale: string;
  disabled?: boolean;
  disabledReason?: string;
}

function detectChartOptions(
  columns: string[],
  rows: Record<string, unknown>[],
  analysis?: unknown,
): { recommended: ChartType; rationale: string; options: ChartOption[] } {
  if (columns.length < 2 || rows.length === 0) {
    return { recommended: "none", rationale: "데이터가 부족해서 차트를 만들 수 없습니다.", options: [] };
  }

  const sample = rows.slice(0, 10);

  // Prefer server-side recommendations if present
  const recs = (analysis as { chartRecommendations?: unknown[]; chartType?: string; chartReason?: string } | undefined)
    ?.chartRecommendations;
  const serverReason = (analysis as { chartReason?: string } | undefined)?.chartReason;
  const serverType = (analysis as { chartType?: string } | undefined)?.chartType;

  if (Array.isArray(recs) && recs.length > 0) {
    const options: ChartOption[] = recs
      .map((r) => r as { type?: string; reason?: string; config?: any; disabled?: boolean; disabledReason?: string })
      .filter((r) => r.type === "line" || r.type === "bar" || r.type === "pie")
      .map((r): ChartOption => {
        if (r.type === "line") {
          return {
            type: "line" as const,
            xKey: r.config?.xAxis ?? "",
            yKey: r.config?.yAxis ?? "",
            rationale: r.reason ?? "추천 차트입니다.",
            disabled: r.disabled,
            disabledReason: r.disabledReason,
          };
        }
        return {
          type: r.type as "bar" | "pie",
          xKey: r.config?.category ?? "",
          yKey: r.config?.value ?? "",
          rationale: r.reason ?? "추천 차트입니다.",
          disabled: r.disabled,
          disabledReason: r.disabledReason,
        };
      })
      .filter((o) => o.xKey && o.yKey);

    const recommended = ((serverType === "line" || serverType === "bar" || serverType === "pie")
      ? serverType
      : (options[0]?.type ?? "none")) as ChartType;

    return {
      recommended,
      rationale: serverReason ?? options.find((o) => o.type === recommended)?.rationale ?? "추천 차트입니다.",
      options,
    };
  }

  // date/datetime + numeric => line chart
  const dateCol = columns.find((col) =>
    sample.some((row) => isDateLike(row[col]))
  );
  const numericCols = columns.filter((col) =>
    sample.every((row) => row[col] == null || isNumeric(row[col]))
  );

  if (dateCol && numericCols.length > 0) {
    const y = numericCols.filter((c) => c !== dateCol)[0] ?? numericCols[0];
    return {
      recommended: "line",
      rationale: "날짜/시간 축 + 숫자 값이라 라인 차트를 추천합니다.",
      options: [
        { type: "line", xKey: dateCol, yKey: y, rationale: "날짜/시간 흐름의 변화를 보기 좋습니다." },
        { type: "bar", xKey: dateCol, yKey: y, rationale: "기간별 값을 막대로 비교할 수도 있습니다." },
      ],
    };
  }

  // category + count => bar/pie
  const nonNumericCols = columns.filter((col) => !numericCols.includes(col));
  if (nonNumericCols.length >= 1 && numericCols.length >= 1) {
    const categoryCount = rows.length;
    const canPie = categoryCount <= PIE_MAX_CATEGORIES;
    const recommended: ChartType = canPie ? "pie" : "bar";
    return {
      recommended,
      rationale: canPie
        ? "카테고리 수가 적어서 파이 차트로 비율을 보기 좋습니다."
        : "카테고리 수가 많아서 파이 차트는 읽기 어려워 막대 차트를 추천합니다.",
      options: [
        { type: "bar", xKey: nonNumericCols[0], yKey: numericCols[0], rationale: "카테고리별 값을 비교하기에 적합합니다." },
        {
          type: "pie",
          xKey: nonNumericCols[0],
          yKey: numericCols[0],
          rationale: "카테고리 비율을 보여줄 수 있습니다(카테고리 수가 적을 때 권장).",
          disabled: !canPie,
          disabledReason: !canPie ? `카테고리가 ${categoryCount}개라 파이 차트가 읽기 어렵습니다.` : undefined,
        },
      ],
    };
  }

  return { recommended: "none", rationale: "차트 규칙에 맞는 축/값 조합을 찾지 못했습니다.", options: [] };
}

function formatNumber(v: unknown): string {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return String(v ?? "");
  return n.toLocaleString();
}

export default function ResultChart({ columns, rows, analysis }: ResultChartProps) {
  const { recommended, rationale, options } = useMemo(
    () => detectChartOptions(columns, rows, analysis),
    [columns, rows, analysis],
  );

  const [selectedType, setSelectedType] = useState<ChartType>(recommended);
  const [topN, setTopN] = useState<number>(DEFAULT_TOP_N);
  const [sortMode, setSortMode] = useState<SortMode>("value_desc");
  const [customXKey, setCustomXKey] = useState<string | null>(null);
  const [customYKey, setCustomYKey] = useState<string | null>(null);

  const active = options.find((o) => o.type === selectedType) ?? options[0];

  // Compute numeric columns from sample data for Y-axis candidates
  const { numericCols, allCols } = useMemo(() => {
    const sample = rows.slice(0, 10);
    const nc = columns.filter((col) =>
      sample.every((row) => row[col] == null || isNumeric(row[col])),
    );
    return { numericCols: nc, allCols: columns };
  }, [columns, rows]);

  // Effective keys: custom overrides take priority over auto-detected
  const effectiveXKey = customXKey && allCols.includes(customXKey) ? customXKey : active?.xKey ?? "";
  const effectiveYKey = customYKey && numericCols.includes(customYKey) ? customYKey : active?.yKey ?? "";

  // Reset custom keys when chart type changes
  const handleTypeChange = (type: ChartType) => {
    setSelectedType(type);
    setCustomXKey(null);
    setCustomYKey(null);
  };

  const baseData = useMemo(() => {
    return rows.slice(0, MAX_CHART_ROWS).map((row) => {
      const entry: Record<string, unknown> = {};
      columns.forEach((col) => {
        const v = row[col];
        entry[col] = isNumeric(v) ? Number(v) : v;
      });
      return entry;
    });
  }, [rows, columns]);

  const chartData = useMemo(() => {
    if (!effectiveXKey || !effectiveYKey) return [];
    if (selectedType === "line") {
      const x = effectiveXKey;
      const data = [...baseData];
      data.sort((a, b) => {
        const av = a[x];
        const bv = b[x];
        if (typeof av === "string" && typeof bv === "string" && isDateLike(av) && isDateLike(bv)) {
          return av.localeCompare(bv);
        }
        return 0;
      });
      return data;
    }

    // bar/pie: aggregate by category + value
    const catKey = effectiveXKey;
    const valKey = effectiveYKey;
    const map = new Map<string, number>();
    for (const r of baseData) {
      const c = r[catKey];
      const v = r[valKey];
      const cStr = String(c ?? "");
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) continue;
      map.set(cStr, (map.get(cStr) ?? 0) + n);
    }
    let items = [...map.entries()].map(([k, v]) => ({ [catKey]: k, [valKey]: v }));

    if (sortMode === "value_desc") items.sort((a: any, b: any) => (b[valKey] ?? 0) - (a[valKey] ?? 0));
    if (sortMode === "value_asc") items.sort((a: any, b: any) => (a[valKey] ?? 0) - (b[valKey] ?? 0));
    if (sortMode === "category_asc") items.sort((a: any, b: any) => String(a[catKey]).localeCompare(String(b[catKey])));

    const n = Math.max(1, Math.min(topN, MAX_CHART_ROWS));
    if (items.length > n) {
      const head = items.slice(0, n);
      const rest = items.slice(n);
      const restSum = rest.reduce((s: number, it: any) => s + (Number(it[valKey]) || 0), 0);
      if (restSum > 0) {
        head.push({ [catKey]: "기타", [valKey]: restSum } as any);
      }
      items = head;
    }
    return items as any[];
  }, [effectiveXKey, effectiveYKey, baseData, selectedType, sortMode, topN]);

  const totalForPie = useMemo(() => {
    if (selectedType !== "pie" || !effectiveYKey) return 0;
    return chartData.reduce((s, r: any) => s + (Number(r[effectiveYKey]) || 0), 0);
  }, [chartData, effectiveYKey, selectedType]);

  if (recommended === "none" || !active) {
    return (
      <div className="flex h-48 items-center justify-center rounded-md border border-gray-200 text-sm text-gray-500">
        차트로 표현하기 어려운 형태입니다. (표로 확인해 주세요)
      </div>
    );
  }

  const xLabel = selectedType === "line" ? "X축" : "카테고리";
  const yLabel = selectedType === "line" ? "Y축" : "값";
  const isCustom = customXKey !== null || customYKey !== null;

  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex gap-1 rounded-md border border-gray-200 p-0.5">
            {options.map((o) => (
              <button
                key={o.type}
                onClick={() => !o.disabled && handleTypeChange(o.type)}
                className={`rounded px-3 py-1 text-sm ${
                  selectedType === o.type
                    ? "bg-blue-600 text-white"
                    : o.disabled
                      ? "cursor-not-allowed text-gray-300"
                      : "text-gray-600 hover:bg-gray-100"
                }`}
                title={o.disabled ? o.disabledReason : o.rationale}
              >
                {o.type === "line" ? "Line" : o.type === "bar" ? "Bar" : "Pie"}
                {o.type === recommended ? " (추천)" : ""}
              </button>
            ))}
          </div>
          <div className="text-xs text-gray-600">
            {rationale}
          </div>
        </div>

        {(selectedType === "bar" || selectedType === "pie") && (
          <div className="flex items-center gap-2">
            <label className="text-xs text-gray-600">
              Top
              <select
                className="ml-1 rounded border border-gray-200 bg-white px-2 py-1 text-xs"
                value={topN}
                onChange={(e) => setTopN(Number(e.target.value))}
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={200}>200</option>
              </select>
            </label>
            <label className="text-xs text-gray-600">
              정렬
              <select
                className="ml-1 rounded border border-gray-200 bg-white px-2 py-1 text-xs"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
              >
                <option value="value_desc">값 내림차순</option>
                <option value="value_asc">값 오름차순</option>
                <option value="category_asc">카테고리</option>
              </select>
            </label>
          </div>
        )}
      </div>

      {/* Axis selector row */}
      {allCols.length >= 2 && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1 text-xs text-gray-600">
            {xLabel}
            <select
              className="rounded border border-gray-200 bg-white px-2 py-1 text-xs"
              value={effectiveXKey}
              onChange={(e) => setCustomXKey(e.target.value)}
            >
              {allCols.map((col) => (
                <option key={col} value={col}>
                  {col}{col === active?.xKey && !isCustom ? " (auto)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 text-xs text-gray-600">
            {yLabel}
            <select
              className="rounded border border-gray-200 bg-white px-2 py-1 text-xs"
              value={effectiveYKey}
              onChange={(e) => setCustomYKey(e.target.value)}
            >
              {numericCols.map((col) => (
                <option key={col} value={col}>
                  {col}{col === active?.yKey && !isCustom ? " (auto)" : ""}
                </option>
              ))}
            </select>
          </label>
          {isCustom && (
            <button
              onClick={() => { setCustomXKey(null); setCustomYKey(null); }}
              className="rounded border border-gray-200 px-2 py-0.5 text-xs text-gray-500 hover:bg-gray-100"
            >
              자동 추천으로 초기화
            </button>
          )}
        </div>
      )}

      <div className="h-80 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {selectedType === "line" ? (
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey={effectiveXKey} tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v) => formatNumber(v)} />
              <Legend />
              <Line
                type="monotone"
                dataKey={effectiveYKey}
                stroke={COLORS[0]}
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          ) : selectedType === "bar" ? (
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey={effectiveXKey} tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v) => formatNumber(v)} />
              <Legend />
              <Bar dataKey={effectiveYKey} fill={COLORS[0]} />
            </BarChart>
          ) : (
            <PieChart>
              <Pie
                data={chartData}
                dataKey={effectiveYKey}
                nameKey={effectiveXKey}
                cx="50%"
                cy="50%"
                outerRadius={110}
                label={({ name, percent }: { name: string; percent: number }) =>
                  `${name} ${(percent * 100).toFixed(0)}%`
                }
              >
                {chartData.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                formatter={(v, _name, props) => {
                  const pct = totalForPie > 0 ? ((Number(v) || 0) / totalForPie) * 100 : 0;
                  const label = props?.payload?.[effectiveXKey];
                  return [`${formatNumber(v)} (${pct.toFixed(1)}%)`, String(label ?? "")];
                }}
              />
              <Legend />
            </PieChart>
          )}
        </ResponsiveContainer>
      </div>

      {(selectedType === "bar" || selectedType === "pie") && (
        <div className="text-xs text-gray-500">
          최대 {MAX_CHART_ROWS}행 기준으로 렌더링되며, Top N 선택 시 나머지는 &ldquo;기타&rdquo;로 합쳐집니다.
        </div>
      )}
    </div>
  );
}
