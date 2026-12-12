# AI 에이전트 표준 절차서: 새 뉴스 공급원 추가·수정 (`ADD_SOURCE.md`)

이 문서는 AI 에이전트 또는 운영자가 `config/sources.yaml`에 **새 RSS/Atom/Google News 공급원을 추가하거나 기존 소스의 키워드 필터·활성 상태를 조정**할 때 따르는 표준 절차입니다.

---

## 1. 공급원 스키마 정의 (`config/sources.yaml`)

각 카테고리(`categories.<cat_key>.sources[]`) 항목은 아래 필드를 가집니다.

| 필드 | 필수 | 허용 값 / 규칙 | 설명 |
| :--- | :---: | :--- | :--- |
| `id` | O | 영문 소문자·숫자·하이픈 (`a-z0-9-`), **전체 YAML 유일** | 중복 시 `ConfigError` 발생 |
| `name` | O | 비어 있지 않은 문자열 | 게시판·공급원 페이지·RSS에 표시되는 출처명 |
| `url` | O | `http://` 또는 `https://` 유효 URL | RSS 2.0 / Atom 1.0 / RDF 1.0 / Google News RSS |
| `type` | O | `rss` \| `atom` \| `google_news_rss` | 피드 유형 표기 (파서는 자동 감지) |
| `lang` | O | `ko` \| `en` \| `ja` | 원문 언어 배지 및 요약 프롬프트 힌트 |
| `enabled` | O | `true` \| `false` | 장애 피드는 삭제 대신 `false`로 안전 비활성화 가능 |
| `require_filter` | O | `true` \| `false` | `true`면 `include_keywords`(비어있으면 카테고리 기본값) 중 1개 이상 일치해야 수집 |
| `include_keywords` | O | 문자열 배열 (`[]` 허용) | 대소문자 구분 없는 부분 일치(제목 + 요약 본문) |
| `exclude_keywords` | O | 문자열 배열 (`[]` 허용) | 1개라도 일치하면 즉시 제외 (`global_exclude_keywords` + 카테고리 제외어와 합집합) |
| `note` | 권장 | 한 줄 설명 | 공급원 페이지(`sources.html`)에 노출되는 선정 이유/필터 설명 |

---

## 2. 필터 전략 가이드 (노이즈 최소화)

1. **전문 1차 매체/공식 블로그** (예: Simon Willison, OpenAI News, PANORA)
   - `require_filter: false`로 두고, 잡음 패턴(예: 굿즈 홍보, 알파/베타 릴리스)만 `exclude_keywords`에 추가합니다.
2. **종합 테크·게임·뉴스 매체** (예: Hacker News, 4Gamer, ITmedia NEWS, The Verge)
   - 반드시 `require_filter: true`로 설정하고, 해당 카테고리에 부합하는 `include_keywords`를 명시합니다.
3. **공식 RSS가 없는 매체 / 국내·일본 키워드 보강**
   - `type: "google_news_rss"`를 사용합니다.
   - 한국어: `https://news.google.com/rss/search?q=<URL인코딩쿼리>&hl=ko&gl=KR&ceid=KR:ko`
   - 일본어: `https://news.google.com/rss/search?q=<URL인코딩쿼리>&hl=ja&gl=JP&ceid=JP:ja`
   - 영어: `https://news.google.com/rss/search?q=<URL인코딩쿼리>&hl=en-US&gl=US&ceid=US:en`

---

## 3. 추가 및 검증 절차

### Step 1. `config/sources.yaml` 편집

대상 카테고리의 `sources:` 배열에 항목을 추가하거나 기존 항목의 `include_keywords`/`exclude_keywords`/`enabled`를 수정합니다.

### Step 2. 스키마 검증 & `data/sources.json` 갱신

```bash
python -m src.pipeline --rebuild-feed-only
```

- `config_loader.py`가 YAML 문법, 필수 키, 중복 ID, URL 형식, `type`/`lang` 유효성을 즉시 검사합니다.
- 통과 시 `data/sources.json`이 갱신되어 `web/sources.html`에 새 공급원이 즉시 노출됩니다.

### Step 3. 개별 피드 파싱 실측 검증 (네트워크 허용 환경)

새 URL이 실제로 RSS/Atom/RDF로 정상 파싱되는지 1회 확인합니다(외부 LLM API 호출 없음):

```bash
python - <<'PY'
from src.config_loader import load_sources_config
from src.collector import fetch_feed_bytes, parse_feed_xml

cfg = load_sources_config("config/sources.yaml")
target_id = "여기에_추가한_source_id"
for cat_key, cat in cfg.categories.items():
    for src in cat.sources:
        if src.id == target_id:
            raw = fetch_feed_bytes(src.url, cfg.defaults.feed_timeout_sec, cfg.defaults.user_agent)
            entries = parse_feed_xml(raw, src, cat_key)
            print(f"[OK] {src.id}: {len(entries)} entries fetched")
            for e in entries[:3]:
                print(" -", e.published_at, e.title)
PY
```

> 파싱 건수가 0건이거나 HTTP 403/404가 발생하면 `enabled: false`로 비활성화하거나 `google_news_rss` (`site:<domain>`) 방식으로 대체하세요.

### Step 4. 테스트 & 드라이런 확인

```bash
pytest -v
python -m src.pipeline --fixture tests/fixtures/sample_feeds.json --mock-llm --dry-run --max-age-hours 0
```

### Step 5. 커밋 전 체크리스트

- [ ] `source.id` 중복 없음, `url`이 `http(s)`이며 추적 파라미터 없음
- [ ] 종합 매체에 `require_filter: true`와 적절한 `include_keywords`가 지정되었는가?
- [ ] `data/sources.json` 재생성 완료 (`web/sources.html` 노출 확인)
- [ ] `pytest -v` 통과 및 시크릿 검사 훅 통과 (`--no-verify` 금지)
