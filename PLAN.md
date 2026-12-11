# AI 뉴스 자동 수집·요약 웹 게시판 (`ai-news-board`) 계획서

## 1. 프로젝트 개요 및 벤치마크 (`news.hada.io` — GeekNews 스타일)

- **목표**: 관심 있는 4개 핵심 분야의 최신 뉴스·기술 아티클·공식 발표를 주기적으로 자동 수집하고, AI가 핵심 내용을 **3~5줄 한국어 요약**으로 정리해 **GeekNews(`https://news.hada.io/`) 스타일의 초고속·고밀도 정적 웹 게시판**에 자동 게시하는 개인용 뉴스 큐레이션 시스템을 구축합니다. (Phase 2에서 텔레그램 봇 알림으로 확장)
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

### 아키텍처 결론 (플랫폼 중립 설계)

- **초기 MVP는 `data/*.json` + 초경량 정적 웹(`web/index.html`, `styles.css`, `app.js` — 빌드리스 Vanilla)** 구조로 구현합니다. (추후 필요 시 Astro SSG로 무손실 전환 가능)
- 결과물이 순수 정적 디렉토리이므로 **GitHub Pages(Public)**와 **Cloudflare Pages(Private)** 어느 쪽이든 **설정만 바꿔 5분 만에 전환 가능**한 플랫폼 중립 구조를 유지합니다.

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
[4. Publisher] data/items/YYYY-MM.json + data/latest.json + data/seen.json 원자적 갱신
      ↓
[5. Deploy & Notify] Git 커밋 → 정적 사이트 자동 배포 → (Phase 2) 신규 건 텔레그램 알림 푸시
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

## 5. 추후 확장 설계: 텔레그램 봇 알림 (Phase 2)

Phase 1 웹 게시판이 안정적으로 발행되면, 같은 파이프라인의 마지막 단계에 `src/notifier.py`를 연결해 텔레그램 알림을 추가합니다.

- **전송 대상**: 이번 실행에서 새로 요약된 `new_items`만 전송 (`data/notified.json` 또는 실행 결과 컨텍스트로 중복 발송 방지)
- **포맷**: Telegram Bot API `sendMessage` (`parse_mode: "HTML"`, `disable_web_page_preview: true`)
  - 예시 메시지 구성: 카테고리 헤더 + 한국어 제목 + 핵심 2~3줄 요약 + `[게시판에서 보기](https://<site-url>/#item-<id>)` + `[원문]`
- **발송 방식 옵션**:
  - **일일/반일 다이제스트(권장)**: 수집 직후(예: KST 08:05, 20:05) 카테고리별 묶음 메시지로 발송해 알림 피로도 최소화
  - **포럼 토픽 분기(선택)**: 필요 시 `TELEGRAM_THREAD_ID`를 지정해 전용 텔레그램 토픽으로 전송
- **안정성 및 보안**:
  - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`는 GitHub Actions Secrets(또는 로컬 `.env`)로만 주입하고 절대 로그·레포에 노출하지 않음
  - 텔레그램 API 일시 오류 시 웹 게시판 커밋·배포는 그대로 성공 처리(Soft-fail)하고 경고만 기록

---

## 6. 예정 디렉터리 구조 (`projects/ai-news-board/`)

```text
ai-news-board/
├── .github/
│   └── workflows/
│       ├── collect-and-publish.yml   # 스케줄/수동 수집 → 요약 → data/ 커밋 (→ 알림)
│       └── deploy-pages.yml          # GitHub Pages 정적 배포 (Cloudflare 사용 시 선택 비활성)
├── .gitignore                        # .env, __pycache__, .venv 등 제외
├── .env.example                      # 필요한 API 키·옵션 환경변수 템플릿
├── PLAN.md                           # 프로젝트 상세 계획서 (본 문서)
├── README.md                         # 구조·로컬 실행·배포·소스 추가 가이드
├── requirements.txt                  # 경량 Python 의존성 (feedparser, PyYAML 등)
├── config/
│   └── sources.yaml                  # 4개 카테고리별 RSS/피드·키워드 필터·상한 설정
├── data/
│   ├── latest.json                   # 최근 요약 항목 (웹 초기 로딩용)
│   ├── seen.json                     # URL 해시 기반 중복 방지 인덱스
│   └── items/
│       └── YYYY-MM.json              # 월별 아카이브 데이터
├── src/
│   ├── __init__.py
│   ├── config_loader.py              # sources.yaml 로드 및 검증
│   ├── collector.py                  # RSS/Atom/Google News 피드 수집·정규화
│   ├── dedup.py                      # URL 정규화·해시 중복 제거·키워드 필터링
│   ├── summarizer.py                 # LLM 추상화 (Gemini / OpenAI / Mock) & JSON 검증
│   ├── publisher.py                  # latest.json / items/YYYY-MM.json / seen.json 갱신
│   ├── notifier.py                   # (Phase 2) 텔레그램 봇 알림 발송 모듈
│   └── pipeline.py                   # CLI 진입점 (--dry-run, --mock-llm, --limit 지원)
├── web/
│   ├── index.html                    # GeekNews 스타일 메인 페이지 (빌드리스 정적)
│   ├── styles.css                    # 경량 반응형 + 다크모드 CSS
│   └── app.js                        # 필터·검색·펼침/접기·permalink(#item-id) 렌더링
└── tests/
    ├── test_dedup.py                 # URL 정규화·중복 제거·키워드 필터 단위 테스트
    ├── test_pipeline.py              # Mock 피드 + Mock LLM 엔드투엔드 파이프라인 테스트
    └── test_notifier.py              # (Phase 2) 텔레그램 메시지 포맷·실패 격리 테스트
```

---

## 7. 단계별 작업 계획 (Phase 1 MVP → Phase 2 텔레그램 알림)

*(범례: 🟢 AI 단독 · 🟡 개입 가능 · ⭕ 허가 필요 · 🔴 직접 수행)*

### 1단계: 사전 의사결정 및 정책 확정
- 🟡 **개입 가능**: 아래 4개 운영 옵션을 사용자가 선택·확정
  1. **저장소 공개 여부 & 호스팅**: `Public + GitHub Pages` (권장, $0) vs `Private + Cloudflare Pages` (비공개 유지, $0)
  2. **요약 LLM**: `Gemini API (gemini-2.5-flash)` (권장) vs OpenAI/Anthropic API vs 홈서버 로컬 `agy`
  3. **프런트엔드 구성**: `순수 정적 HTML/CSS/JS(빌드리스)` (권장) vs Astro SSG
  4. **수집 주기 및 상한**: 기본 1일 2회(KST 08:00 · 20:00), 카테고리당 최대 5~8건(회당 최대 25건)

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

### 4단계: 원격 저장소 연동 및 정적 호스팅 자동 배포 파이프라인 구축
- 🟢 **AI 단독**: `.github/workflows/collect-and-publish.yml` 및 선택된 호스팅용 배포 워크플로우/가이드 작성 (GitHub Pages Actions 또는 Cloudflare Pages 연결 가이드)
- ⭕ **허가 필요**: GitHub 원격 저장소 생성(또는 기존 저장소 연결) 및 `main` 브랜치 최초 `git push`
- 🔴 **직접 수행**:
  - 선택한 LLM의 API 키 발급 및 GitHub Repository Secrets 등록 (예: `GEMINI_API_KEY`)
  - (GitHub Pages 선택 시) 저장소 `Settings → Pages → Source: GitHub Actions` 활성화
  - (Cloudflare Pages 선택 시) Cloudflare 대시보드에서 Private GitHub 저장소 연결 및 출력 디렉터리 지정
  - (`gh` 토큰에 저장소 생성 권한이 없을 경우) GitHub 웹에서 빈 저장소 생성

### 5단계: 실데이터 첫 수집·요약 발행 및 웹 게시판 검증
- 🟡 **개입 가능**: 첫 수집 결과의 카테고리별 노이즈·요약 톤(길이·전문용어)·피드 응답률 확인 후 `config/sources.yaml` 키워드 및 프롬프트 미세 조정
- 🔴 **직접 수행**:
  - GitHub Actions `collect-and-publish` 워크플로우 수동 실행(`workflow_dispatch`)으로 실데이터 첫 발행 트리거
  - 배포된 실제 웹 URL(데스크톱·모바일)에 접속해 목록 가독성, 카테고리 필터, 검색, 요약 품질, 원문 링크, `#item-<id>` 앵커 동작 최종 확인

### 6단계: Phase 2 — 텔레그램 알림 봇 연동
- 🟢 **AI 단독**:
  - `src/notifier.py` 구현(신규 요약 건만 HTML 포맷으로 묶음/다이제스트 발송, 웹 게시판 `#item-<id>` permalink 첨부, 실패 시 웹 배포 비차단) 및 `tests/test_notifier.py` 단위 테스트 작성
  - `collect-and-publish.yml`에 알림 단계 조건부 연결(시크릿 미설정 시 자동 스킵)
- ⭕ **허가 필요**: Phase 2 변경 사항 원격 저장소 `git push`
- 🔴 **직접 수행**:
  - `@BotFather`에서 알림용 봇 생성(또는 기존 봇/채널/토픽 결정) 및 `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`(필요 시 `TELEGRAM_THREAD_ID`)를 GitHub Secrets에 등록
  - 수동 실행 후 실제 텔레그램 채팅방에서 알림 수신 및 웹 게시판 permalink 이동 확인
