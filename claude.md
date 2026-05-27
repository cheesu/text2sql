# Text2SQL CLAUDE Guide

## 1) Project
- Name: `text2sql-tool`
- Goal: 로컬 개발 DB를 빠르게 탐색/점검/분석할 수 있는 범용 DB Copilot
- Stack: `Next.js`, `Fastify`, `TypeScript`, `MariaDB`

## 2) Product Direction
- 특정 기능 전용 도구가 아니라 다양한 개발 상황에서 재사용 가능한 범용 도구로 운영
- 질문 -> SQL -> 결과 -> 요약/시각화까지 한 흐름으로 제공

## 3) Scope

### Included
- 스키마 탐색 (테이블/컬럼/관계 확인)
- 자연어 질의 -> SQL 생성 -> 안전 검증 -> 실행
- 진행상태/실패원인/대기건수 등 상태 점검 질의
- 기간/유저/환자/기능 단위 통계 질의
- 쿼리 히스토리 저장/조회/재실행
- 자주 쓰는 질의 템플릿 관리
- 결과 CSV Export
- 결과 시각화 (표 + 차트)

### Excluded (initial)
- 자동 쓰기 쿼리 (`INSERT`, `UPDATE`, `DELETE`, `DDL`) 실행
- 운영(Production) DB 직접 접속
- 대규모 배포/권한 시스템 고도화

## 4) SQL Safety Rules (Must)
- 단일 `SELECT` 쿼리만 허용
- 금지 키워드 차단: `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `GRANT`, `REVOKE`
- `LIMIT` 누락 시 기본 `LIMIT 200` 강제
- 멀티 스테이트먼트 금지
- Preview-first 원칙: 검증된 SQL만 실행

## 5) Visualization Rules
- 결과는 기본적으로 표(Table)로 노출
- 통계형 결과는 차트도 함께 제공
  - `date/datetime + numeric` => line chart
  - `category + count` => bar/pie chart
- 차트 렌더링은 상위 N개(기본 200 이하)로 제한
- 사용자가 표/차트를 전환할 수 있어야 함

## 6) Agent Team Operating Model
- 단일 팀 구조로 운영 (Lead 1 + Teammates)
- 팀원은 하위 팀 생성 불가 (No nested teams)
- Lead는 조율 중심, 팀원이 실제 작업 수행

### Roles
- PM Agent
  - 요구사항 분해, 우선순위/범위 관리, 블로커 보고
- Query Agent
  - 자연어 -> SQL 정확도 개선, 스키마 기반 쿼리 생성
- Safety Agent
  - SQL 가드, 보안 규칙, 테스트/검증 강화
- Insight/UI Agent
  - 결과 요약, 차트/표 시각화 UX 개선

## 7) Workflow
- `Plan -> Preview -> Review -> Execute -> Verify -> Report`
- 파일 충돌 방지를 위해 작업 단위를 파일 단위로 분리
- 완료 전 필수 검증
  - server: `npm run typecheck && npm run build`
  - server: `npm run test:smoke`
  - web: `npm run lint && npm run build`

## 8) Definition of Done
- 핵심 질의가 preview/execute 모두 정상 동작
- 금지 쿼리 차단이 테스트로 검증됨
- 표/차트 시각화가 통계 질의에서 정상 동작
- 변경사항/검증결과가 간단히 기록됨

## 9) Secrets and Logging
- `.env` 값, API 키, DB 비밀번호를 응답/로그/커밋에 노출하지 않음
- 오류 메시지는 민감정보를 마스킹해서 반환
