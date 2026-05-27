import type { FastifyInstance } from "fastify";
import { getTableList, getTableDetail, getRelations } from "../db/schema.js";
import { loadTableDescriptions } from "../services/tableDescriptions.js";
import { loadDictionary } from "../services/domainDictionary.js";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadExampleQueries(): Record<string, { label: string; question: string }[]> {
  try {
    const filePath = resolve(__dirname, "../data/example-queries.json");
    return JSON.parse(readFileSync(filePath, "utf-8"));
  } catch {
    return {};
  }
}

export async function schemaRoutes(app: FastifyInstance) {
  app.get("/api/schema/tables", async (_request, reply) => {
    try {
      const tables = await getTableList();
      const relations = await getRelations();
      return { tables, relations };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return reply.status(500).send({ error: message });
    }
  });

  app.get<{ Params: { name: string } }>(
    "/api/schema/tables/:name",
    async (request, reply) => {
      try {
        const { name } = request.params;
        const columns = await getTableDetail(name);
        if (columns.length === 0) {
          return reply.status(404).send({ error: `Table '${name}' not found` });
        }
        return { table: name, columns };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        return reply.status(500).send({ error: message });
      }
    },
  );

  // GET /api/schema/enhanced - Tables with descriptions and example queries
  app.get("/api/schema/enhanced", async (_request, reply) => {
    try {
      const tables = await getTableList();
      const relations = await getRelations();
      const descriptions = loadTableDescriptions();
      const exampleQueries = loadExampleQueries();

      const enhanced = tables.map((t) => ({
        ...t,
        description: descriptions[t.table_name]?.description ?? t.table_comment ?? "",
        columnDescriptions: descriptions[t.table_name]?.columns ?? {},
        examples: exampleQueries[t.table_name] ?? [],
      }));

      return { tables: enhanced, relations };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return reply.status(500).send({ error: message });
    }
  });

  // GET /api/schema/suggestions - Domain dictionary aliases for autocomplete
  app.get("/api/schema/suggestions", async () => {
    const dict = loadDictionary();
    const suggestions: { text: string; type: string; target: string }[] = [];

    for (const [alias, table] of Object.entries(dict.tableAlias)) {
      suggestions.push({ text: alias, type: "table", target: table });
    }

    for (const [alias, ref] of Object.entries(dict.columnAlias)) {
      suggestions.push({ text: alias, type: "column", target: ref });
    }

    return { suggestions };
  });
}
