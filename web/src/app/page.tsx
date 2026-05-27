"use client";

import { useState, useRef } from "react";
import QueryInput from "@/components/QueryInput";
import SqlPreview from "@/components/SqlPreview";
import ChartTableToggle from "@/components/ChartTableToggle";
import QueryHistory, { addHistoryEntry } from "@/components/QueryHistory";
import QueryTemplates from "@/components/QueryTemplates";
import SchemaBrowser from "@/components/SchemaBrowser";
import { generateQuery, executeQuery, retryQuery, runQuery, type QueryMeta } from "@/lib/api";

interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  analysis?: unknown;
  timings?: unknown;
}

export default function Home() {
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRunningDirect, setIsRunningDirect] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [currentQuestion, setCurrentQuestion] = useState("");
  const [sql, setSql] = useState<string | null>(null);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryAvailable, setRetryAvailable] = useState(false);
  const [lastFailedSql, setLastFailedSql] = useState<string | null>(null);
  const [lastDbError, setLastDbError] = useState<string | null>(null);
  const [queryMeta, setQueryMeta] = useState<QueryMeta | null>(null);
  const historyKey = useRef(0);

  const handleGenerate = async (question: string) => {
    setError(null);
    setResult(null);
    setSql(null);
    setRetryAvailable(false);
    setLastFailedSql(null);
    setLastDbError(null);
    setQueryMeta(null);
    setCurrentQuestion(question);
    setIsGenerating(true);
    try {
      const res = await generateQuery(question);
      setSql(res.sql);
      setQueryMeta(res.meta ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "SQL 생성에 실패했습니다.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExecute = async () => {
    if (!sql) return;
    setError(null);
    setRetryAvailable(false);
    setIsExecuting(true);
    try {
      const res = await executeQuery(sql);
      setResult(res);
      setLastFailedSql(null);
      setLastDbError(null);
      addHistoryEntry(currentQuestion, sql);
      historyKey.current += 1;
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : "쿼리 실행에 실패했습니다.";
      setError(errorMsg);
      setLastFailedSql(sql);
      setLastDbError(errorMsg);
      setRetryAvailable(true);
    } finally {
      setIsExecuting(false);
    }
  };

  const handleRunDirect = async (question: string) => {
    setError(null);
    setResult(null);
    setSql(null);
    setRetryAvailable(false);
    setLastFailedSql(null);
    setLastDbError(null);
    setQueryMeta(null);
    setCurrentQuestion(question);
    setIsRunningDirect(true);

    try {
      const res = await runQuery(question, true);
      setSql(res.sql);
      setQueryMeta(res.meta ?? null);

      if (res.executed) {
        setResult({
          columns: res.columns,
          rows: res.rows,
          analysis: res.analysis,
          timings: res.timings,
        });
        addHistoryEntry(question, res.sql);
        historyKey.current += 1;
      }
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : "바로 실행에 실패했습니다.";
      setError(errorMsg);
      setLastFailedSql(null);
      setLastDbError(errorMsg);
      setRetryAvailable(false);
    } finally {
      setIsRunningDirect(false);
    }
  };

  const handleRetry = async () => {
    if (!currentQuestion || !lastFailedSql || !lastDbError) return;
    setIsRetrying(true);
    setError(null);
    setRetryAvailable(false);
    try {
      const res = await retryQuery(currentQuestion, lastFailedSql, lastDbError);
      setSql(res.sql);
      setQueryMeta(res.meta ?? null);
      setResult(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "SQL 자동 수정에 실패했습니다.");
    } finally {
      setIsRetrying(false);
    }
  };

  const handleCancel = () => {
    setSql(null);
    setError(null);
    setRetryAvailable(false);
  };

  const handleHistoryRerun = (_question: string, historySql: string) => {
    setError(null);
    setResult(null);
    setRetryAvailable(false);
    setQueryMeta(null);
    setSql(historySql);
    setCurrentQuestion(_question);
  };

  const handleTemplateSelect = (question: string) => {
    handleGenerate(question);
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 p-8">
      <h1 className="text-2xl font-bold">Text2SQL</h1>

      <QueryInput
        onSubmit={handleGenerate}
        onRunDirect={handleRunDirect}
        isLoading={isGenerating || isRunningDirect}
        isRunningDirect={isRunningDirect}
      />

      <div className="flex gap-4">
        <QueryHistory key={`h-${historyKey.current}`} onRerun={handleHistoryRerun} />
        <QueryTemplates onSelect={handleTemplateSelect} currentQuestion={currentQuestion} />
        <SchemaBrowser onSelectQuestion={handleGenerate} />
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p>{error}</p>
          {retryAvailable && (
            <button
              onClick={handleRetry}
              disabled={isRetrying}
              className="mt-2 rounded-md bg-orange-500 px-3 py-1 text-xs font-medium text-white hover:bg-orange-600 disabled:opacity-50"
            >
              {isRetrying ? "자동 수정 중..." : "SQL 자동 수정"}
            </button>
          )}
        </div>
      )}

      {sql && !result && (
        <SqlPreview
          sql={sql}
          onExecute={handleExecute}
          onCancel={handleCancel}
          isExecuting={isExecuting}
          meta={queryMeta}
        />
      )}

      {result && (
        <ChartTableToggle columns={result.columns} rows={result.rows} analysis={result.analysis} />
      )}
    </main>
  );
}
