# Text2SQL Server API 매뉴얼

외부 프론트엔드(별도 Next.js/Vite/React 앱 등)에서 `text2sql` 서버를 붙여 사용할 때 필요한 연결 방법과 API 스펙을 정리한 문서입니다.

- OpenAPI 계약 문서: `server/openapi.yaml`

## 1) 서버 기본 정보

- Base URL: `http://localhost:3001` (기본값, `PORT`로 변경 가능)
- Health Check: `GET /health`
- CORS: 서버에서 `origin: true`로 허용 중 (다른 프론트 도메인에서 직접 호출 가능)
- 응답 타입: `application/json`

---

## 2) 빠른 시작 (외부 프론트 연결)

### 2-1. 서버 실행

`server/.env.example`를 참고해 `server/.env`를 구성한 뒤 실행합니다.

필수에 가까운 핵심 값:

- DB 연결
  - `DB_HOST`
  - `DB_PORT`
  - `DB_USER`
  - `DB_PASSWORD`
  - `DB_NAME`
- LLM 연결(둘 중 하나)
  - Anthropic 사용 시:
    - `LLM_PROVIDER=anthropic`
    - `ANTHROPIC_API_KEY`
    - `ANTHROPIC_MODEL` (선택)
  - LiteLLM 사용 시:
    - `LLM_PROVIDER=litellm`
    - `LITELLM_BASE_URL`
    - `LITELLM_API_KEY`
    - `LITELLM_MODEL`

실행:

```bash
cd server
npm install
npm run dev
```

### 2-2. 외부 프론트에서 연결

프론트 환경변수 예시:

```env
NEXT_PUBLIC_API_URL=http://localhost:3001
```

JS/TS 호출 예시:

```ts
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

const res = await fetch(`${API_BASE}/health`);
const json = await res.json();
console.log(json); // { status: "ok", timestamp: "..." }
```

---

## 3) API 전체 목록

### 공통

- 에러 응답은 보통 `{ "error": "..." }` 형태
- 일부 검증 실패는 `{ "error": "...", "details": [...] }` 형태

### 3-1. `GET /health`

서버 상태 확인

성공 응답 예시:

```json
{
  "status": "ok",
  "timestamp": "2026-03-23T01:23:45.678Z"
}
```

---

### 3-2. `GET /api/schema/tables`

DB의 테이블 목록 + 관계(FK) 조회

성공 응답 예시:

```json
{
  "tables": [
    {
      "table_name": "patients",
      "table_type": "BASE TABLE",
      "table_rows": 1280,
      "table_comment": "환자 기본 정보"
    }
  ],
  "relations": [
    {
      "constraint_name": "fk_orders_patient_id",
      "table_name": "orders",
      "column_name": "patient_id",
      "referenced_table_name": "patients",
      "referenced_column_name": "id"
    }
  ]
}
```

실패 응답 예시 (`500`):

```json
{
  "error": "DB_NAME is not configured"
}
```

---

### 3-3. `GET /api/schema/tables/:name`

특정 테이블 컬럼 상세 조회

Path Param:

- `name`: 테이블명

성공 응답 예시:

```json
{
  "table": "patients",
  "columns": [
    {
      "column_name": "id",
      "ordinal_position": 1,
      "column_default": null,
      "is_nullable": "NO",
      "data_type": "bigint",
      "column_type": "bigint(20)",
      "column_key": "PRI",
      "extra": "auto_increment",
      "column_comment": "PK"
    }
  ]
}
```

테이블 없음 (`404`):

```json
{
  "error": "Table 'unknown_table' not found"
}
```

---

### 3-4. `GET /api/schema/enhanced`

테이블 목록에 설명/컬럼설명/예시질문을 추가한 확장 스키마 조회

성공 응답 예시:

```json
{
  "tables": [
    {
      "table_name": "patients",
      "table_type": "BASE TABLE",
      "table_rows": 1280,
      "table_comment": "환자 기본 정보",
      "description": "환자의 마스터 정보",
      "columnDescriptions": {
        "id": "환자 PK",
        "name": "환자명"
      },
      "examples": [
        {
          "label": "오늘 등록 환자 수",
          "question": "오늘 등록된 환자 수 보여줘"
        }
      ]
    }
  ],
  "relations": [
    {
      "constraint_name": "fk_orders_patient_id",
      "table_name": "orders",
      "column_name": "patient_id",
      "referenced_table_name": "patients",
      "referenced_column_name": "id"
    }
  ]
}
```

---

### 3-5. `GET /api/schema/suggestions`

도메인 사전(alias) 기반 자동완성 후보 조회

성공 응답 예시:

```json
{
  "suggestions": [
    {
      "text": "환자",
      "type": "table",
      "target": "patients"
    },
    {
      "text": "환자명",
      "type": "column",
      "target": "patients.name"
    }
  ]
}
```

---

### 3-6. `POST /api/query/generate`

자연어 질문을 SQL로 생성

요청 Body:

```json
{
  "question": "지난 7일 일자별 신규 환자 수 알려줘"
}
```

성공 응답 예시:

```json
{
  "sql": "SELECT DATE(created_at) AS day, COUNT(*) AS patient_count FROM patients WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 7 DAY) GROUP BY DATE(created_at) ORDER BY day LIMIT 200",
  "explanation": "최근 7일 동안 일자별 신규 환자 수를 집계합니다.",
  "meta": {
    "normalizedQuestion": "지난 7일 일자별 신규 환자 수",
    "domainNotes": [
      "patients 테이블 우선 사용"
    ],
    "llmUsage": {
      "model": "claude-sonnet-4-5-20250929",
      "inputTokens": 1500,
      "outputTokens": 180
    },
    "timings": {
      "totalMs": 620,
      "llmMs": 520,
      "schemaMs": 40,
      "postProcessMs": 60
    }
  }
}
```

검증 실패 (`400`):

```json
{
  "error": "question is required"
}
```

서버 실패 (`500`):

```json
{
  "error": "..."
}
```

---

### 3-7. `POST /api/query/execute`

SQL 안전 검증 후 실제 실행

요청 Body:

```json
{
  "sql": "SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status"
}
```

성공 응답 예시:

```json
{
  "sql": "SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status LIMIT 200",
  "rows": [
    { "status": "READY", "cnt": 40 },
    { "status": "DONE", "cnt": 120 }
  ],
  "metadata": {
    "rowCount": 2,
    "columns": [
      { "name": "status", "type": "varchar" },
      { "name": "cnt", "type": "int" }
    ]
  },
  "chartType": "pie",
  "chartConfig": {
    "category": "status",
    "value": "cnt"
  },
  "analysis": {
    "rowCount": 2,
    "columns": [
      { "name": "status", "type": "varchar" },
      { "name": "cnt", "type": "int" }
    ],
    "chartType": "pie",
    "chartConfig": {
      "category": "status",
      "value": "cnt"
    },
    "chartRecommendations": [
      {
        "type": "bar",
        "reason": "카테고리별 값을 비교하기에 적합합니다.",
        "config": {
          "category": "status",
          "value": "cnt"
        }
      }
    ],
    "chartReason": "카테고리 수가 적어서 파이 차트로 비율을 보기 좋습니다.",
    "notes": []
  },
  "timings": {
    "totalMs": 43,
    "safetyMs": 2,
    "dbMs": 22,
    "postProcessMs": 1
  }
}
```

안전 검증 실패 (`400`):

```json
{
  "error": "SQL validation failed",
  "details": [
    "Only SELECT queries are allowed"
  ]
}
```

실행 실패 (`500`):

```json
{
  "error": "...",
  "retryAvailable": true
}
```

---

### 3-8. `POST /api/query/retry`

실패한 SQL + DB 에러를 입력받아 SQL 재생성

요청 Body:

```json
{
  "question": "오늘 환자 수 보여줘",
  "originalSql": "SELECT COUNT(*) FROM patient",
  "dbError": "Table 'patient' doesn't exist",
  "suggestions": ["patients 테이블명을 사용하세요"]
}
```

성공 응답 예시:

```json
{
  "sql": "SELECT COUNT(*) AS patient_count FROM patients WHERE DATE(created_at) = CURDATE() LIMIT 200",
  "explanation": "존재하지 않는 테이블명을 실제 스키마에 맞게 보정했습니다.",
  "meta": {
    "llmUsage": {
      "model": "claude-sonnet-4-5-20250929",
      "inputTokens": 900,
      "outputTokens": 130
    },
    "timings": {
      "totalMs": 350,
      "llmMs": 310,
      "schemaMs": 20,
      "postProcessMs": 20
    }
  }
}
```

검증 실패 (`400`):

```json
{
  "error": "question, originalSql, dbError are required"
}
```

---

### 3-9. `GET /api/query/stats`

메모리 기준 최근 질의 타이밍 통계 조회

성공 응답 예시:

```json
{
  "stats": {
    "window": {
      "maxEvents": 200,
      "current": 12
    },
    "generate": {
      "count": 8,
      "totalMs": { "avg": 340.5, "p50": 300, "p95": 620 },
      "llmMs": { "avg": 280.2, "p50": 250, "p95": 550 },
      "safetyMs": { "avg": null, "p50": null, "p95": null },
      "dbMs": { "avg": null, "p50": null, "p95": null },
      "postProcessMs": { "avg": 12.1, "p50": 10, "p95": 25 }
    },
    "execute": {
      "count": 4,
      "totalMs": { "avg": 52.7, "p50": 41, "p95": 90 },
      "llmMs": { "avg": null, "p50": null, "p95": null },
      "safetyMs": { "avg": 2.2, "p50": 2, "p95": 4 },
      "dbMs": { "avg": 23.8, "p50": 20, "p95": 40 },
      "postProcessMs": { "avg": 1.3, "p50": 1, "p95": 3 }
    }
  },
  "recent": [
    {
      "at": "2026-03-23T01:20:00.000Z",
      "kind": "generate",
      "ok": true,
      "timings": {
        "totalMs": 410,
        "llmMs": 360,
        "postProcessMs": 10
      }
    }
  ]
}
```

---

### 3-10. `POST /api/query/run`

질문을 SQL로 생성하고, 옵션에 따라 바로 실행까지 한 번에 처리

요청 Body:

```json
{
  "question": "오늘 환자 수 보여줘",
  "autoExecute": true
}
```

- `autoExecute` 기본값은 `true`
- `true`: 생성 + 실행 결과 반환
- `false`: 생성 결과만 반환 (`executed: false`)

`autoExecute=true` 성공 응답 예시:

```json
{
  "executed": true,
  "sql": "SELECT COUNT(*) AS patient_count FROM patients WHERE DATE(created_at) = CURDATE() LIMIT 200",
  "explanation": "오늘 등록 기준 환자 수를 집계합니다.",
  "meta": {
    "llmUsage": {
      "model": "claude-sonnet-4-5-20250929",
      "inputTokens": 850,
      "outputTokens": 120
    }
  },
  "rows": [
    { "patient_count": 42 }
  ],
  "metadata": {
    "rowCount": 1,
    "columns": [
      { "name": "patient_count", "type": "int" }
    ]
  },
  "chartType": "table",
  "chartConfig": null,
  "analysis": {
    "rowCount": 1,
    "columns": [
      { "name": "patient_count", "type": "int" }
    ],
    "chartType": "table",
    "chartConfig": null,
    "chartRecommendations": [],
    "chartReason": null,
    "notes": []
  },
  "timings": {
    "totalMs": 190,
    "generateMs": 150,
    "safetyMs": 2,
    "dbMs": 16,
    "postProcessMs": 1
  }
}
```

`autoExecute=false` 성공 응답 예시:

```json
{
  "executed": false,
  "sql": "SELECT COUNT(*) AS patient_count FROM patients WHERE DATE(created_at) = CURDATE() LIMIT 200",
  "explanation": "오늘 등록 기준 환자 수를 집계합니다.",
  "meta": {
    "llmUsage": {
      "model": "claude-sonnet-4-5-20250929"
    }
  },
  "timings": {
    "totalMs": 150,
    "generateMs": 150
  }
}
```

검증 실패 (`400`) 예시:

```json
{
  "error": "SQL validation failed",
  "details": [
    "Only SELECT queries are allowed"
  ],
  "executed": false,
  "generatedSql": "..."
}
```

실패 (`500`) 응답 형태:

- 생성 단계 실패:  
  `{"error":"..."}`
- 실행 단계 실패(DB 오류 등):  
  `{"error":"...","retryAvailable":true,"executed":false,"generatedSql":"...","sql":"..."}`

---

## 4) SQL 안전 규칙 (클라이언트 필수 인지)

아래 규칙은 서버에서 강제됩니다.

- `/api/query/execute`
- `/api/query/run`에서 `autoExecute=true`인 경우

- 단일 `SELECT`만 허용
- 멀티 스테이트먼트 금지 (`;`로 여러 문장 불가)
- 금지 키워드 차단:
  - `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `GRANT`, `REVOKE`
- `LIMIT`이 없으면 자동으로 `LIMIT 200` 추가

권장 UX:

- 실행 전에 SQL 프리뷰를 보여주고 사용자가 확인 후 실행
- `400` + `details`를 그대로 사용자에게 안내

---

## 5) 외부 프론트 통합 권장 플로우 (AI 사용 기준)

1. 사용자 질문 입력
2. 아래 2가지 중 선택
   - 프리뷰 중심: `POST /api/query/generate` -> 확인 후 `POST /api/query/execute`
   - 원샷 실행: `POST /api/query/run` (`autoExecute=true`)
3. 실패 시:
   - 에러 문구 + 원본 질문 + 원본 SQL로 `POST /api/query/retry`
   - 재생성 SQL 재프리뷰 후 재실행

---

## 6) 프론트 샘플 코드 (TypeScript)

```ts
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export async function runQuestion(question: string) {
  const gen = await fetch(`${API_BASE}/api/query/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  if (!gen.ok) throw new Error("SQL 생성 실패");
  const generated = await gen.json();

  const exe = await fetch(`${API_BASE}/api/query/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sql: generated.sql }),
  });
  if (!exe.ok) {
    const errBody = await exe.json().catch(() => ({}));
    throw new Error(errBody.error ?? "쿼리 실행 실패");
  }

  return exe.json();
}
```

---

## 7) 운영 체크리스트

- 서버 실행 전 `.env` 확인 (`DB_*`, LLM 관련 키)
- 외부 프론트의 API URL 환경변수 확인
- 헬스체크: `GET /health`
- 스키마 호출: `GET /api/schema/tables`
- 생성/실행 기본 시나리오 점검:
  - `generate` 정상
  - `execute` 정상
  - 실패 시 `retry` 정상

---

## 8) 참고

- 이 문서는 현재 서버 구현(`server/src/index.ts`, `server/src/routes/*.ts`, `server/src/middleware/sqlSafety.ts`) 기준입니다.
- API 변경 시 이 문서를 함께 업데이트하세요.
