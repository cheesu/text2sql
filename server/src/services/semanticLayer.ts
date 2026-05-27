import { parseDateExpressionWithAnchor, type DateHint } from "./dateParser.js";

export type AnalysisIdKind = "group" | "run";

export interface DomainHints {
  analysisNumber?: number;
  analysisIdKind?: AnalysisIdKind;
  dateHint?: DateHint;
  analysisDurationIntent?: "default" | "processing";
  notes: string[];
}

const ANALYSIS_GROUP_PATTERNS: RegExp[] = [
  /(\d+)\s*번\s*분석/i,
  /분석\s*번호\s*[:=]?\s*(\d+)/i,
  /analysis\s*(?:group)?\s*id\s*[:=]?\s*(\d+)/i,
];

const ANALYSIS_RUN_PATTERNS: RegExp[] = [
  /analysis[_\s-]?id\s*[:=]?\s*(\d+)/i,
  /분석\s*id\s*[:=]?\s*(\d+)/i,
];

export function extractDomainHints(question: string, anchorTime: Date = new Date()): DomainHints {
  const q = question ?? "";
  const notes: string[] = [];

  let analysisNumber: number | undefined;
  let analysisIdKind: AnalysisIdKind | undefined;
  let analysisDurationIntent: "default" | "processing" | undefined;

  for (const re of ANALYSIS_RUN_PATTERNS) {
    const m = q.match(re);
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) {
        notes.push("질문에 analysis_id(개별 실행/레코드)로 보이는 표현이 있습니다.");
        analysisNumber = n;
        analysisIdKind = "run";
        break;
      }
    }
  }

  if (analysisIdKind === undefined) {
    for (const re of ANALYSIS_GROUP_PATTERNS) {
      const m = q.match(re);
      if (m?.[1]) {
        const n = Number(m[1]);
        if (Number.isFinite(n)) {
          notes.push("질문에 '분석 N번/분석번호' 표현이 있어 analysis_group_id로 해석합니다.");
          analysisNumber = n;
          analysisIdKind = "group";
          break;
        }
      }
    }
  }

  // 날짜 표현 파싱
  const dateHint = parseDateExpressionWithAnchor(q, anchorTime) ?? undefined;
  if (dateHint) {
    notes.push(`날짜 표현 감지: "${dateHint.description}"`);
  }

  const asksDuration = /(분석|analysis)/i.test(q) &&
    /(소요|걸리|시간|minute|min\b|duration|몇\s*분|[0-9]+\s*분)/i.test(q);
  if (asksDuration) {
    const asksProcessing = /(처리시간|실행시간|러닝타임|가동시간|started_at)/i.test(q);
    analysisDurationIntent = asksProcessing ? "processing" : "default";
    if (analysisDurationIntent === "processing") {
      notes.push("질문이 처리시간 성격으로 보여 started_at~completed_at 기준을 우선 고려합니다.");
    } else {
      notes.push("질문이 분석 소요시간 성격으로 보여 requested_at~completed_at 기준을 우선 고려합니다.");
    }
  }

  return { analysisNumber, analysisIdKind, dateHint, analysisDurationIntent, notes };
}

export function buildDomainSemanticsText(hints: DomainHints): string {
  const lines: string[] = [];
  lines.push("## Domain Semantics (Critical)");
  lines.push('- 사용자가 말하는 "분석번호", "N번 분석"은 기본적으로 `analysis_group_id`를 의미합니다.');
  lines.push("- `analysis_id`는 개별 실행/레코드 식별자일 수 있으므로, 사용자가 명시적으로 analysis_id를 말한 경우에만 사용합니다.");
  lines.push("- 분석 소요시간/완료까지 시간의 기본 정의는 `requested_at -> completed_at` 입니다.");
  lines.push("- `started_at -> completed_at`은 실제 처리시간(실행시간)을 물을 때에만 사용합니다.");
  lines.push("- 날짜별/일자별 집계는 UTC 저장값을 KST(UTC+9)로 변환한 뒤 날짜 버킷을 나눕니다. 예: `DATE(CONVERT_TZ(col, '+00:00', '+09:00'))`");
  if (hints.analysisIdKind === "group" && typeof hints.analysisNumber === "number") {
    lines.push(`- 이 질문에서 "분석 ${hints.analysisNumber}번"은 \`analysis_group_id = ${hints.analysisNumber}\` 필터를 의미합니다.`);
  }
  if (hints.analysisIdKind === "run" && typeof hints.analysisNumber === "number") {
    lines.push(`- 이 질문에서 analysis_id는 \`analysis_id = ${hints.analysisNumber}\` 필터를 의미합니다.`);
  }
  if (hints.analysisDurationIntent === "default") {
    lines.push("- 이 질문의 소요시간 계산은 `TIMESTAMPDIFF(MINUTE, requested_at, completed_at)`를 우선 사용합니다.");
  }
  if (hints.analysisDurationIntent === "processing") {
    lines.push("- 이 질문의 처리시간 계산은 `TIMESTAMPDIFF(MINUTE, started_at, completed_at)`를 우선 사용합니다.");
  }

  // 날짜 힌트
  if (hints.dateHint) {
    const d = hints.dateHint;
    lines.push("");
    lines.push("## 날짜 조건 (Date Filter)");
    lines.push(`- 이 질문의 날짜 범위: ${d.description}`);
    lines.push(`- WHERE 조건에 사용할 표현: \`날짜컬럼 >= ${d.fromExpr} AND 날짜컬럼 <= ${d.toExpr}\``);
    lines.push("- 날짜 컬럼은 문맥에 맞는 것을 선택하세요 (created_at, requested_at, completed_at, study_date_time 등)");
  }

  return lines.join("\n");
}
