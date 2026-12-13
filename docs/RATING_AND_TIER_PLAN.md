# 공용 별점(1~5점, Last-Write-Wins) & 추후 티어 시스템 검토·계획서

*(범례: 🟢 AI 단독 · 🟡 개입 가능 · ⭕ 허가 필요 · 🔴 직접 수행)*

## 1. 배경 및 요구사항

`ai-news-board`를 운영하면서 "단순히 최신 뉴스를 읽는 것"을 넘어 **가치 있는 기사에 1~5점 별점을 매기고, 축적된 고평점 데이터를 분석해 추후 기사 티어(S/A/B/C)·우선순위 추천 시스템으로 발전**시키는 것이 목표입니다.

### 핵심 요구사항
1. **공용 기사 메타데이터**: 개인별 평점 평균이 아니라 **기사 자체에 붙는 단일 별점(`1~5`점)**입니다.
2. **누구나 수정 가능 (Last-Write-Wins)**: 별도 회원 로그인 없이 방문자가 별점을 클릭하면 즉시 저장되며, A가 5점을 준 뒤 B가 3점을 주면 **마지막 값(3점)으로 덮어쓰기**됩니다.
3. **추후 데이터 분석 & 티어 시스템**: 고평점(4~5점) 기사의 출처(`source`), 카테고리(`category`), 태그(`tags`), 키워드 패턴을 집계·분석해 수집 필터 개선, 자동 티어 배지(S/A/B/C), 정렬 우선순위에 반영합니다.

---

## 2. 정적 GitHub Pages의 구조적 한계

현재 Phase 1 웹 게시판은 **순수 정적 호스팅(GitHub Pages)**이므로 브라우저에서 직접 공용 JSON 파일을 덮어쓸 수 없습니다.

- 브라우저 `localStorage`만 쓰면 기기/브라우저 간 공유가 되지 않습니다.
- 공용 쓰기(별점 덮어쓰기, 그리고 관리자 모드의 **서버 측 비밀번호 검증 + 공용 기사 영구 삭제**)를 지원하려면 **최소한의 경량 쓰기 API 백엔드**가 필요합니다.

---

## 3. 백엔드 아키텍처 대안 비교

| 비교 항목 | **안 1 (권장): 홈서버 경량 API (FastAPI + SQLite) + Cloudflare Tunnel** | **안 2: Cloudflare Workers + D1/KV (또는 Supabase Free)** | **안 3: GitHub Issues / Discussions API** |
| :--- | :--- | :--- | :--- |
| **운영 비용** | **$0** (기존 홈서버 + 무료 Tunnel) | **$0** (무료 티어 내 충분) | **$0** |
| **관리자 모드 통합** | **최상** — 서버 측 비밀번호 해시 검증 + `hidden` 영구 삭제 + 별점 API를 단일 서버에서 처리 | **상** — Worker 환경변수로 관리자 검증 + D1/KV 저장 가능 | **불가** — 비인증 쓰기 불가(모든 사용자에게 GitHub 로그인 강제) |
| **데이터 소유권·분석** | **최상** — SQLite DB 파일로 즉시 SQL/Python 분석·백업 가능 | **중상** — D1/Supabase에서 export 필요 | **낮음** — API 레이트 리밋 및 스키마 제약 |
| **가용성(읽기)** | 정적 페이지는 GitHub Pages가 24/7 서빙, 홈서버 일시 중단 시에도 게시판 읽기는 정상(별점만 soft-fail) | 글로벌 엣지 24/7 고가용성 | GitHub 가용성에 의존 |
| **보안·유지보수** | 홈서버에 단일 경량 컨테이너/systemd 서비스 추가, 공개 레포에 내부 주소·시크릿 노출 없음(도메인만 환경변수/설정) | 별도 Cloudflare/Supabase 계정·배포 파이프라인(Wrangler 등) 관리 필요 | Last-Write-Wins 비로그인 요구사항 충족 불가 |

### 권장 결론
- **1순위 권장: 안 1 (홈서버 FastAPI + SQLite + Cloudflare Tunnel)**
  - 이미 운영 중인 홈서버 자원을 활용해 비용 `$0`으로 **① 공용 별점(Last-Write-Wins) + ② 관리자 비밀번호 서버 검증 + ③ 공용 기사 영구 삭제** 3가지를 한 번에 해결할 수 있습니다.
  - 정적 프런트엔드(GitHub Pages)는 API 응답 실패 시에도 뉴스 읽기 기능을 전혀 방해하지 않도록 **Graceful Degradation(Soft-fail)**으로 연동합니다.
- **2순위 대안: 안 2 (Cloudflare Workers + D1)**
  - 홈서버 외부 노출(Tunnel)을 원하지 않고 완전 클라우드 서버리스를 선호할 경우 최적의 대안입니다.

---

## 3.5 GitHub Discussions / Giscus 활용 별점 관리 3가지 방안 비교

별도 DB 인프라 없이 **GitHub Public 저장소의 Discussions 기능 + Giscus 위젯**을 활용하거나 결합하는 3가지 세부 방안을 추가 검토했습니다.

| 비교 항목 | **방안 A: Giscus + 마지막 `/rate N` 댓글 Actions 집계** | **방안 B: Discussions 저장 + 얇은 익명 1클릭 프록시** | **방안 C: Giscus 토론(댓글) + 별도 경량 별점 저장소 분리** |
| :--- | :--- | :--- | :--- |
| **동작 방식** | 기사별 Giscus 토론 스레드에 `/rate 5` 댓글 작성 → GitHub Actions(스케줄/웹훅)가 마지막 `/rate N`을 파싱해 `data/ratings.json` 커밋 | 웹에서 비로그인 1클릭 별점 → 얇은 프록시(Cloudflare Worker 또는 홈서버 API)가 서버 토큰으로 GitHub Discussions GraphQL API에 기록 | 기사별 의견·메모는 Giscus(GitHub Discussions)에 위임하고, 1~5점 별점과 관리자 영구 삭제는 홈서버 FastAPI+SQLite(또는 Cloudflare D1)에서 즉시 처리 |
| **운영 비용** | **$0** (GitHub 무료, 추가 서버 0대) | **$0** (Worker/홈서버 무료 + Discussions 저장) | **$0** (Giscus 무료 + 경량 DB 무료) |
| **비로그인 1클릭 UX** | **불가** (GitHub 로그인 + 댓글 입력 필요) | **가능** (브라우저에서 즉시 1클릭) | **최상** (즉시 1클릭 + 낙관적 UI 반영) |
| **Last-Write-Wins 반영 속도** | **느림** (Actions 집계 + Pages 재배포까지 1~5분 지연) | **보통** (GraphQL 호출 0.5~1.5초, API 레이트 리밋 주의) | **즉시** (SQLite/D1 수십 ms 내 즉시 반영) |
| **변경 이력 & 토론 활용** | 댓글 히스토리 자동 보존 + 기사 토론 자연 결합 | Discussions 본문/댓글에 기록되나 구조화 SQL 분석 불편 | 토론·메모는 Giscus로 풍부하게, 정량 분석(티어 학습)은 SQL로 깔끔하게 분리 |
| **관리자 모드 통합** | 별도 불가 (클라이언트 PAT 의존 유지) | 프록시에 관리자 검증 추가 가능하나 저장소가 Discussions로 비정규화됨 | **최상** — 경량 API가 별점 + 서버 측 관리자 인증 + 공용 삭제를 일괄 담당 |
| **유지보수 난이도** | 낮음 (단, Actions 커밋 노이즈 증가) | 중간 (GraphQL 토큰 관리 + Discussion 생성/조회 매핑 필요) | 낮음~중간 (역할이 명확히 분리되어 확장성 최상) |

### Discussions / Giscus 3방안 선택 가이드
- **추가 서버를 절대 띄우기 싫고 본인(GitHub 로그인)만 가끔 별점을 남긴다면** → **방안 A** (가장 단순, `$0`)
- **데이터 저장을 GitHub 한 곳에 모으되 1클릭 비로그인 UX가 꼭 필요하다면** → **방안 B** (단, GraphQL 레이트 리밋·쓰기 지연 감수)
- **비로그인 1클릭 Last-Write-Wins + 빠른 반영 + 추후 티어 분석 + 관리자 영구 삭제까지 깔끔하게 쓰고 싶다면** → **방안 C (최종 권장)** *(별점·관리자는 경량 API/SQLite, 기사 코멘트·메모가 필요할 때만 Giscus를 선택 부착)*

---

## 4. 데이터 스키마 설계

### 4.1 API 엔드포인트 (안 1 / 안 2 공통 인터페이스)

| Method & Path | 인증 | 설명 |
| :--- | :---: | :--- |
| `GET /api/meta` | 불필요 | 전체 기사의 `{ ratings: {id: {rating, updated_at}}, hidden_ids: [...] }` 일괄 조회 (초기 로드 1회 요청) |
| `PUT /api/items/{id}/rating` | 불필요 (Rate Limit 적용) | Body `{"rating": 1..5 \| null}` → Last-Write-Wins로 즉시 덮어쓰기 |
| `POST /api/admin/login` | 관리자 비밀번호 | 서버 측 해시 검증 후 단기 세션 토큰(HttpOnly 쿠키 또는 Bearer) 발급 |
| `POST /api/admin/password` | 관리자 토큰 | 관리자 비밀번호 변경 (서버 해시 갱신) |
| `POST /api/admin/hide/{id}` / `DELETE` | 관리자 토큰 | 공용 영구 숨김 등록/복구 |

### 4.2 저장 스키마 (SQLite / D1 공통)

```sql
CREATE TABLE item_ratings (
  item_id          TEXT PRIMARY KEY,
  rating           INTEGER CHECK (rating BETWEEN 1 AND 5),
  rating_updated_at TEXT NOT NULL,
  category         TEXT,
  source           TEXT,
  tags_json        TEXT
);

-- 선택: 덮어쓰기 추이 및 티어 학습 분석용 변경 로그
CREATE TABLE rating_history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id    TEXT NOT NULL,
  rating     INTEGER,
  changed_at TEXT NOT NULL
);

CREATE TABLE hidden_items (
  item_id   TEXT PRIMARY KEY,
  hidden_at TEXT NOT NULL,
  reason    TEXT DEFAULT ''
);
```

### 4.3 프런트엔드 JSON 확장 필드 (선택)

향후 파이프라인 또는 API 머지 시 각 기사 객체에 아래 메타 필드를 결합합니다.

```json
{
  "id": "a1b2c3d4e501",
  "rating": 5,
  "rating_updated_at": "2026-12-12T02:15:00Z",
  "tier": "S"
}
```

---

## 5. 고평점 데이터 분석 → 티어 시스템(S/A/B/C) 활용 로드맵

충분한 평점 데이터(예: 50~100건 이상)가 누적되면 다음 3단계로 티어 시스템을 도입합니다.

1. **Phase A — 정적 리포트 분석 (`scripts/analyze_ratings.py`)**
   - 고평점(4~5점) vs 저평점(1~2점) 기사를 기준으로:
     - **출처별 평균 별점 & 고평점 비율** (`source` 신뢰도 랭킹)
     - **카테고리·태그별 선호도 가중치** (`tags` TF-IDF / Wilson score)
     - **노이즈 키워드 후보 추출** (1~2점 또는 삭제된 기사에 반복 등장하는 단어 → `sources.yaml` `exclude_keywords` 추천)
2. **Phase B — 수집 파이프라인 스코어링 & 티어 배지 (`S / A / B / C`)**
   - `dedup.py` / `summarizer.py` 단계에서 출처 가중치 + 선호 태그 매칭 + LLM 중요도 점수를 합산해 예상 티어를 부여합니다.
   - 기준 예시:
     - **S 티어 (필독)**: 핵심 1차 공식 발표·실무 파급력 최상 (별점 5점 패턴 일치)
     - **A 티어 (추천)**: 고신호 기술 아티클·대형 MCN/플랫폼 정책 변화 (별점 4점 패턴)
     - **B 티어 (일반)**: 일반 업계 동향 (기본값)
     - **C 티어 (참고)**: 보조/단신성 기사 (목록 하단 배치 또는 접힘 기본값)
3. **Phase C — UI 정렬 & 알림 필터 연계**
   - 게시판 툴바에 `최신순` / `별점·티어순` 정렬 토글 및 `4점 이상만 보기` 필터 추가.
   - RSS(`feed.xml`) 또는 로컬 알림에서 `S/A 티어` 우선 강조 표시.

---

## 6. 단계별 구현 계획

### 1단계: 백엔드 방식 확정
- 🟡 **개입 가능**: 사용자가 **안 1 / 방안 C (홈서버 FastAPI + SQLite + Cloudflare Tunnel, 선택 Giscus 토론)** vs **안 2 (Cloudflare Workers + D1)** vs **방안 A (순수 Giscus + Actions 집계)** 중 선택 확정

### 2단계: 별점·관리자 통합 경량 API 구현 및 로컬 테스트
- 🟢 **AI 단독**:
  - 별도 비공개/로컬 프로젝트로 경량 API 서버(`GET /api/meta`, `PUT /api/items/{id}/rating`, 관리자 인증·숨김 API, IP별 Rate Limit, CORS 허용 도메인 제한) 및 단위 테스트 구현
  - `ai-news-board/web/`에 1~5점 별점 위젯 UI 추가(API URL 미설정 시 자동 비활성, 오류 시 게시판 읽기 비차단)

### 3단계: 배포 및 도메인/터널 연결
- ⭕ **허가 필요**: 홈서버 `systemd` 서비스 등록(안 1) 또는 `ai-news-board` 원격 `git push`
- 🔴 **직접 수행**: Cloudflare Tunnel/도메인(안 1) 또는 Cloudflare Workers 계정·D1 생성(안 2) 및 관리자 초기 비밀번호 환경변수 설정

### 4단계: 데이터 축적 및 티어 시스템 적용
- 🟢 **AI 단독**: 평점 누적 데이터 기반 `analyze_ratings.py` 분석 리포트 작성 및 `sources.yaml` 가중치/티어 배지 구현
- 🟡 **개입 가능**: 실제 별점 분포 검토 후 S/A/B/C 임계치 및 정렬 기본값 미세 조정
