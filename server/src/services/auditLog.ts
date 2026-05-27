import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { QueryEvent } from "./queryStats.js";

const LOG_PATH = path.resolve(process.cwd(), "logs", "query-audit.jsonl");

export async function writeAudit(event: QueryEvent): Promise<void> {
  try {
    await mkdir(path.dirname(LOG_PATH), { recursive: true });
    await appendFile(LOG_PATH, `${JSON.stringify(event)}\n`, "utf-8");
  } catch {
    // 로그 실패가 서버 동작을 막아서는 안 됨
  }
}

export async function readRecentAudit(limit = 50): Promise<QueryEvent[]> {
  try {
    const text = await readFile(LOG_PATH, "utf-8");
    return text
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as QueryEvent)
      .slice(-limit)
      .reverse();
  } catch {
    return [];
  }
}
