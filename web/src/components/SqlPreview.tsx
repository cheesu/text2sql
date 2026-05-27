"use client";

import type { QueryMeta } from "@/lib/api";

interface SqlPreviewProps {
  sql: string;
  onExecute: () => void;
  onCancel: () => void;
  isExecuting: boolean;
  meta?: QueryMeta | null;
}

function formatTokens(n?: number): string {
  if (n == null) return "-";
  return n.toLocaleString();
}

export default function SqlPreview({ sql, onExecute, onCancel, isExecuting, meta }: SqlPreviewProps) {
  const notes = meta?.domainNotes?.filter(Boolean) ?? [];
  const usage = meta?.llmUsage;
  const timings = meta?.timings;
  const totalTokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);

  return (
    <div className="w-full rounded-md border border-gray-200 bg-gray-50 p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-medium text-gray-700">생성된 SQL</h3>
        <div className="flex gap-2">
          <button
            onClick={onCancel}
            disabled={isExecuting}
            className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            취소
          </button>
          <button
            onClick={onExecute}
            disabled={isExecuting}
            className="rounded-md bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
          >
            {isExecuting ? "실행 중..." : "실행"}
          </button>
        </div>
      </div>

      <pre className="overflow-x-auto rounded bg-gray-900 p-3 text-sm text-green-400">
        <code>{sql}</code>
      </pre>

      {/* Domain notes / auto-corrections */}
      {notes.length > 0 && (
        <div className="mt-3 rounded-md border border-blue-100 bg-blue-50 px-3 py-2">
          <p className="mb-1 text-xs font-medium text-blue-700">해석 및 자동 보정</p>
          <ul className="space-y-0.5">
            {notes.map((note, i) => (
              <li key={i} className="text-xs text-blue-600">
                &bull; {note}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Token usage & timing */}
      {usage && totalTokens > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
          <span>Model: {usage.model ?? "-"}</span>
          <span>Input: {formatTokens(usage.inputTokens)} tokens</span>
          <span>Output: {formatTokens(usage.outputTokens)} tokens</span>
          <span>Total: {formatTokens(totalTokens)} tokens</span>
          {timings && <span>LLM: {timings.llmMs.toLocaleString()}ms</span>}
          {timings && <span>Total: {timings.totalMs.toLocaleString()}ms</span>}
        </div>
      )}
    </div>
  );
}
