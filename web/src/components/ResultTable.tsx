"use client";

import { useState, useMemo } from "react";

interface ResultTableProps {
  columns: string[];
  rows: Record<string, unknown>[];
}

type SortDir = "asc" | "desc";

const COLUMN_LABELS: Record<string, string> = {
  analysis_group_id: "분석번호",
  analysis_id: "분석 ID",
  queue_position: "대기 순번",
  expected_minutes_per_analysis: "건당 예상 소요(분)",
  expected_start_after_minutes: "예상 시작까지(분)",
  expected_complete_after_minutes: "예상 완료까지(분)",
  expected_completed_at: "예상 완료 시각",
};

function stringifyUnknown(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return "";
}

function parseDateLike(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function formatCellValue(col: string, value: unknown): string {
  if (value == null) return "NULL";
  if (col.endsWith("_minutes") || col.includes("_after_minutes")) {
    const n = Number(value);
    if (Number.isFinite(n)) return `${n.toFixed(2)}분`;
  }
  if (col === "expected_completed_at") {
    const d = new Date(stringifyUnknown(value));
    if (!Number.isNaN(d.getTime())) return d.toLocaleString("ko-KR");
  }
  const parsed = parseDateLike(value);
  if (parsed) {
    const lowerCol = col.toLowerCase();
    const isDateBucket = lowerCol.includes("date") || col.includes("날짜") || col.includes("일자");
    return isDateBucket ? parsed.toLocaleDateString("ko-KR") : parsed.toLocaleString("ko-KR");
  }
  return stringifyUnknown(value);
}

function buildEtaSummary(rows: Record<string, unknown>[]): string[] {
  const hasEta = rows.some(
    (r) =>
      "analysis_group_id" in r &&
      "expected_complete_after_minutes" in r &&
      "expected_completed_at" in r,
  );
  if (!hasEta) return [];

  return rows.slice(0, 5).map((r) => {
    const groupId = r.analysis_group_id ?? "-";
    const minutes = Number(r.expected_complete_after_minutes);
    const completedAt = r.expected_completed_at ? formatCellValue("expected_completed_at", r.expected_completed_at) : "-";
    const minuteRaw = r.expected_complete_after_minutes ?? "-";
    let minuteText = `${minutes.toFixed(2)}분`;
    if (!Number.isFinite(minutes)) {
      minuteText = stringifyUnknown(minuteRaw);
    }
    const groupText = stringifyUnknown(groupId);
    return `${groupText}번 분석은 약 ${minuteText} 후 완료 예상 (${completedAt})`;
  });
}

function compareAsString(v: unknown): string {
  return stringifyUnknown(v);
}

function buildRowKey(row: Record<string, unknown>, columns: string[], idx: number): string {
  const primary = columns
    .slice(0, 3)
    .map((col) => compareAsString(row[col]))
    .join("|");
  return `${primary}|${idx}`;
}

export default function ResultTable({ columns, rows }: Readonly<ResultTableProps>) {
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir("asc");
    }
  };

  const sortedRows = useMemo(() => {
    if (!sortCol) return rows;
    return [...rows].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "number" && typeof bv === "number") {
        return sortDir === "asc" ? av - bv : bv - av;
      }
      const as = compareAsString(av);
      const bs = compareAsString(bv);
      return sortDir === "asc" ? as.localeCompare(bs) : bs.localeCompare(as);
    });
  }, [rows, sortCol, sortDir]);

  const etaSummaryLines = useMemo(() => buildEtaSummary(sortedRows), [sortedRows]);

  if (columns.length === 0) {
    return (
      <div className="w-full rounded-md border border-gray-200 p-8 text-center text-gray-500">
        결과가 없습니다.
      </div>
    );
  }

  return (
    <div className="w-full space-y-2">
      {etaSummaryLines.length > 0 && (
        <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          {etaSummaryLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-md border border-gray-200">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              {columns.map((col) => (
                <th
                  key={col}
                  onClick={() => handleSort(col)}
                  className="cursor-pointer select-none px-4 py-2 text-left font-medium text-gray-700 hover:bg-gray-100"
                >
                  {COLUMN_LABELS[col] ?? col}
                  {sortCol === col && (
                    <span className="ml-1">{sortDir === "asc" ? "\u25B2" : "\u25BC"}</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 bg-white">
            {sortedRows.map((row, i) => (
              <tr key={buildRowKey(row, columns, i)} className="hover:bg-gray-50">
                {columns.map((col) => (
                  <td key={col} className="whitespace-nowrap px-4 py-2 text-gray-600">
                    {formatCellValue(col, row[col])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="border-t border-gray-200 bg-gray-50 px-4 py-2 text-xs text-gray-500">
          {rows.length}건
        </div>
      </div>
    </div>
  );
}
