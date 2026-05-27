import type { LlmUsageMeta } from "./llmClient.js";
import { writeAudit } from "./auditLog.js";

export interface QueryTimings {
  totalMs: number;
  llmMs?: number;
  safetyMs?: number;
  dbMs?: number;
  postProcessMs?: number;
}

export interface QueryEvent {
  at: string; // ISO
  kind: "generate" | "execute";
  ok: boolean;
  question?: string;
  sql?: string;
  timings: QueryTimings;
  llmUsage?: LlmUsageMeta;
  error?: string;
}

const MAX_EVENTS = 200;
const events: QueryEvent[] = [];

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

function avg(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

export function recordQueryEvent(e: QueryEvent) {
  events.push(e);
  if (events.length > MAX_EVENTS) {
    events.splice(0, events.length - MAX_EVENTS);
  }
  void writeAudit(e);
}

export function getRecentEvents(limit = 50): QueryEvent[] {
  const n = Math.max(0, Math.min(limit, MAX_EVENTS));
  return events.slice(-n).reverse();
}

export function getTimingStats() {
  const gen = events.filter((e) => e.kind === "generate" && e.ok);
  const exe = events.filter((e) => e.kind === "execute" && e.ok);

  const bucket = (arr: QueryEvent[]) => {
    const total = arr.map((e) => e.timings.totalMs);
    const llm = arr.map((e) => e.timings.llmMs ?? NaN).filter((v) => Number.isFinite(v));
    const safety = arr.map((e) => e.timings.safetyMs ?? NaN).filter((v) => Number.isFinite(v));
    const db = arr.map((e) => e.timings.dbMs ?? NaN).filter((v) => Number.isFinite(v));
    const post = arr.map((e) => e.timings.postProcessMs ?? NaN).filter((v) => Number.isFinite(v));

    return {
      count: arr.length,
      totalMs: {
        avg: avg(total),
        p50: percentile(total, 50),
        p95: percentile(total, 95),
      },
      llmMs: {
        avg: avg(llm),
        p50: percentile(llm, 50),
        p95: percentile(llm, 95),
      },
      safetyMs: {
        avg: avg(safety),
        p50: percentile(safety, 50),
        p95: percentile(safety, 95),
      },
      dbMs: {
        avg: avg(db),
        p50: percentile(db, 50),
        p95: percentile(db, 95),
      },
      postProcessMs: {
        avg: avg(post),
        p50: percentile(post, 50),
        p95: percentile(post, 95),
      },
    };
  };

  return {
    window: { maxEvents: MAX_EVENTS, current: events.length },
    generate: bucket(gen),
    execute: bucket(exe),
  };
}

