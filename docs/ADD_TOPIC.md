# AI 에이전트 표준 절차서: 새 주제(카테고리) 추가 (`ADD_TOPIC.md`)

이 문서는 AI 에이전트 또는 운영자가 `ai-news-board`에 **새로운 뉴스 주제(카테고리)**를 안전하고 일관되게 추가할 때 따르는 표준 절차입니다.

> **핵심 장점 (동적 카테고리 구조)**: `web/app.js`와 `web/sources.js`는 `data/sources.json`에서 카테고리 목록을 동적으로 로드합니다. 따라서 원칙적으로 `config/sources.yaml` 수정 + 파이프라인 메타데이터 재생성만으로 프런트엔드 탭·배지·공급원 페이지가 자동 반영됩니다.

---

## 1. 사전 네이밍 & 스키마 규칙

| 항목 | 규칙 | 예시 |
| :--- | :--- | :--- |
| **카테고리 키 (`key`)** | 영문 소문자 + 하이픈(`a-z0-9-`), 3~24자, 기존 키와 중복 금지 | `cloud-devops`, `indie-games` |
| **`label_ko`** | 탭과 공급원 페이지에 노출할 한국어 전체 라벨 (간결하게) | `클라우드 · DevOps` |
| **`short_label`** | 기사 목록 배지·RSS 제목 `[배지]`에 들어갈 짧은 라벨 (2~8자 권장) | `클라우드` |
| **`description`** | 주제가 다루는 범위 한 줄 설명 | `AWS·K8s·인프라 자동화·장애 회고 동향` |
| **`max_items_per_run`** | 1회 실행당 해당 카테고리 최대 요약 상한 (권장 `4~7`) | `5` |
| **배지 색상 (`color` 선택)** | 미지정 시 `web/app.js`가 안정적 해시 팔레트(`palette-0`~`palette-5`)를 자동 배정. 명시 색상 지정 원하면 `web/styles.css`에 `.cat-badge--<key>` 추가 가능 | `palette-4` 또는 CSS 클래스 |

---

## 2. 단계별 추가 절차

### Step 1. `config/sources.yaml`에 카테고리 블록 추가

`categories:` 하단에 새 카테고리 키와 초기 공급원(최소 2개 이상 권장)을 추가합니다.

```yaml
categories:
  # ... 기존 카테고리 ...

  cloud-devops:
    label_ko: "클라우드 · DevOps"
    short_label: "클라우드"
    description: "AWS·Kubernetes·관측성·CI/CD·인프라 자동화 핵심 기술 동향"
    max_items_per_run: 5
    default_include_keywords:
      - "aws"
      - "kubernetes"
      - "k8s"
      - "docker"
      - "terraform"
      - "devops"
      - "observability"
    default_exclude_keywords:
      - "webinar"
      - "certification exam"
    sources:
      - id: "aws-news-blog"
        name: "AWS News Blog"
        url: "https://aws.amazon.com/blogs/aws/feed/"
        type: "rss"
        lang: "en"
        enabled: true
        require_filter: false
        include_keywords: []
        exclude_keywords: []
        note: "AWS 공식 신규 서비스·아키텍처 발표"
```

> 공급원 세부 규칙(`type`, `lang`, `require_filter`, Google News RSS 구성법)은 [ADD_SOURCE.md](./ADD_SOURCE.md)를 참조하세요.

### Step 2. (선택) 전용 배지 색상 커스터마이징

기본 해시 팔레트 대신 고유 색상을 지정하고 싶다면 `web/styles.css`의 `:root` 및 `:root[data-theme="dark"]`에 변수와 `.cat-badge--<key>` 클래스를 추가합니다. (생략해도 자동 폴백 배지가 정상 표시됩니다.)

### Step 3. `data/sources.json` 및 `web/feed.xml` 재생성

```bash
python -m src.pipeline --rebuild-feed-only
```

이 명령은 `config/sources.yaml` 스키마를 검증하고 `data/sources.json`(웹 카테고리 탭·공급원 페이지 데이터)과 `web/feed.xml`을 즉시 갱신합니다.

### Step 4. 검증 (필수)

1. **단위·통합 테스트 실행**:
   ```bash
   pytest -v
   ```
2. **오프라인 픽스처 드라이런**:
   ```bash
   python -m src.pipeline --fixture tests/fixtures/sample_feeds.json --mock-llm --dry-run --max-age-hours 0
   ```
3. **로컬 웹 UI 확인**:
   ```bash
   python3 -m http.server 8080 --bind 127.0.0.1
   ```
   - `http://127.0.0.1:8080/web/` 상단 카테고리 탭에 새 주제가 표시되는지 확인
   - `http://127.0.0.1:8080/web/?cat=<new-key>` URL 쿼리 동기화 확인
   - `http://127.0.0.1:8080/web/sources.html` 공급원 페이지에 새 주제 섹션과 소스가 표시되는지 확인

### Step 5. 커밋 전 최종 체크리스트

- [ ] `config/sources.yaml`의 모든 `source.id`가 전체 카테고리 통틀어 유일한가?
- [ ] `defaults.max_total_items_per_run` (기본 25) 대비 카테고리 합계 상한이 과도한 API 호출을 유발하지 않는가?
- [ ] `data/sources.json`이 최신 `config/sources.yaml`과 동기화되었는가?
- [ ] `pytest -v` 100% 통과 및 `gitleaks` 시크릿 훅 통과(`--no-verify` 금지)
- [ ] 원격 `git push` 전 사용자 확인/승인 여부 준수
