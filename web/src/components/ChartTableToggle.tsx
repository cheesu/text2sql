"use client";

import { useState } from "react";
import ResultTable from "./ResultTable";
import ResultChart from "./ResultChart";
import { downloadCsv } from "@/lib/csvExport";

interface ChartTableToggleProps {
  columns: string[];
  rows: Record<string, unknown>[];
  analysis?: unknown;
}

type ViewMode = "table" | "chart";

export default function ChartTableToggle({ columns, rows, analysis }: Readonly<ChartTableToggleProps>) {
  const [mode, setMode] = useState<ViewMode>("table");

  return (
    <div className="w-full space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 rounded-md border border-gray-200 p-0.5">
          <button
            onClick={() => setMode("table")}
            className={`rounded px-3 py-1 text-sm ${
              mode === "table"
                ? "bg-blue-600 text-white"
                : "text-gray-600 hover:bg-gray-100"
            }`}
          >
            표
          </button>
          <button
            onClick={() => setMode("chart")}
            className={`rounded px-3 py-1 text-sm ${
              mode === "chart"
                ? "bg-blue-600 text-white"
                : "text-gray-600 hover:bg-gray-100"
            }`}
          >
            차트
          </button>
        </div>
        <button
          onClick={() => downloadCsv(columns, rows)}
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
        >
          CSV 내보내기
        </button>
      </div>

      {mode === "table" ? (
        <ResultTable columns={columns} rows={rows} />
      ) : (
        <ResultChart columns={columns} rows={rows} analysis={analysis} />
      )}
    </div>
  );
}
