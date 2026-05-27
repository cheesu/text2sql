import type { FastifyInstance } from "fastify";
import { performance } from "node:perf_hooks";
import { validateSQL } from "../middleware/sqlSafety.js";
import { generateSQL, regenerateFromError } from "../services/queryGenerator.js";
import { analyzeResult, type ColumnMeta } from "../services/queryAnalyzer.js";
import { query } from "../db/connection.js";
import { recordQueryEvent, getTimingStats, getRecentEvents } from "../services/queryStats.js";

interface GenerateBody {
  question: string;
}

interface ExecuteBody {
  sql: string;
}

interface RetryBody {
  question: string;
  originalSql: string;
  dbError: string;
  suggestions: string[];
}

interface RunBody {
  question: string;
  autoExecute?: boolean;
}

export async function queryRoutes(app: FastifyInstance) {
  // GET /api/query/stats - Basic timing stats (in-memory window)
  app.get("/api/query/stats", async () => {
    return {
      stats: getTimingStats(),
      recent: getRecentEvents(30),
    };
  });

  // POST /api/query/generate - Generate SQL from natural language
  app.post<{ Body: GenerateBody }>(
    "/api/query/generate",
    async (request, reply) => {
      const { question } = request.body ?? {};

      if (!question || typeof question !== "string" || question.trim() === "") {
        return reply.status(400).send({ error: "question is required" });
      }

      try {
        const t0 = performance.now();
        const anchorTime = new Date();
        const result = await generateSQL(question.trim(), { anchorTime });
        const totalMs = Math.round(performance.now() - t0);

        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "generate",
          ok: true,
          question: question.trim(),
          sql: result.sql,
          timings: {
            totalMs,
            llmMs: result.meta?.timings?.llmMs,
            postProcessMs: result.meta?.timings?.postProcessMs,
          },
          llmUsage: result.meta?.llmUsage,
        });

        return {
          sql: result.sql,
          explanation: result.explanation,
          meta: result.meta,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        const safeMessage = message.replace(
          /(?:password|pwd|secret|key|api.?key)\s*[=:]\s*\S+/gi,
          "[MASKED]",
        );
        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "generate",
          ok: false,
          question: question.trim(),
          timings: { totalMs: 0 },
          error: safeMessage,
        });
        return reply.status(500).send({ error: safeMessage });
      }
    },
  );

  // POST /api/query/run - Generate and (optionally) execute in one call
  app.post<{ Body: RunBody }>(
    "/api/query/run",
    async (request, reply) => {
      const { question, autoExecute = true } = request.body ?? {};

      if (!question || typeof question !== "string" || question.trim() === "") {
        return reply.status(400).send({ error: "question is required" });
      }

      const flowStart = performance.now();
      const normalizedQuestion = question.trim();

      let generated: Awaited<ReturnType<typeof generateSQL>>;
      let generateMs = 0;
      try {
        const anchorTime = new Date();
        const genStart = performance.now();
        generated = await generateSQL(normalizedQuestion, { anchorTime });
        generateMs = Math.round(performance.now() - genStart);

        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "generate",
          ok: true,
          question: normalizedQuestion,
          sql: generated.sql,
          timings: {
            totalMs: generateMs,
            llmMs: generated.meta?.timings?.llmMs,
            postProcessMs: generated.meta?.timings?.postProcessMs,
          },
          llmUsage: generated.meta?.llmUsage,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        const safeMessage = message.replace(
          /(?:password|pwd|secret|key|api.?key)\s*[=:]\s*\S+/gi,
          "[MASKED]",
        );
        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "generate",
          ok: false,
          question: normalizedQuestion,
          timings: { totalMs: 0 },
          error: safeMessage,
        });
        return reply.status(500).send({ error: safeMessage });
      }

      if (!autoExecute) {
        return {
          executed: false,
          sql: generated.sql,
          explanation: generated.explanation,
          meta: generated.meta,
          timings: {
            totalMs: Math.round(performance.now() - flowStart),
            generateMs,
          },
        };
      }

      const safetyStart = performance.now();
      const validation = validateSQL(generated.sql);
      const safetyMs = Math.round(performance.now() - safetyStart);
      if (!validation.valid) {
        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "execute",
          ok: false,
          sql: generated.sql,
          timings: { totalMs: Math.round(performance.now() - flowStart), safetyMs },
          error: validation.errors.join(", "),
        });
        return reply.status(400).send({
          error: "SQL validation failed",
          details: validation.errors,
          executed: false,
          generatedSql: generated.sql,
        });
      }

      try {
        const dbStart = performance.now();
        const rows = await query<Record<string, unknown>>(validation.sanitizedSql);
        const dbMs = Math.round(performance.now() - dbStart);

        const columnMeta: ColumnMeta[] =
          rows.length > 0
            ? Object.keys(rows[0]).map((name) => ({
                name,
                type: typeof rows[0][name] === "number"
                  ? "int"
                  : rows[0][name] instanceof Date
                    ? "datetime"
                    : "varchar",
              }))
            : [];

        const postStart = performance.now();
        const analysis = analyzeResult(rows, columnMeta);
        const postProcessMs = Math.round(performance.now() - postStart);
        const totalMs = Math.round(performance.now() - flowStart);

        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "execute",
          ok: true,
          sql: validation.sanitizedSql,
          timings: {
            totalMs,
            safetyMs,
            dbMs,
            postProcessMs,
          },
        });

        return {
          executed: true,
          sql: validation.sanitizedSql,
          explanation: generated.explanation,
          meta: generated.meta,
          rows,
          metadata: {
            rowCount: analysis.rowCount,
            columns: analysis.columns,
          },
          chartType: analysis.chartType,
          chartConfig: analysis.chartConfig,
          analysis,
          timings: {
            totalMs,
            generateMs,
            safetyMs,
            dbMs,
            postProcessMs,
          },
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        const safeMessage = message
          .replace(/\(conn:\d+,\s*/g, "(")
          .replace(/(?:password|pwd|secret|key|api.?key)\s*[=:]\s*\S+/gi, "[MASKED]")
          .replace(/\bsql:\s*.+$/i, "")
          .trim();

        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "execute",
          ok: false,
          sql: validation.sanitizedSql,
          timings: { totalMs: Math.round(performance.now() - flowStart), safetyMs },
          error: safeMessage,
        });

        return reply.status(500).send({
          error: safeMessage,
          retryAvailable: true,
          executed: false,
          generatedSql: generated.sql,
          sql: validation.sanitizedSql,
        });
      }
    },
  );

  // POST /api/query/execute - Validate and execute SQL
  app.post<{ Body: ExecuteBody }>(
    "/api/query/execute",
    async (request, reply) => {
      const { sql: rawSql } = request.body ?? {};

      if (!rawSql || typeof rawSql !== "string" || rawSql.trim() === "") {
        return reply.status(400).send({ error: "sql is required" });
      }

      // Safety validation
      const t0 = performance.now();
      const safetyStart = performance.now();
      const validation = validateSQL(rawSql);
      const safetyMs = Math.round(performance.now() - safetyStart);
      if (!validation.valid) {
        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "execute",
          ok: false,
          sql: rawSql.trim(),
          timings: { totalMs: Math.round(performance.now() - t0), safetyMs },
          error: validation.errors.join(", "),
        });
        return reply.status(400).send({
          error: "SQL validation failed",
          details: validation.errors,
        });
      }

      try {
        const dbStart = performance.now();
        const rows = await query<Record<string, unknown>>(validation.sanitizedSql);
        const dbMs = Math.round(performance.now() - dbStart);

        // Extract column metadata from the first row
        const columnMeta: ColumnMeta[] =
          rows.length > 0
            ? Object.keys(rows[0]).map((name) => ({
                name,
                type: typeof rows[0][name] === "number"
                  ? "int"
                  : rows[0][name] instanceof Date
                    ? "datetime"
                    : "varchar",
              }))
            : [];

        const postStart = performance.now();
        const analysis = analyzeResult(rows, columnMeta);
        const postProcessMs = Math.round(performance.now() - postStart);

        const totalMs = Math.round(performance.now() - t0);
        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "execute",
          ok: true,
          sql: validation.sanitizedSql,
          timings: { totalMs, safetyMs, dbMs, postProcessMs },
        });

        return {
          sql: validation.sanitizedSql,
          rows,
          metadata: {
            rowCount: analysis.rowCount,
            columns: analysis.columns,
          },
          chartType: analysis.chartType, // backward compatible
          chartConfig: analysis.chartConfig, // backward compatible
          analysis,
          timings: { totalMs, safetyMs, dbMs, postProcessMs },
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        // Mask sensitive info: connection details, credentials, SQL dump
        const safeMessage = message
          .replace(/\(conn:\d+,\s*/g, "(")
          .replace(/(?:password|pwd|secret|key|api.?key)\s*[=:]\s*\S+/gi, "[MASKED]")
          .replace(/\bsql:\s*.+$/i, "")
          .trim();
        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "execute",
          ok: false,
          sql: validation.sanitizedSql,
          timings: { totalMs: Math.round(performance.now() - t0), safetyMs },
          error: safeMessage,
        });
        return reply.status(500).send({
          error: safeMessage,
          retryAvailable: true,
        });
      }
    },
  );

  // POST /api/query/retry - Retry failed SQL with DB error feedback
  app.post<{ Body: RetryBody }>(
    "/api/query/retry",
    async (request, reply) => {
      const { question, originalSql, dbError, suggestions } = request.body ?? {};

      if (!question || !originalSql || !dbError) {
        return reply.status(400).send({ error: "question, originalSql, dbError are required" });
      }

      try {
        const t0 = performance.now();
        const anchorTime = new Date();
        const result = await regenerateFromError(
          question.trim(),
          originalSql,
          dbError,
          suggestions ?? [],
          { anchorTime },
        );
        const totalMs = Math.round(performance.now() - t0);

        recordQueryEvent({
          at: new Date().toISOString(),
          kind: "generate",
          ok: true,
          question: `[retry] ${question.trim()}`,
          sql: result.sql,
          timings: {
            totalMs,
            llmMs: result.meta?.timings?.llmMs,
          },
          llmUsage: result.meta?.llmUsage,
        });

        return {
          sql: result.sql,
          explanation: result.explanation,
          meta: result.meta,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        const safeMessage = message.replace(
          /(?:password|pwd|secret|key|api.?key)\s*[=:]\s*\S+/gi,
          "[MASKED]",
        );
        return reply.status(500).send({ error: safeMessage });
      }
    },
  );
}
