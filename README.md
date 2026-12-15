# AI News Board (`ai-news-board`)

관심 분야 4개(웹개발×AI, 인터넷 스트리밍 플랫폼, 대형 버튜버 MCN, AI 대기업 동향)의 최신 소식을 자동 수집하고, **Gemini 2.5 Flash**로 핵심 내용을 3~5줄 한국어 요약으로 정리해 **GeekNews(`news.hada.io`) 스타일의 초경량 정적 웹 게시판**과 **표준 RSS 2.0 피드(`feed.xml`)**로 자동 발행하는 개인용 뉴스 큐레이션 프로젝트입니다.

> 상세 설계 및 단계별 계획은 [PLAN.md](./PLAN.md)를 참조하세요.

## 확정 운영 아키텍처

| 항목 | 확정 내용 |
| :--- | :--- |
| **저장소 & 호스팅** | GitHub **Public** 저장소 + **GitHub Pages** (`$0`) |
| **검색 노출 최소화** | `<meta name="robots" content="noindex, nofollow">` + `robots.txt` (`Disallow: /`) |
| **요약 LLM** | **Gemini 2.5 Flash** (`gemini-2.5-flash`, `GEMINI_API_KEY` Secret 1개만 사용) |
| **프런트엔드** | 빌드리스 정적 HTML/CSS/Vanilla JS (`web/`) |
| **수집 주기** | GitHub Actions 하루 2회 (KST 08:00 · 20:00, UTC `0 23 * * *` / `0 11 * * *`) + 수동 실행 |
| **외부 알림 연동 (Phase 2)** | 공개 레포에 알림 코드/시크릿을 두지 않고 **`web/feed.xml` (RSS 2.0)**만 발행 → 홈서버 로컬 별도 스크립트가 RSS 구독 |

## 다루는 5개 카테고리

| 코드 | 카테고리명 | 주요 범위 |
| :--- | :--- | :--- |
| `web-ai` | 웹개발 × AI | 프론트/백엔드, UI/UX 디자인, 리팩토링·유지보수, QA/E2E 자동화, 코딩 에이전트·MCP |
| `streaming` | 스트리밍 플랫폼 | 치지직, SOOP, YouTube Live, Twitch, Kick, 니코니코, TwitCasting, OPENREC 등 국내·해외·일본 플랫폼 동향 |
| `vtuber-mcn` | 버튜버 MCN | COVER(홀로라이브), ANYCOLOR(니지산지), Brave group(VSPO!), 스텔라이브, 왁타버스/이세계아이돌 등 대형 MCN·IR·프로젝트 동향 |
| `ai-bigtech` | AI 대기업 | OpenAI, Anthropic, Google DeepMind, Meta AI, xAI, Microsoft, NVIDIA 등 프론티어 모델·인프라·거시 동향 |
| `kr-tech` | 국내 기술 | 토스 테크, 우아한형제들, 카카오 테크, 네이버 D2, LY Corp, 당근, 컬리 등 국내 빅테크 기술 블로그 실무 동향 |
| `jp-tech` | 일본 기술 | LY Corp, CyberAgent, Mercari, DeNA, LayerX, ZOZO, Classmethod, Zenn 등 일본 IT 기업 테크 블로그 및 개발자 트렌드 |
| `geeknews` | 긱뉴스 | GeekNews 중 QA·테스트·CI/CD·개발방법론·AI 활용 개발 키워드 엄선 토픽 |

## 디렉터리 구조

```text
ai-news-board/
├── .github/workflows/
│   ├── collect-and-publish.yml   # 하루 2회 수집·요약 → data/ & web/feed.xml 커밋
│   └── deploy-pages.yml          # _site/ 조립(web/* + data/) → GitHub Pages 배포
├── config/
│   └── sources.yaml              # 4개 카테고리 RSS/Atom/Google News 피드 및 키워드 필터 설정
├── data/
│   ├── latest.json               # 최근 요약 목록 JSON (웹 초기 로딩용)
│   ├── seen.json                 # URL 해시 기반 중복 방지 인덱스 (365일 TTL 정리)
│   ├── sources.json              # config/sources.yaml 기반 동적 카테고리·공급원 카탈로그
│   ├── hidden.json               # 관리자 영구 숨김 기사 ID 목록 (발행 시 자동 제외)
│   └── items/YYYY-MM.json        # 월별 아카이브 데이터
├── docs/
│   ├── ADD_TOPIC.md              # AI 에이전트용 새 주제 추가 절차서
│   ├── ADD_SOURCE.md             # AI 에이전트용 새 뉴스 공급원 추가 절차서
│   └── RATING_AND_TIER_PLAN.md   # 공용 별점(1~5점) & 티어 시스템 검토·계획서
├── src/
│   ├── config_loader.py          # sources.yaml 로드 및 스키마 검증
│   ├── collector.py              # RSS 2.0 / Atom / RDF / Google News 수집 + Soft-fail 격리
│   ├── dedup.py                  # URL 정규화·해시 ID·seen.json 중복 제거·키워드 필터·상한
│   ├── summarizer.py             # Gemini 2.5 Flash HTTP 어댑터 + MockSummarizer
│   ├── publisher.py              # data/*.json 원자적 갱신 + web/feed.xml (RSS 2.0) 생성
│   └── pipeline.py               # CLI 진입점 (--dry-run, --mock-llm, --fixture, --limit, --site-url)
├── web/
│   ├── index.html                # GeekNews 스타일 정적 UI (noindex, 동적 탭, 관리자 모드)
│   ├── sources.html              # 카테고리별 등록 뉴스 공급원 정리 페이지
│   ├── styles.css                # 고밀도 텍스트 레이아웃 + 반응형 + 다크모드 CSS
│   ├── app.js                    # 동적 카테고리(?cat=), 검색, 요약 토글, permalink, 관리자 모드
│   ├── sources.js                # data/sources.json 기반 공급원 페이지 렌더링
│   ├── robots.txt                # 검색엔진 크롤링 차단 (Disallow: /)
│   └── feed.xml                  # 표준 RSS 2.0 피드 (파이프라인 자동 생성)
└── tests/
    ├── test_dedup.py             # URL 정규화·중복 제거·키워드 필터 단위 테스트
    ├── test_publisher_rss.py     # JSON 발행·RSS 2.0 XML 스키마·이스케이프 테스트
    └── test_pipeline.py          # 로컬 픽스처 + Mock LLM 종단 파이프라인 테스트
```

## 로컬 실행 가이드

### 1) 웹 게시판 미리보기 (빌드 불필요)

```bash
cd /home/sonbv/workspace/projects/ai-news-board
python3 -m http.server 8080 --bind 127.0.0.1
```

- 전체 목록: `http://127.0.0.1:8080/web/`
- 특정 카테고리: `http://127.0.0.1:8080/web/?cat=web-ai`
- 뉴스 공급원 페이지: `http://127.0.0.1:8080/web/sources.html`
- RSS 2.0 피드: `http://127.0.0.1:8080/web/feed.xml`
- 크롤링 차단 규칙: `http://127.0.0.1:8080/web/robots.txt`

> `web/app.js`와 `web/sources.js`는 로컬 `/web/` 경로에서는 `../data/`를, GitHub Pages `_site/` 배포 루트에서는 `./data/`를 자동 선택합니다.
>
> **관리자 모드**: 상단 `관리자` 버튼에서 화이트리스트(`config/rating_whitelist.json`)에 등록된 GitHub 계정의 Fine-grained PAT로 로그인하면 별점 1클릭 기록(`Discussions: R/W`) 및 기사 삭제·`data/hidden.json` 원격 커밋(`Contents: R/W`) 기능이 활성화됩니다. 입력한 PAT는 현재 브라우저(`localStorage` 또는 공용 PC용 `sessionStorage`)에만 저장되며 로그아웃 시 즉시 삭제됩니다.

### 2) 수집·요약·RSS 파이프라인 실행

```bash
# 의존성 설치 (Python 3.12 권장)
pip install -r requirements.txt

# 로컬 픽스처 + Mock LLM 드라이런 (외부 네트워크·API 키 불필요)
python -m src.pipeline --fixture tests/fixtures/sample_feeds.json --mock-llm --dry-run

# 실제 수집 + Gemini 2.5 Flash 요약 (GEMINI_API_KEY 필요)
export GEMINI_API_KEY="your_key"
python -m src.pipeline --limit 12 --site-url "https://<username>.github.io/ai-news-board"

# 기존 data/latest.json 기준 web/feed.xml만 재생성
python -m src.pipeline --rebuild-feed-only
```

### 3) 테스트 실행

```bash
pytest -v
```

## GitHub Pages 배포 설정 (최초 1회)

1. GitHub에서 **Public** 저장소(`ai-news-board`) 생성 및 `main` 브랜치 푸시
2. 저장소 `Settings → Secrets and variables → Actions`에 **`GEMINI_API_KEY`** 시크릿 1개 등록
3. 저장소 `Settings → Pages → Build and deployment → Source`를 **`GitHub Actions`**로 변경
4. Actions 탭에서 `Collect and Publish News`를 수동 실행(`workflow_dispatch`)해 첫 실데이터 발행 및 자동 Pages 배포 확인

## 보안 수칙

- `.env` 파일 및 실제 `GEMINI_API_KEY`는 절대 Git에 커밋하지 않습니다.
- 공개 저장소에는 텔레그램 토큰·Chat ID·알림 코드를 포함하지 않습니다.
