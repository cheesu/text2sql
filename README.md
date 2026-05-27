# text2sql

로컬 MariaDB를 대상으로 자연어 질문을 SQL로 변환하고, 실행 결과를 표와 차트로 확인하는 개발용 DB Copilot입니다.

구성은 `server`(Fastify + TypeScript) + `web`(Next.js + TypeScript)이며, LLM은 Anthropic API 또는 LiteLLM 프록시를 사용합니다.

---

## 구성

```
text2sql/
├── server/   API 서버 (기본 포트 3001)
└── web/      UI 서버 (기본 포트 3002)
```

---

## 요구 사항

- Node.js 20+
- MariaDB 접근 가능한 개발 DB
- Anthropic API 키 또는 LiteLLM 프록시

---

## 설치 및 실행

### 1) 서버

```bash
cd server
cp .env.example .env
# .env 파일 편집 (DB 접속 정보, API 키 입력)
npm install
npm run dev
```

`.env`에서 최소 아래 항목은 채워야 합니다.

- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
- LLM 사용 방식에 따라:
  - `LLM_PROVIDER=anthropic` + `ANTHROPIC_API_KEY`
  - 또는 `LLM_PROVIDER=litellm` + `LITELLM_BASE_URL`, `LITELLM_API_KEY`, `LITELLM_MODEL`

### 2) 웹

```bash
cd web
npm install
npm run dev
```

서버 주소가 기본값(localhost:3001)과 다르면 웹 환경변수를 설정합니다.

```env
NEXT_PUBLIC_API_URL=http://localhost:3001
```

---

## 도메인 데이터 설정

`server/src/data/` 폴더의 JSON 파일들은 SQL 생성 품질을 높이기 위한 도메인 힌트입니다.
매 요청마다 LLM 프롬프트에 포함되며, 파일이 없으면 서버가 시작되지 않습니다.

```bash
cd server/src/data
cp domain-dictionary.example.json domain-dictionary.json
cp encrypted-columns.example.json encrypted-columns.json
cp example-queries.example.json example-queries.json
cp join-patterns.example.json join-patterns.json
cp metrics-catalog.example.json metrics-catalog.json
cp table-descriptions.example.json table-descriptions.json
```

복사 후 각 파일을 자신의 DB 스키마에 맞게 수정합니다.

| 파일 | 역할 |
|---|---|
| `domain-dictionary.json` | 한글 테이블/컬럼 별칭, 한글 값 → DB 값 매핑 |
| `table-descriptions.json` | 각 테이블·컬럼의 설명 (LLM 스키마 이해에 사용) |
| `join-patterns.json` | 자주 쓰는 JOIN 패턴 (질문 키워드로 자동 매칭) |
| `metrics-catalog.json` | 집계 지표 정의 (소요시간, 통계 등) |
| `encrypted-columns.json` | AES 암호화된 컬럼 목록 (복호화 쿼리 자동 생성) |
| `example-queries.json` | UI 빠른 질의 버튼용 예시 질문 목록 |

> example 파일 그대로 복사해도 서버는 동작합니다. 다만 LLM이 실제 DB 구조를 모른 채 일반적인 SQL을 생성하므로 정확도가 낮아집니다.

---

## SQL 생성 동작 방식

자연어 질문이 들어오면 아래 순서로 처리합니다.

### 1단계 — 메트릭 스펙 경로 시도

`metrics-catalog.json`에 정의된 지표 중 질문과 매칭되는 항목이 있으면 미리 정의된 SQL 템플릿을 바탕으로 쿼리를 조립합니다. LLM 호출이 1회이며, 정의된 지표에 대해서는 일관된 결과를 냅니다.

- 휴리스틱으로 먼저 감지 (LLM 없이 패턴 매칭)
- LLM 신뢰도가 0.75 미만이면 다음 경로로 넘어감

### 2단계 — 일반 LLM 경로

메트릭 스펙으로 처리할 수 없는 질문은 아래 흐름으로 처리됩니다.

1. **관련 테이블 선택** — 질문의 키워드, 도메인 사전의 별칭, 사전정의된 JOIN 패턴을 조합해 최대 12개 테이블을 선택합니다.
2. **프롬프트 구성** — 선택된 테이블의 컬럼 정보, 외래키 관계, 도메인 규칙(값 매핑, JOIN 패턴, 암호화 컬럼, 사이트 필터 등)을 합쳐 컨텍스트를 만듭니다.
3. **LLM 1차 호출** — 쿼리 계획 생성 (어떤 테이블을 쓸지, 어떤 조건을 쓸지 JSON으로 추출)
4. **LLM 2차 호출** — 계획을 바탕으로 실제 SQL 생성
5. **의미론적 수정** — 날짜별 집계 시 KST 타임존 변환, 도메인 규칙에 따른 컬럼명 자동 교정 등
6. **안전성 검증 및 LIMIT 적용**

### 재시도

DB 실행 중 `Unknown column`, `Unknown table`, 구문 오류가 발생하면 에러 메시지와 유사 컬럼/테이블 제안(Levenshtein 거리 기반)을 LLM에 전달해 SQL을 재생성합니다. UI에서 "재시도" 버튼으로 수동 트리거할 수 있습니다.

---

## SQL 안전성 검증

모든 SQL은 실행 전 아래 항목을 검사합니다.

- `SELECT`로 시작하는 단일 구문만 허용
- 금지 키워드 차단: `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `GRANT`, `REVOKE`
- 주석(`/* */`, `--`) 제거 후 검사 (주석 우회 방지)
- 멀티 스테이트먼트 차단 (`;`로 구분된 복수 구문 불가)
- `LIMIT` 누락 시 기본 `LIMIT 200` 자동 추가

---

## 주요 기능

### 스키마 탐색

사이드패널의 Schema Browser에서 DB 테이블 목록, 컬럼 정보, 테이블 설명을 확인할 수 있습니다. 예시 질문 태그를 클릭하면 입력창에 자동으로 삽입됩니다.

### 쿼리 히스토리 / 템플릿

- **히스토리**: 최근 50개의 질문-SQL 쌍을 localStorage에 저장. 이전 질문을 클릭하면 바로 재실행합니다.
- **템플릿**: 자주 쓰는 질문에 이름을 붙여 저장. 저장된 템플릿 클릭 시 질문이 입력창에 로드됩니다.

### 결과 시각화

쿼리 결과는 표와 차트 중 하나를 선택해 볼 수 있습니다. 차트 종류는 결과 컬럼 구성을 보고 자동으로 추천합니다.

| 컬럼 구성 | 기본 차트 |
|---|---|
| 날짜/시간 컬럼 + 숫자 컬럼 | Line |
| 문자열 컬럼 + 숫자 컬럼 (8행 이하) | Pie |
| 문자열 컬럼 + 숫자 컬럼 (8행 초과) | Bar |

Bar 차트는 Top N 필터(10/20/50/200)와 정렬 방식을 직접 조정할 수 있습니다. 최대 200행까지 렌더링합니다.

### CSV 내보내기

결과 화면에서 CSV 파일로 내보낼 수 있습니다.

---

## API 엔드포인트

| 메서드 | 경로 | 설명 |
|---|---|---|
| `GET` | `/health` | 서버 상태 확인 |
| `GET` | `/api/schema/tables` | 전체 테이블 목록 및 외래키 관계 |
| `GET` | `/api/schema/tables/:name` | 특정 테이블의 컬럼 상세 |
| `GET` | `/api/schema/enhanced` | 테이블 + 설명 + 예시 질문 포함 |
| `GET` | `/api/schema/suggestions` | 도메인 사전 기반 자동완성 제안 |
| `POST` | `/api/query/generate` | 자연어 → SQL 생성 (실행 안 함) |
| `POST` | `/api/query/execute` | SQL 검증 및 실행 |
| `POST` | `/api/query/run` | 생성 + 실행 한 번에 (`autoExecute` 기본 true) |
| `POST` | `/api/query/retry` | DB 에러 기반 SQL 재생성 |
| `GET` | `/api/query/stats` | 쿼리 성능 통계 (최근 200개 이벤트, 메모리 기반) |

---

## 환경변수 전체 목록

| 변수 | 설명 | 기본값 |
|---|---|---|
| `DB_HOST` | MariaDB 호스트 | `localhost` |
| `DB_PORT` | MariaDB 포트 | `3306` |
| `DB_USER` | DB 사용자 | — |
| `DB_PASSWORD` | DB 비밀번호 | — |
| `DB_NAME` | 데이터베이스명 | — |
| `PORT` | 서버 포트 | `3001` |
| `LLM_PROVIDER` | LLM 제공자 (`anthropic` \| `litellm`) | `anthropic` |
| `ANTHROPIC_API_KEY` | Anthropic API 키 | — |
| `ANTHROPIC_MODEL` | 사용할 모델명 | `claude-sonnet-4-5-20250929` |
| `LLM_TEMPERATURE` | LLM 온도 (0~1) | `0` |
| `LITELLM_BASE_URL` | LiteLLM 프록시 URL | — |
| `LITELLM_API_KEY` | LiteLLM API 키 | — |
| `LITELLM_MODEL` | LiteLLM 모델명 | — |
| `CRYPTO_KEY` | AES 복호화 키 (암호화 컬럼 쿼리 시 필요) | — |
| `DEFAULT_SITE_ID` | 기본 사이트 ID (설정 시 모든 쿼리에 site_id 필터 자동 추가) | — |

---

## 테스트

```bash
cd server
npm run typecheck   # 타입 검사
npm run test:smoke  # SQL 안전성 검증 테스트
```

빌드 전 확인:
```bash
# server
npm run typecheck && npm run build

# web
npm run lint && npm run build
```

---

## 문서

- API 사용 설명서: `server/API_MANUAL.md`
- OpenAPI 스펙: `server/openapi.yaml`

OpenAPI는 [Swagger Editor](https://editor.swagger.io/)에 `server/openapi.yaml` 내용을 붙여서 확인할 수 있습니다.
