export interface DateHint {
  /** SQL에서 사용할 FROM 날짜 표현식 */
  fromExpr: string;
  /** SQL에서 사용할 TO 날짜 표현식 */
  toExpr: string;
  /** 한글 설명 */
  description: string;
}

interface DatePattern {
  regex: RegExp;
  build: (match: RegExpExecArray, anchor: Date) => DateHint;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 0);
  return d;
}

function startOfWeekMonday(date: Date): Date {
  const d = startOfDay(date);
  const jsDay = d.getDay(); // Sunday=0
  const diff = jsDay === 0 ? -6 : 1 - jsDay;
  return addDays(d, diff);
}

function endOfWeekSunday(date: Date): Date {
  return endOfDay(addDays(startOfWeekMonday(date), 6));
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toSqlDateTimeLiteral(date: Date): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `'${y}-${m}-${d} ${hh}:${mm}:${ss}'`;
}

const patterns: DatePattern[] = [
  // 오늘
  {
    regex: /오늘/,
    build: (_m, anchor) => ({
      fromExpr: toSqlDateTimeLiteral(startOfDay(anchor)),
      toExpr: toSqlDateTimeLiteral(anchor),
      description: "오늘",
    }),
  },
  // 어제
  {
    regex: /어제/,
    build: (_m, anchor) => {
      const y = addDays(anchor, -1);
      return {
        fromExpr: toSqlDateTimeLiteral(startOfDay(y)),
        toExpr: toSqlDateTimeLiteral(endOfDay(y)),
        description: "어제",
      };
    },
  },
  // 최근/지난 N일
  {
    regex: /(?:최근|지난)\s*(\d+)\s*일/,
    build: (m, anchor) => ({
      fromExpr: toSqlDateTimeLiteral(startOfDay(addDays(anchor, -Number(m[1]) + 1))),
      toExpr: toSqlDateTimeLiteral(anchor),
      description: `최근 ${m[1]}일`,
    }),
  },
  // 최근/지난 N주
  {
    regex: /(?:최근|지난)\s*(\d+)\s*주/,
    build: (m, anchor) => ({
      fromExpr: toSqlDateTimeLiteral(startOfDay(addDays(anchor, -(Number(m[1]) * 7) + 1))),
      toExpr: toSqlDateTimeLiteral(anchor),
      description: `최근 ${m[1]}주`,
    }),
  },
  // 최근/지난 N개월
  {
    regex: /(?:최근|지난)\s*(\d+)\s*(?:개월|달)/,
    build: (m, anchor) => {
      const months = Number(m[1]);
      const from = new Date(anchor);
      from.setMonth(from.getMonth() - months);
      return {
        fromExpr: toSqlDateTimeLiteral(startOfDay(from)),
        toExpr: toSqlDateTimeLiteral(anchor),
        description: `최근 ${m[1]}개월`,
      };
    },
  },
  // 이번 달 / 이번달
  {
    regex: /이번\s*달/,
    build: (_m, anchor) => {
      const from = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      return {
        fromExpr: toSqlDateTimeLiteral(startOfDay(from)),
        toExpr: toSqlDateTimeLiteral(anchor),
        description: "이번 달",
      };
    },
  },
  // 지난 달 / 지난달
  {
    regex: /지난\s*달/,
    build: (_m, anchor) => {
      const from = new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1);
      const to = new Date(anchor.getFullYear(), anchor.getMonth(), 0);
      return {
        fromExpr: toSqlDateTimeLiteral(startOfDay(from)),
        toExpr: toSqlDateTimeLiteral(endOfDay(to)),
        description: "지난 달",
      };
    },
  },
  // 이번 주 / 이번주
  {
    regex: /이번\s*주/,
    build: (_m, anchor) => ({
      fromExpr: toSqlDateTimeLiteral(startOfWeekMonday(anchor)),
      toExpr: toSqlDateTimeLiteral(anchor),
      description: "이번 주",
    }),
  },
  // 지난 주 / 지난주
  {
    regex: /지난\s*주/,
    build: (_m, anchor) => {
      const thisWeekStart = startOfWeekMonday(anchor);
      const lastWeekStart = addDays(thisWeekStart, -7);
      const lastWeekEnd = addDays(thisWeekStart, -1);
      return {
        fromExpr: toSqlDateTimeLiteral(startOfDay(lastWeekStart)),
        toExpr: toSqlDateTimeLiteral(endOfDay(lastWeekEnd)),
        description: "지난 주",
      };
    },
  },
  // 올해
  {
    regex: /올\s*해/,
    build: (_m, anchor) => ({
      fromExpr: toSqlDateTimeLiteral(startOfDay(new Date(anchor.getFullYear(), 0, 1))),
      toExpr: toSqlDateTimeLiteral(anchor),
      description: "올해",
    }),
  },
  // 작년 / 지난해
  {
    regex: /(?:작년|지난\s*해)/,
    build: (_m, anchor) => {
      const y = anchor.getFullYear() - 1;
      return {
        fromExpr: toSqlDateTimeLiteral(startOfDay(new Date(y, 0, 1))),
        toExpr: toSqlDateTimeLiteral(endOfDay(new Date(y, 11, 31))),
        description: "작년",
      };
    },
  },
  // YYYY년 MM월
  {
    regex: /(\d{4})\s*년\s*(\d{1,2})\s*월/,
    build: (m, _anchor) => {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const from = new Date(y, mo - 1, 1);
      const to = new Date(y, mo, 0);
      return {
        fromExpr: toSqlDateTimeLiteral(startOfDay(from)),
        toExpr: toSqlDateTimeLiteral(endOfDay(to)),
        description: `${m[1]}년 ${m[2]}월`,
      };
    },
  },
];

/**
 * 질문에서 한글 날짜 표현을 감지하여 SQL 날짜 조건을 반환한다.
 * 첫 번째로 매칭되는 패턴을 사용한다.
 */
export function parseDateExpression(question: string): DateHint | null {
  const anchor = new Date();
  return parseDateExpressionWithAnchor(question, anchor);
}

export function parseDateExpressionWithAnchor(question: string, anchor: Date): DateHint | null {
  for (const p of patterns) {
    const match = p.regex.exec(question);
    if (match) return p.build(match, anchor);
  }
  return null;
}
