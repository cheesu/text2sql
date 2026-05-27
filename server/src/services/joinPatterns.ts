import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface JoinPattern {
  id: string;
  triggers: string[];
  tables: string[];
  joins: string[];
  description: string;
}

let cached: JoinPattern[] | null = null;

function load(): JoinPattern[] {
  if (cached) return cached;
  const filePath = resolve(__dirname, "../data/join-patterns.json");
  cached = JSON.parse(readFileSync(filePath, "utf-8")) as JoinPattern[];
  return cached;
}

/**
 * 질문 키워드로 매칭되는 JOIN 패턴들을 반환한다.
 */
export function matchJoinPatterns(question: string): JoinPattern[] {
  const q = question.toLowerCase();
  const patterns = load();
  const matched: JoinPattern[] = [];

  for (const pattern of patterns) {
    const hit = pattern.triggers.some((trigger) => q.includes(trigger.toLowerCase()));
    if (hit) matched.push(pattern);
  }

  return matched;
}

/**
 * 매칭된 패턴들에서 필요한 테이블 이름의 합집합을 반환한다.
 */
export function getRequiredTables(patterns: JoinPattern[]): string[] {
  const tables = new Set<string>();
  for (const p of patterns) {
    for (const t of p.tables) tables.add(t);
  }
  return [...tables];
}

/**
 * 매칭된 JOIN 패턴을 LLM 프롬프트 텍스트로 빌드한다.
 */
export function buildJoinPromptSection(patterns: JoinPattern[]): string {
  if (patterns.length === 0) return "";

  const lines: string[] = [];
  lines.push("## JOIN 가이드 (Pre-defined JOIN Patterns)");
  lines.push("아래 JOIN 경로를 정확히 따라 사용하세요. 임의로 JOIN 조건을 추측하지 마세요.\n");

  for (const p of patterns) {
    lines.push(`### ${p.description}`);
    for (const j of p.joins) {
      lines.push(`  - JOIN ON ${j}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
