import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

interface TableDesc {
  description: string;
  columns: Record<string, string>;
}

type TableDescriptions = Record<string, TableDesc>;

let cached: TableDescriptions | null = null;

export function loadTableDescriptions(): TableDescriptions {
  if (cached) return cached;
  const filePath = resolve(__dirname, "../data/table-descriptions.json");
  cached = JSON.parse(readFileSync(filePath, "utf-8")) as TableDescriptions;
  return cached;
}

export function getTableDescription(tableName: string): string | undefined {
  return loadTableDescriptions()[tableName]?.description;
}

export function getColumnDescription(tableName: string, columnName: string): string | undefined {
  return loadTableDescriptions()[tableName]?.columns?.[columnName];
}
