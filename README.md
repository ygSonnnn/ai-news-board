# AI News Board (`ai-news-board`)

관심 분야 4개(웹개발×AI, 인터넷 스트리밍 플랫폼, 대형 버튜버 MCN, AI 대기업 동향)의 최신 소식을 자동 수집하고, AI로 핵심 내용을 3~5줄 한국어 요약으로 정리해 **GeekNews(`news.hada.io`) 스타일의 초경량 정적 웹 게시판**에 게시하는 개인용 뉴스 큐레이션 프로젝트입니다.

> 상세 설계 및 단계별 계획은 [PLAN.md](./PLAN.md)를 참조하세요.

## 다루는 4개 카테고리

| 코드 | 카테고리명 | 주요 범위 |
| :--- | :--- | :--- |
| `web-ai` | 웹개발 × AI | 프론트/백엔드, UI/UX 디자인, 리팩토링·유지보수, QA/E2E 자동화, 코딩 에이전트·MCP |
| `streaming` | 스트리밍 플랫폼 | 치지직, SOOP, YouTube Live, Twitch, Kick, 니코니코, TwitCasting, OPENREC 등 국내·해외·일본 플랫폼 동향 |
| `vtuber-mcn` | 버튜버 MCN | COVER(홀로라이브), ANYCOLOR(니지산지), Brave group(VSPO!), 스텔라이브, 왁타버스/이세계아이돌 등 대형 MCN·IR·프로젝트 동향 |
| `ai-bigtech` | AI 대기업 | OpenAI, Anthropic, Google DeepMind, Meta AI, xAI, Microsoft, NVIDIA 등 프론티어 모델·인프라·거시 동향 |

## 디렉터리 구조

```text
ai-news-board/
├── PLAN.md                 # 상세 설계 및 단계별 계획서
├── AGENTS.md               # 프로젝트 전용 에이전트 작업 규칙
├── README.md               # 프로젝트 안내 및 로컬 실행 가이드
├── requirements.txt        # Python 수집·요약 파이프라인 의존성
├── .env.example            # API 키 및 실행 옵션 템플릿
├── config/
│   └── sources.yaml        # 4개 카테고리 RSS/공식/Google News 피드 및 키워드 필터 설정
├── data/
│   └── latest.json         # 최신 요약 목록 JSON (현재 2단계 샘플 목 데이터 포함)
└── web/
    ├── index.html          # GeekNews 스타일 빌드리스 정적 메인 페이지
    ├── styles.css          # 고밀도 텍스트 레이아웃 + 반응형 + 다크모드 CSS
    └── app.js              # 카테고리 탭(?cat=), 실시간 검색, 요약 토글, #item-<id> 하이라이트
```

> 3단계에서 `src/`(수집·중복제거·요약·발행 파이프라인)와 `tests/`, 4단계에서 `.github/workflows/`가 추가됩니다.

## 로컬 미리보기 실행 (빌드 불필요)

별도 Node.js/프론트엔드 빌드 없이 Python 표준 라이브러리 HTTP 서버로 즉시 확인할 수 있습니다.

```bash
cd /home/sonbv/workspace/projects/ai-news-board
python3 -m http.server 8080 --bind 127.0.0.1
```

브라우저에서 아래 주소로 접속합니다.

- 전체 목록: `http://127.0.0.1:8080/web/`
- 특정 카테고리 바로가기: `http://127.0.0.1:8080/web/?cat=web-ai`
- 특정 기사 Permalink 테스트: `http://127.0.0.1:8080/web/#item-a1b2c3d4e501`

### 데이터 경로 호환성 (플랫폼 중립 설계)

- 프로젝트 루트에서 `/web/`으로 열면 자동으로 `../data/latest.json`을 로드합니다.
- GitHub Pages / Cloudflare Pages 배포 시 `web/` 파일과 `data/` 디렉터리를 같은 정적 루트에 배치하면 자동으로 `./data/latest.json`을 로드합니다.

## 주요 UI 기능

- **텍스트 중심 고밀도 리스트**: 번호, 카테고리 배지, 한국어 제목, 원문 도메인, 3~5줄 핵심 요약, 한 줄 시사점, 출처·시각·태그·원문 새 탭 링크
- **카테고리 탭 & URL 동기화**: `전체` + 4개 주제 탭 즉시 전환 및 `?cat=<category>` 쿼리 동기화
- **실시간 검색**: 제목(한국어/원문), 요약, 시사점, 출처, 태그 대상 즉시 필터링 (키보드 `/` 단축키 지원)
- **요약 펼침/접기**: 항목별 개별 토글 및 상단 `전체 펼치기 / 전체 접기` 일괄 전환
- **날짜별 구분**: 오늘 / 어제 / `YYYY-MM-DD (요일)` 자동 그룹핑
- **Permalink (`#item-<id>`)**: 진입 시 해당 카테고리로 자동 전환(필요 시), 요약 펼침, 부드러운 스크롤 및 하이라이트 표시 + 링크 복사 버튼
- **다크모드 & 읽음 표시**: 시스템 테마 자동 연동 + 수동 전환 및 읽은 기사 흐림 표시(`localStorage` 저장)

## 소스 관리 (`config/sources.yaml`)

모든 RSS/Atom/Google News 피드와 포함·제외 키워드, 회당 수집 상한은 `config/sources.yaml`에서 선언적으로 관리합니다. 새로운 매체를 추가하거나 노이즈 키워드를 차단할 때 코드를 수정하지 않고 YAML만 편집하면 됩니다.

## 보안 수칙

- `.env` 파일 및 실제 API 키/토큰은 절대 Git에 커밋하지 않습니다.
- 1단계 사전 의사결정 및 사용자 승인 전에는 원격 저장소 생성·푸시 및 외부 배포를 수행하지 않습니다.
