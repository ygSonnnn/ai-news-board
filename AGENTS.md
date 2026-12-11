# AI News Board (`ai-news-board`) — 에이전트 작업 지침

이 디렉터리(`/home/sonbv/workspace/projects/ai-news-board`)는 **GeekNews 스타일 AI 뉴스 자동 수집·요약 정적 웹 게시판** 프로젝트입니다.

## 핵심 원칙

1. **계획서 및 단계 준수**
   - 작업 기준은 [PLAN.md](./PLAN.md)를 따릅니다.
   - 1단계 사전 의사결정(저장소 공개·호스팅, 요약 LLM, 프런트 구성, 수집 주기/상한) 확정 전까지는 **플랫폼 중립 구조**(빌드리스 정적 `web/` + JSON 데이터 + Python 파이프라인)를 유지합니다.
2. **선언적 소스 관리**
   - 수집 대상 피드, 포함/제외 키워드, 회당 상한은 코드에 하드코딩하지 않고 `config/sources.yaml`에서 관리합니다.
   - 개별 피드 장애가 전체 파이프라인을 중단시키지 않도록 실패 격리 원칙을 지킵니다.
3. **데이터 스키마 일관성**
   - `data/latest.json`, `data/items/YYYY-MM.json`, `data/seen.json`의 스키마는 `PLAN.md` 4절 규격을 준수합니다.
   - 모든 항목은 고유 `id` (`sha256(normalized_url)[:12]`)를 가지며, 웹 UI의 `#item-<id>` permalink와 1:1 매칭되어야 합니다.
4. **보안 및 Git 안전 규칙**
   - `.env` 파일, LLM API 키, 텔레그램 봇 토큰은 절대 코드·로그·응답·커밋에 포함하지 않습니다.
   - Git 커밋 시 전역 시크릿 점검 훅(`~/.config/git/hooks`, `gitleaks` 포함)을 `--no-verify`로 우회하지 않습니다.
   - 원격 저장소 생성, `git push`, 외부 호스팅 배포, GitHub Secrets 설정 등 `⭕ 허가 필요` / `🔴 직접 수행` 항목은 사용자 명시 승인 없이 실행하지 않습니다.
5. **오케스트레이터 협업 규약**
   - 오케스트레이터와 연계된 워커 세션에서는 `/home/sonbv/workspace/_shared/orchestrator/README.md`의 단일 작성자 원칙을 준수합니다.
   - 쓰기 허용 리포트는 `/home/sonbv/workspace/_shared/orchestrator/reports/ai-news-board.md`뿐이며, `orders/*`, `STATUS.md`, 타 프로젝트 리포트, 루트 `~/workspace/TODO.md`는 수정하지 않습니다.
