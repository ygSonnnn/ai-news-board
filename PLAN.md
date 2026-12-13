# AI 뉴스 자동 수집·요약 웹 게시판 (`ai-news-board`) 계획서

## 1. 프로젝트 개요 및 벤치마크 (`news.hada.io` — GeekNews 스타일)

- **목표**: 관심 있는 4개 핵심 분야의 최신 뉴스·기술 아티클·공식 발표를 주기적으로 자동 수집하고, AI가 핵심 내용을 **3~5줄 한국어 요약**으로 정리해 **GeekNews(`https://news.hada.io/`) 스타일의 초고속·고밀도 정적 웹 게시판**과 **표준 RSS 2.0 피드(`web/feed.xml`)**로 자동 게시하는 개인용 뉴스 큐레이션 시스템을 구축합니다. (Phase 2에서는 홈서버 로컬 별도 스크립트가 `feed.xml`을 구독해 알림을 처리하며, 공개 레포에는 알림 코드·시크릿을 두지 않습니다.)
- **핵심 가치**:
  - **읽기 속도 최우선**: 불필요한 카드 이미지·광고·복잡한 SPA 번들 없이, 텍스트 중심의 번호/제목/출처/요약 리스트로 3분 안에 하루 이슈를 파악
  - **다국어 장벽 해소**: 영어·일본어·한국어 원문을 일관된 한국어 제목·핵심 요약·태그로 통합 제공
  - **운영비 $0 서버리스 구조**: 별도 상시 웹서버나 DB 없이 Git 저장소 + 정적 호스팅 + 스케줄 파이프라인으로 운영

### UX / UI 설계 방향 (`news.hada.io` 벤치마크)

| 요소 | 설계 방향 |
| :--- | :--- |
| **목록 레이아웃** | 상단 단일 네비게이션 바 + 텍스트 중심 1열 리스트 (`번호 / 카테고리 배지 / 한국어 제목 (원문 도메인) / 3~5줄 핵심 요약 / 출처·발행시각·태그·원문링크`) |
| **카테고리 탭 필터** | `전체` + 4개 주제 탭 (`웹개발×AI`, `스트리밍`, `버튜버 MCN`, `AI 대기업`) 즉시 전환 (URL 쿼리 `?cat=web-ai` 동기화) |
| **탐색 및 검색** | 실시간 키워드 검색(제목·요약·태그·출처), 날짜별/최신순 그룹핑(오늘·어제·월별 아카이브), 읽음 표시(`localStorage`, 선택) |
| **요약 보기 모드** | 기본 1~2줄 미리보기 또는 전체 요약 펼침/접기 토글, 원문 새 탭 바로가기(`rel="noopener noreferrer"`) |
| **Permalink 지원** | 모든 항목에 고유 앵커(`#item-<id>`)를 부여해 진입 시 자동 스크롤·하이라이트(Phase 2 텔레그램 알림 직결용) |
| **반응형 & 테마** | 모바일(360px~) 터치 친화적 반응형 레이아웃, 시스템 연동 + 수동 전환 다크모드(선택) |

---

## 2. 관심 주제 4개 및 권장 소스 설계

모든 수집 소스는 코드에 하드코딩하지 않고 `config/sources.yaml`로 선언적으로 관리합니다. 광범위한 종합 매체(HN, PR TIMES, ITmedia, 4Gamer 등)는 **포함/제외 키워드 필터**를 결합해 잡음을 줄입니다.

### 카테고리 1 (`web-ai`) — 웹개발 × AI 연계 기술·개념

- **다루는 범위**: 프론트엔드, 백엔드, 디자인(UI/UX), 리팩토링·유지보수, QA/E2E 테스트 자동화, 코딩 에이전트·MCP·AI 엔지니어링 실전 패턴
- **권장 소스**:

| 소스 | 유형 | 비고 / 필터 전략 |
| :--- | :--- | :--- |
| **GeekNews (`news.hada.io`)** | RSS/Atom | 웹·AI·개발도구 키워드 필터 |
| **Hacker News (`hnrss.org/frontpage`)** | RSS | `points >= 100` + 웹/AI/에이전트/테스트 키워드 필터 |
| **Simon Willison's Weblog** | Atom | AI 엔지니어링·LLM 툴링 핵심 소스 |
| **Martin Fowler (`martinfowler.com`)** | Atom | 아키텍처·유지보수·AI 지원 개발 아티클 |
| **Vercel Blog / Cloudflare Blog** | RSS | 웹 인프라·프론트·AI SDK·에지 컴퓨팅 |
| **GitHub Blog (Engineering / Changelog)** | RSS | Copilot·코딩 에이전트·CI/CD·개발자 워크플로우 |
| **web.dev / Smashing Magazine** | RSS | 웹 표준·성능·UI/UX 디자인·접근성 |
| **Playwright / Testing 관련 공식 블로그** | RSS / GitHub Releases | QA·E2E 테스트 자동화·AI 테스트 동향 |

### 카테고리 2 (`streaming`) — 인터넷 스트리밍 플랫폼 업계 동향 (국내·해외, 특히 일본)

- **다루는 범위**: 플랫폼 정책·수익화·신기능·MAU/시장 점유율·규제·대형 이벤트 및 M&A/제휴 동향
- **주요 추적 대상**:
  - **국내**: 치지직(네이버), SOOP(구 아프리카TV)
  - **글로벌**: YouTube Live, Twitch, Kick
  - **일본**: 니코니코(도완고/DWANGO), TwitCasting(Moi), OPENREC.tv, SHOWROOM, 17LIVE, Mildom 등
- **권장 소스**:

| 소스 | 유형 | 비고 / 필터 전략 |
| :--- | :--- | :--- |
| **Twitch Blog / YouTube Official Blog** | RSS | Live·Creator·수익화 키워드 필터 |
| **4Gamer.net / GAME Watch** | RSS | `配信`, `Twitch`, `ニコニコ`, `YouTube Live`, `ツイキャス`, `OPENREC` 필터 |
| **ITmedia NEWS / KAI-YOU / PANORA** | RSS | 일본 스트리밍·크리에이터 플랫폼 업계 기사 필터 |
| **PR TIMES (키워드 RSS/검색)** | RSS | 도완고(ドワンゴ), Moi(ツイキャス), OPENREC, SHOWROOM 보도자료 |
| **Google News RSS (한국어/일본어 키워드)** | RSS | `치지직`, `SOOP 스트리밍`, `트위치`, `ニコニコ生放送`, `ツイキャス` 등 보강 |

### 카테고리 3 (`vtuber-mcn`) — 대형 버튜버 MCN 동향 (국내·해외, 특히 일본)

- **다루는 범위**: 대형 MCN·에이전시 실적/IR·공시·신규 기수/프로젝트·대형 콜라보·기술(3D/스튜디오/메타버스)·업계 재편 동향
- **주요 추적 대상**:
  - **일본**: COVER(홀로라이브 프로덕션), ANYCOLOR(니지산지), Brave group(VSPO!, RIOT MUSIC 등), Neo-Porte, VShojo, 774inc 등
  - **국내**: 스텔라이브(StelLive), 왁타버스/이세계아이돌, 패러블 엔터테인먼트 등
- **권장 소스**:

| 소스 | 유형 | 비고 / 필터 전략 |
| :--- | :--- | :--- |
| **PANORA / MoguLive / KAI-YOU** | RSS | 일본 버튜버·XR·MCN 전문 매체 (핵심 1차 소스) |
| **COVER 공식 뉴스 / IR (`cover-corp.com`)** | 공식 뉴스 피드 / RSS 브리지 | 홀로라이브 운영사 공식 발표·실적·신규 사업 |
| **ANYCOLOR 공식 뉴스 / IR (`anycolor.co.jp`)** | 공식 뉴스 피드 / RSS 브리지 | 니지산지 운영사 공시·프레스릴리스 |
| **Brave group / PR TIMES 키워드** | RSS | `ホロライブ`, `にじさんじ`, `ぶいすぽ`, `Brave group`, `ネオポルテ`, `VTuber` |
| **Google News RSS (한국어 키워드)** | RSS | `스텔라이브`, `이세계아이돌`, `왁타버스`, `패러블`, `버튜버 MCN` |

### 카테고리 4 (`ai-bigtech`) — AI 대기업 거시적 기술 동향

- **다루는 범위**: 프론티어 모델 출시, 리서치 브레이크스루, 에이전트/멀티모달/추론 기술, AI 인프라·반도체, 정책·안전·대형 파트너십
- **주요 추적 대상**: OpenAI, Anthropic, Google DeepMind, Meta AI, xAI, Microsoft, NVIDIA
- **권장 소스**:

| 소스 | 유형 | 비고 / 필터 전략 |
| :--- | :--- | :--- |
| **OpenAI News / Research** | RSS | 공식 모델·API·안전 발표 |
| **Anthropic News / Engineering** | 공식 피드 / RSS | Claude·MCP·에이전트 리서치 |
| **Google DeepMind Blog / Google AI Blog** | RSS | Gemini·DeepMind 리서치 발표 |
| **Meta AI Blog / Engineering at Meta** | RSS | Llama·오픈웨이트 모델·AI 인프라 |
| **Microsoft AI Blog / NVIDIA Technical Blog** | RSS | GPU/인프라·엔터프라이즈 AI 동향 |
| **xAI News (공식/Google News 보강)** | RSS | Grok 및 인프라 발표 |
| **주요 테크 미디어 (The Verge AI, TechCrunch AI, Ars Technica AI)** | RSS | 공식 RSS가 없거나 거시적 분석이 필요한 이슈 보완 |

---

## 3. 호스팅 아키텍처 검토: "레포 내용을 바로 웹페이지로 볼 수 있게 해주는 서비스"

Git 저장소에 수집·요약 데이터와 정적 웹 파일을 커밋하면 별도 서버 관리 없이 즉시 웹페이지로 노출해주는 정적 호스팅 서비스를 비교 검토했습니다.

### 1순위 권장: **GitHub Pages + GitHub Actions (완전 무료, $0)**

- **동작 원리**:
  1. GitHub Actions가 Cron 스케줄(예: 매일 KST 08:00, 20:00) 또는 수동 실행(`workflow_dispatch`)으로 파이프라인 기동
  2. ① RSS/피드 수집 → ② URL 정규화·중복 제거 → ③ LLM 한국어 요약 → ④ `data/items/YYYY-MM.json`, `data/latest.json`, `data/seen.json` 갱신 후 저장소 커밋
  3. 커밋 또는 연계 잡에서 정적 사이트를 GitHub Pages(`https://<username>.github.io/ai-news-board/`)로 자동 배포
- **장점**:
  - 서버·DB·호스팅 운영비 **$0**
  - 레포 업데이트 = 웹페이지 즉시 갱신(원스톱 CI/CD)
  - HTTPS 기본 지원, 커스텀 도메인 연결 가능
- **제약 및 주의사항**:
  - **Public 저장소**는 GitHub Pages 및 Actions 실행 시간이 **무료 무제한**
  - **Private 저장소**에서 GitHub Pages를 쓰려면 유료 플랜(GitHub Pro 이상)이 필요함 → **저장소를 Private으로 유지하고 싶다면 Cloudflare Pages 연동이 무료 해결책**
  - GitHub Actions 스케줄 워크플로우는 저장소에 60일간 커밋이 없으면 자동 일시정지되나, 본 프로젝트는 매일 데이터 커밋이 발생하므로 정상 유지됨

### 정적 호스팅 서비스 비교표

| 서비스 | 무료 요금제 | Private 레포 지원 | 대역폭 / 빌드 한도 | 특징 및 적합도 |
| :--- | :--- | :--- | :--- | :--- |
| **GitHub Pages** | 완전 무료 | **불가** (Public만 무료) | 월 100GB(소프트 한도), Actions Public 무제한 | **Public 운영 시 1순위**. 레포·Actions·배포가 한 곳에 통합되어 가장 단순 |
| **Cloudflare Pages** | 완전 무료 | **무료 지원** | **대역폭 무제한**, 월 500회 빌드 | **Private 운영 시 1순위**. 글로벌 초고속 CDN + GitHub 레포 연결만으로 자동 배포 |
| **Vercel (Hobby)** | 무료 (비상업) | 무료 지원 | 월 100GB, 빌드 제한 존재 | 프론트 개발 경험 우수하나 비상업 조건 및 상업적 제약 유의 |
| **Netlify (Free)** | 무료 | 무료 지원 | 월 100GB, 빌드 월 300분 | 간편하지만 하루 2회 이상 자동 배포 시 빌드 분 소모 관리 필요 |

### 정적 웹 구현 방식 비교표

| 방식 | 빌드 필요 | 로딩 속도 | 커스텀 UI 자유도 | 평가 |
| :--- | :--- | :--- | :--- | :--- |
| **순수 HTML + CSS + Vanilla JS (`web/` + JSON fetch)** | **불필요 (Zero-build)** | 최상 (수십 KB) | 최상 | **MVP 1순위 권장**. 의존성 0, GitHub Pages/Cloudflare Pages 어디든 즉시 배포, 유지보수 극단적으로 단순 |
| **Astro (SSG)** | 필요 (`npm run build`) | 최상 (정적 HTML 사전 렌더링, SEO 유리) | 최상 | 콘텐츠 규모 확대·SEO/RSS 재발행·컴포넌트화 필요 시 2차 업그레이드 최적 |
| **Jekyll** | GitHub 자동 빌드 | 좋음 | 보통 | Ruby 기반, Markdown 블로그엔 편하나 JSON 대시보드/실시간 필터 UI엔 다소 불편 |
| **Docsify** | 불필요 | 보통 | 낮음 | 문서 위키 용도에 특화, GeekNews 스타일 뉴스 리스트·필터 UI에는 부적합 |

### 아키텍처 결론 (1단계 확정, 2026-12-12)

- **저장소 & 호스팅 확정**: **GitHub Public 저장소 + GitHub Pages (`$0`)** *(Cloudflare 미사용)*
- **검색 노출 최소화**: `web/index.html`에 `<meta name="robots" content="noindex, nofollow">` 추가 + `web/robots.txt` (`User-agent: *` / `Disallow: /`) 배치
- **프런트엔드 확정**: `data/*.json` + 초경량 정적 웹(`web/index.html`, `styles.css`, `app.js` — 빌드리스 Vanilla)
- **요약 LLM 확정**: **Google Gemini API (`gemini-2.5-flash`)** — GitHub Actions Secret은 `GEMINI_API_KEY` 1개만 사용
- **수집 주기 확정**: 하루 2회(KST 08:00 · 20:00, UTC `0 23 * * *` / `0 11 * * *`) + 수동 실행(`workflow_dispatch`)
- **알림 완전 분리**: 공개 레포에서는 외부 알림 코드·토큰·Chat ID·Secrets를 일절 두지 않고 **표준 RSS 2.0 피드(`web/feed.xml`)**만 자동 발행합니다.

---

## 4. AI 요약 파이프라인 및 비용 전략

### 파이프라인 5단계 흐름

```text
[1. Collector] RSS/Atom/공식 피드·Google News RSS 수집 (config/sources.yaml)
      ↓
[2. Filter & Dedup] URL 정규화(utm_* 제거) → seen.json SHA-256 비교 → 카테고리 키워드 필터 → 최신 N건 선별
      ↓
[3. Summarizer] LLM 호출 (한국어 제목 + 3~5줄 핵심 요약 + 태그 2~4개 + 한 줄 시사점, JSON 구조화 출력)
      ↓
[4. Publisher] data/items/YYYY-MM.json + data/latest.json + data/seen.json + web/feed.xml (RSS 2.0) 원자적 갱신
      ↓
[5. Deploy] Git 커밋 → GitHub Pages (_site/) 자동 배포 → (Phase 2) 홈서버 로컬 별도 스크립트가 feed.xml 구독
```

### 수집·중복제거 설계

- **언어/패키지**: Python 3.12 + 최소 의존성(`feedparser`, `PyYAML`, HTTP 표준 `urllib` 또는 `httpx`, HTML 본문 텍스트 정제용 경량 파서)
- **URL 정규화**: 쿼리 파라미터 중 트래킹 키(`utm_*`, `fbclid`, `ref` 등) 제거, 스킴/후행 슬래시 통일 후 `sha256(normalized_url)[:12]`를 고유 `id`로 사용
- **과금·폭주 방지 상한**:
  - 1회 실행당 카테고리별 최대 수집·요약 건수 상한(예: 카테고리당 최대 5~8건, 전체 최대 25건)
  - 1차 실행(부트스트랩) 시 최근 24~48시간 기사만 대상으로 제한해 과거 기사 대량 요약 방지
  - 개별 피드 타임아웃(10초) 및 실패 격리(특정 소스 오류가 전체 파이프라인을 중단시키지 않도록 경고 로그만 기록)

### 요약 LLM 선택지 *(🟡 1단계 사용자 결정)*

| 선택지 | 예상 비용 (일 20~40건 기준) | 장점 | 고려사항 |
| :--- | :--- | :--- | :--- |
| **안 A (권장): Google Gemini API (`gemini-2.5-flash`)** | 무료 티어 내 **$0** 또는 유료 전환 시 월 $1 미만 | 한국어·일본어·영어 다국어 요약 품질 우수, JSON 스키마 출력 지원, GitHub Actions 완전 서버리스 | 무료 티어 RPM/RPD 제한에 맞춰 요청 간 짧은 딜레이(예: 1~2초) 적용 필요 |
| **안 B: OpenAI (`gpt-4o-mini` 등) / Anthropic (`claude-haiku`)** | 월 $1~$3 수준 | 안정적인 SLA 및 구조화 출력, 기존 API 크레딧 보유 시 즉시 활용 | 무료 티어 없음(종량제 과금) |
| **안 C: 홈서버 로컬 실행 (`agy` CLI / 로컬 모델 + `systemd` timer)** | 외부 API 비용 **$0** | 기존 홈서버 환경 재사용, API 키 과금 걱정 없음 | GitHub Actions 단독 자동화 대신 홈서버 스케줄러 → Git push 구조로 운용 |

### 데이터 저장 구조 (Git 친화적, No-DB)

- `data/latest.json`: 최근 14일(또는 최신 200건) 요약 아이템 배열 + 메타데이터(`updated_at`, `counts`) → 웹 초기 진입 시 **단 1회 HTTP 요청**으로 즉시 렌더링
- `data/items/YYYY-MM.json`: 월별 전체 아카이브 → 사용자가 과거 월 탐색 시에만 지연 로딩(lazy-load)
- `data/seen.json`: 이미 처리한 `url_hash` → `{ first_seen, id, source }` 매핑(오래된 엔트리 자동 정리 옵션 포함)
- **아이템 JSON 스키마 예시**:
  ```json
  {
    "id": "a1b2c3d4e5f6",
    "category": "web-ai",
    "title_ko": "Playwright MCP로 E2E 테스트 자동 복구 워크플로우 구축",
    "title_orig": "Self-healing E2E workflows with Playwright MCP",
    "summary_bullets": [
      "핵심 요약 1줄...",
      "핵심 요약 2줄...",
      "핵심 요약 3줄..."
    ],
    "takeaway": "UI 변경에 따른 테스트 유지보수 비용을 줄이는 실전 패턴.",
    "url": "https://example.com/article",
    "source": "GitHub Blog",
    "lang": "en",
    "tags": ["playwright", "mcp", "qa"],
    "published_at": "2026-12-11T09:00:00Z",
    "collected_at": "2026-12-11T11:00:00Z"
  }
  ```

---

## 5. 추후 확장 설계: RSS 2.0 기반 홈서버 로컬 알림 구독 (Phase 2)

공개 레포(`ai-news-board`)의 보안과 단순성을 유지하기 위해 **공개 레포에는 외부 알림 코드·토큰·Chat ID·Secrets를 일절 포함하지 않습니다.**

- **공개 레포 역할 (Phase 1 포함)**:
  - 파이프라인(`src/publisher.py`)이 `data/latest.json` 갱신과 동시에 표준 **RSS 2.0 XML(`web/feed.xml`)**을 생성하고, GitHub Pages 배포 시 사이트 루트(`https://<username>.github.io/ai-news-board/feed.xml`)에 노출합니다.
  - 각 `<item>`에는 한국어 제목, `<category>`, `<pubDate>`(RFC 2822), 고유 `<guid isPermaLink="false">`, 게시판 permalink(`<link>` → `#item-<id>`), 한국어 핵심 요약과 원문 링크가 포함됩니다.
- **홈서버 로컬 역할 (Phase 2 별도 구성)**:
  - 추후 알림이 필요할 때 홈서버 내부의 별도 로컬 스크립트/타이머가 공개 `feed.xml`을 주기적으로 읽어 신규 `<guid>` 항목만 개인 알림 채널로 전달합니다.
  - 이를 통해 공개 저장소는 `GEMINI_API_KEY` 1개 시크릿만으로 완전히 독립 운영됩니다.

---

## 6. 예정 디렉터리 구조 (`projects/ai-news-board/`)

```text
ai-news-board/
├── .github/
│   └── workflows/
│       ├── collect-and-publish.yml   # 하루 2회 수집 → Gemini 요약 → data/ & web/feed.xml 커밋
│       └── deploy-pages.yml          # _site/ 조립(web/* + data/) → GitHub Pages 자동 배포
├── .gitignore                        # .env, __pycache__, .venv, _site 등 제외
├── .env.example                      # GEMINI_API_KEY 및 파이프라인 옵션 템플릿
├── AGENTS.md                         # 프로젝트 에이전트 작업 지침
├── PLAN.md                           # 프로젝트 상세 계획서 (본 문서)
├── README.md                         # 구조·로컬 실행·배포·소스 추가 가이드
├── requirements.txt                  # 경량 Python 의존성 (feedparser, PyYAML 등)
├── config/
│   └── sources.yaml                  # 4개 카테고리별 RSS/피드·키워드 필터·상한 설정
├── data/
│   ├── latest.json                   # 최근 요약 항목 (웹 초기 로딩용)
│   ├── seen.json                     # URL 해시 기반 중복 방지 인덱스 (365일 TTL 정리)
│   ├── sources.json                  # config/sources.yaml → 동적 카테고리·공급원 UI 카탈로그
│   ├── hidden.json                   # 관리자 영구 숨김 기사 ID 목록 (파이프라인 자동 제외)
│   └── items/
│       └── YYYY-MM.json              # 월별 아카이브 데이터
├── docs/
│   ├── ADD_TOPIC.md                  # AI 에이전트용 새 주제 추가 절차서
│   ├── ADD_SOURCE.md                 # AI 에이전트용 새 뉴스 공급원 추가·수정 절차서
│   └── RATING_AND_TIER_PLAN.md       # 공용 별점(1~5점, Last-Write-Wins) & 티어 시스템 계획서
├── src/
│   ├── __init__.py
│   ├── config_loader.py              # sources.yaml 로드 및 스키마 검증
│   ├── collector.py                  # RSS/Atom/RDF/Google News 수집·정규화 + Soft-fail 격리
│   ├── dedup.py                      # URL 정규화·해시 중복 제거·키워드 필터링·상한
│   ├── summarizer.py                 # Gemini 2.5 Flash HTTP 어댑터 + MockSummarizer
│   ├── publisher.py                  # data/*.json 원자적 갱신 + web/feed.xml (RSS 2.0) 생성
│   └── pipeline.py                   # CLI 진입점 (--dry-run, --mock-llm, --fixture, --limit, --site-url)
├── web/
│   ├── index.html                    # GeekNews 스타일 메인 페이지 (noindex, 동적 탭, 관리자 모드)
│   ├── sources.html                  # 카테고리별 등록 뉴스 공급원 정리 페이지
│   ├── styles.css                    # 경량 반응형 + 다크모드 + 관리자/공급원 UI CSS
│   ├── app.js                        # 동적 카테고리·검색·펼침/접기·permalink·관리자 모드
│   ├── sources.js                    # data/sources.json 기반 공급원 페이지 렌더링
│   ├── robots.txt                    # 검색엔진 크롤링 차단 (Disallow: /)
│   └── feed.xml                      # 표준 RSS 2.0 피드 (파이프라인 자동 생성)
└── tests/
    ├── fixtures/
    │   └── sample_feeds.json         # 로컬 오프라인 E2E 검증용 픽스처
    ├── test_dedup.py                 # URL 정규화·중복 제거·키워드 필터 단위 테스트
    ├── test_publisher_rss.py         # JSON 발행·RSS 2.0 XML 생성/이스케이프 테스트
    └── test_pipeline.py              # 로컬 픽스처 + Mock LLM 종단 파이프라인 테스트
```

---

## 7. 단계별 작업 계획 (Phase 1 MVP → Phase 2 텔레그램 알림)

*(범례: 🟢 AI 단독 · 🟡 개입 가능 · ⭕ 허가 필요 · 🔴 직접 수행)*

### 1단계: 사전 의사결정 및 정책 확정 *(확정 완료 — 2026-12-12)*
- ✅ **확정 사항**:
  1. **저장소 공개 여부 & 호스팅**: **GitHub Public 저장소 + GitHub Pages (`$0`)** *(Cloudflare 미사용)* + `noindex`/`robots.txt` 적용
  2. **요약 LLM**: **Gemini 2.5 Flash** (`gemini-2.5-flash`, `GEMINI_API_KEY` 1개만 사용)
  3. **프런트엔드 구성**: **순수 정적 HTML/CSS/JS (빌드리스 Vanilla)** + 표준 RSS 2.0 (`web/feed.xml`)
  4. **수집 주기 및 상한**: **1일 2회** (KST 08:00 · 20:00, UTC `0 23 * * *` / `0 11 * * *`) + 수동 실행, 카테고리당 6~7건(회당 최대 25건)
  5. **알림 분리**: 공개 레포에서 외부 알림 연동·시크릿 전면 제외, `web/feed.xml` 발행으로 Phase 2 홈서버 로컬 구독 대비

### 2단계: 프로젝트 골격 생성 및 GeekNews 스타일 정적 UI MVP 구현
- 🟢 **AI 단독**:
  - 로컬 Git 초기화, `.gitignore`, `.env.example`, `requirements.txt`, `README.md`, `config/sources.yaml`(4개 주제 초기 피드·키워드 정의) 작성
  - `web/` (`index.html`, `styles.css`, `app.js`) 구현: GeekNews 스타일 텍스트 리스트, 카테고리 탭 필터, 키워드 검색, 요약 펼침/접기, 날짜 구분, 다크모드 토글, `#item-<id>` permalink 하이라이트
  - 샘플 목 데이터(`data/latest.json`)를 두고 로컬 HTTP 서버로 렌더링·반응형 레이아웃·콘솔 오류 0건 점검

### 3단계: 수집·중복제거·AI 요약 파이프라인 구현 및 목(Mock) 테스트
- 🟢 **AI 단독**:
  - `src/collector.py`, `src/dedup.py`, `src/summarizer.py`(실 LLM 어댑터 + `--mock-llm` 모드), `src/publisher.py`, `src/pipeline.py` 구현
  - `tests/test_dedup.py`, `tests/test_pipeline.py` 작성 및 실행 (URL 정규화, 중복 차단, 피드 오류 격리, JSON 스키마 검증, 원자적 파일 갱신 확인)
  - 로컬 `--dry-run` 및 `--mock-llm`으로 전체 파이프라인 종단 검증 후 로컬 커밋
- 🟡 **개입 가능**: 초기 `config/sources.yaml`의 RSS 피드 중 접근 차단·형식 변경된 소스가 발견되면 대체 피드 또는 Google News RSS 키워드 방식으로 조정

### 4단계: 원격 저장소 연동 및 GitHub Pages 자동 배포 파이프라인 구축
- 🟢 **AI 단독**: `.github/workflows/collect-and-publish.yml` 및 `.github/workflows/deploy-pages.yml` 작성 (`_site/` 정적 조립 및 자동 배포)
- ⭕ **허가 필요**: Public GitHub 원격 저장소 생성(또는 기존 저장소 연결) 및 `main` 브랜치 최초 `git push`
- 🔴 **직접 수행**:
  - `GEMINI_API_KEY` 발급 및 GitHub Repository Secrets 등록 (1개만 등록)
  - 저장소 `Settings → Pages → Source: GitHub Actions` 활성화
  - (`gh` 토큰에 저장소 생성 권한이 없을 경우) GitHub 웹에서 빈 Public 저장소 생성

### 5단계: 실데이터 첫 수집·요약 발행 및 웹 게시판·RSS 검증
- 🟡 **개입 가능**: 첫 수집 결과의 카테고리별 노이즈·요약 톤(길이·전문용어)·피드 응답률 확인 후 `config/sources.yaml` 키워드 및 프롬프트 미세 조정
- 🔴 **직접 수행**:
  - GitHub Actions `collect-and-publish` 워크플로우 수동 실행(`workflow_dispatch`)으로 실데이터 첫 발행 트리거
  - 배포된 실제 웹 URL(데스크톱·모바일)에서 목록 가독성, 카테고리 필터, 검색, 요약 품질, `robots.txt`, `feed.xml`, `#item-<id>` 앵커 동작 최종 확인

### 6단계: Phase 2 — 동적 주제/공급원 UI · 관리자 모드 · 국내 기술 주제 확장 · 외부 RSS 알림 분리
- 🟢 **AI 단독** *(구현 완료)*:
  - AI 에이전트 표준 절차서([docs/ADD_TOPIC.md](./docs/ADD_TOPIC.md), [docs/ADD_SOURCE.md](./docs/ADD_SOURCE.md)) 작성
  - `data/sources.json` 자동 생성 + 동적 카테고리 탭 + 공급원 정리 페이지(`web/sources.html`) + `seen.json` 365일 TTL 정리
  - 관리자 모드(초기 비밀번호 `1234`, 비밀번호 변경, 로컬 즉시 삭제·복구·`hidden.json` 내보내기·선택 GitHub PAT 영구 커밋) + `data/hidden.json` 파이프라인 제외 연동
  - **5번째 주제 탭 `kr-tech` (`국내 기술`) 신설** — 국내 빅테크 기술 블로그 7곳(토스 테크·우아한형제들·카카오 테크·네이버 D2·LY Corp·당근·컬리) 실측 검증 후 등록
  - 공개 레포 외부의 별도 로컬 구독 스크립트가 `feed.xml`을 읽어 개인 알림을 처리하는 구조로 완전 분리

### 7단계: Phase 2.5 — Gemini API 사용량 모니터링 (`data/usage.json` + 웹 표시)

*(범례: 🟢 AI 단독 · 🟡 개입 가능 · ⭕ 허가 필요 · 🔴 직접 수행)*

무료 티어 RPM/RPD 한도와 429 폴백 발생 추이를 한눈에 추적하기 위해, 파이프라인 실행 시 Gemini API 응답의 `usageMetadata`와 요약 성공/실패 통계를 `data/usage.json`에 누적 기록하고 정적 웹에 노출합니다.

- **수집 지표 (`data/usage.json` 스키마 초안)**:
  - 최근 실행 요약: `run_at`, `model`, `attempted`, `gemini_ok`, `fallback_429`, `fallback_other`, `prompt_tokens`, `candidates_tokens`, `total_tokens`
  - 일별/최근 30일 누적 배열(`daily[]`): 일자별 요청 수·실요약 성공률·429 발생 횟수·총 토큰량(추정 무료 티어 대비 사용률 포함)
- **단계별 구현 계획**:
  1. **1단계 — 파이프라인 메트릭 수집·저장 (`src/summarizer.py`, `src/publisher.py`, `src/pipeline.py`)**
     - 🟢 **AI 단독**: `GeminiSummarizer`가 응답 JSON의 `usageMetadata`(`promptTokenCount`, `candidatesTokenCount`, `totalTokenCount`)와 429/오류 폴백 건수를 집계해 `RunUsageStats` 반환 → `publisher.py`가 `data/usage.json`에 최근 30일 롤링 윈도우로 원자적 갱신 + 단위 테스트 작성
  2. **2단계 — 정적 웹 사용량 패널 표시 (`web/sources.html` 또는 헤더 상태 모달)**
     - 🟢 **AI 단독**: `data/usage.json`을 읽어 최근 실행 실요약 성공률, 429 폴백 건수, 오늘/최근 7일 누적 토큰량을 컴팩트 배지·요약 테이블로 표시(파일 부재 시 graceful skip) + `_site/` 검증
     - 🟡 **개입 가능**: 일일 RPD 임계치 경고 기준(예: 80% 도달 시 주의 표시) 또는 노출 위치(공급원 페이지 상단 vs 관리자 패널) 조정
  3. **3단계 — 배포 및 실측 검증**
     - 🟢 **AI 단독**: `pytest`·정적 검증·`gitleaks` 통과 후 `AGENTS.md` 사전 승인 규칙에 따라 `origin/main` 자동 푸시
     - 🔴 **직접 수행**: 다음 Actions 수집 실행 후 웹 화면에서 실제 토큰량·429 건수 정상 집계 확인

### 8단계: Phase 3 — 공용 별점(1~5점, Last-Write-Wins) & 기사 티어 시스템(S/A/B/C)
- 상세 아키텍처 대안 비교(홈서버 API / Cloudflare Workers / **GitHub Discussions·Giscus 3가지 방안**), 데이터 스키마, 단계별 계획은 [docs/RATING_AND_TIER_PLAN.md](./docs/RATING_AND_TIER_PLAN.md) 참조.
