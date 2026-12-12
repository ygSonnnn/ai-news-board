# AI News Board (`ai-news-board`) — 에이전트 작업 지침

이 디렉터리(`/home/sonbv/workspace/projects/ai-news-board`)는 **GeekNews 스타일 AI 뉴스 자동 수집·요약 정적 웹 게시판** 프로젝트입니다.

## 확정 아키텍처 (1단계 확정, 2026-12-12)

- **저장소 & 호스팅**: GitHub **Public** 레포 + **GitHub Pages** (`$0`, Cloudflare 미사용)
- **검색 노출 최소화**: `web/index.html`에 `<meta name="robots" content="noindex, nofollow">` + `web/robots.txt` (`Disallow: /`) 유지
- **공개 레포 텔레그램 완전 분리**: 이 공개 저장소에는 텔레그램 봇 코드(`notifier.py`), 토큰, Chat ID, Secrets를 일절 포함하지 않습니다. 대신 표준 **RSS 2.0 피드(`web/feed.xml`)**를 자동 발행하며, 추후 Phase 2 알림은 홈서버 로컬의 별도 스크립트가 `feed.xml`을 구독해 처리합니다.
- **요약 LLM**: **Gemini 2.5 Flash** (`gemini-2.5-flash`, `GEMINI_API_KEY` Secret 1개만 사용)
- **프런트엔드**: 빌드리스 순수 정적 HTML/CSS/Vanilla JS (`web/`)
- **수집 주기**: GitHub Actions 하루 2회(KST 08:00 / 20:00, UTC `0 23 * * *` · `0 11 * * *`) + 수동 실행(`workflow_dispatch`)

## 핵심 개발 원칙

1. **선언적 소스 관리**
   - 수집 대상 피드, 포함/제외 키워드, 회당 상한은 코드에 하드코딩하지 않고 `config/sources.yaml`에서 관리합니다.
   - 개별 피드 장애가 전체 파이프라인을 중단시키지 않도록 실패 격리(Soft-fail) 원칙을 지킵니다.
2. **데이터 스키마 & RSS 일관성**
   - `data/latest.json`, `data/items/YYYY-MM.json`, `data/seen.json`은 `PLAN.md` 규격을 따르며, 발행 시 표준 RSS 2.0 `web/feed.xml`을 함께 원자적으로 갱신합니다.
   - 모든 항목은 고유 `id` (`sha256(normalized_url)[:12]`)를 가지며, 웹 UI의 `#item-<id>` permalink와 `feed.xml` 링크가 1:1 매칭되어야 합니다.
3. **보안 및 Git 안전 규칙**
   - `.env` 파일 및 실제 `GEMINI_API_KEY`는 절대 코드·로그·응답·커밋에 포함하지 않습니다.
   - 공개 레포이므로 개인 식별 정보·내부 호스트 경로·텔레그램 토큰/Chat ID 등을 커밋하지 않습니다.
   - Git 커밋·푸시 시 전역 시크릿 점검 훅(`~/.config/git/hooks`, `gitleaks` 포함)을 `--no-verify`(`-n`)로 절대 우회하지 않습니다.
   - **사전 승인된 자동 푸시 규칙 (2026-12-12 확정)**: 단위 테스트(`pytest`), 정적 검증 및 전역 `gitleaks` pre-commit/pre-push 훅을 모두 통과한 비민감 변경분은 별도 재승인 없이 `origin/main` 자동 `git push`를 허용합니다. (`--no-verify` 절대 금지, 시크릿·텔레그램 정보 0건 필수)
   - GitHub Secrets 등록, 저장소 설정 변경, 파괴적 작업 등 `🔴 직접 수행` / 위험 작업은 사용자 명시 승인 없이 실행하지 않습니다.
4. **오케스트레이터 협업 규약**
   - 오케스트레이터와 연계된 워커 세션에서는 `/home/sonbv/workspace/_shared/orchestrator/README.md`의 단일 작성자 원칙을 준수합니다.
   - 쓰기 허용 리포트는 `/home/sonbv/workspace/_shared/orchestrator/reports/ai-news-board.md`뿐이며, `orders/*`, `STATUS.md`, 타 프로젝트 리포트, 루트 `~/workspace/TODO.md`는 수정하지 않습니다.
