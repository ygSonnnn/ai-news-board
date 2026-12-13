"""LLM summarization abstraction: Gemini 2.5 Flash HTTP adapter + deterministic MockSummarizer."""

from __future__ import annotations

import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.request
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any

from src.dedup import CandidateEntry

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
GEMINI_ENDPOINT_TEMPLATE = (
    "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
)
SUMMARY_JSON_SCHEMA = json.dumps(
    {
        "type": "object",
        "properties": {
            "title_ko": {"type": "string"},
            "summary_bullets": {"type": "array", "items": {"type": "string"}},
            "takeaway": {"type": "string"},
            "tags": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["title_ko", "summary_bullets", "takeaway", "tags"],
    },
    ensure_ascii=False,
)

_TOKEN_RE = re.compile(r"[A-Za-z0-9가-힣][A-Za-z0-9가-힣._+-]{1,20}")
_STOPWORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "from",
        "that",
        "this",
        "into",
        "over",
        "about",
        "new",
        "how",
        "why",
        "your",
        "our",
        "are",
        "was",
        "has",
        "have",
    }
)


@dataclass
class UsageRunStat:
    provider: str
    model: str
    attempted: int = 0
    gemini_success: int = 0
    fallback_429: int = 0
    fallback_other: int = 0
    prompt_tokens: int = 0
    candidates_tokens: int = 0
    total_tokens: int = 0

    def to_run_dict(self, run_at: str) -> dict[str, Any]:
        return {
            "run_at": run_at,
            "provider": self.provider,
            "model": self.model,
            "attempted": self.attempted,
            "gemini_success": self.gemini_success,
            "fallback_429": self.fallback_429,
            "fallback_other": self.fallback_other,
            "prompt_tokens": self.prompt_tokens,
            "candidates_tokens": self.candidates_tokens,
            "total_tokens": self.total_tokens,
        }


@dataclass(frozen=True)
class SummarizedItem:
    id: str
    category: str
    title_ko: str
    title_orig: str
    summary_bullets: list[str]
    takeaway: str
    url: str
    source: str
    lang: str
    tags: list[str]
    published_at: str
    collected_at: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "category": self.category,
            "title_ko": self.title_ko,
            "title_orig": self.title_orig,
            "summary_bullets": list(self.summary_bullets),
            "takeaway": self.takeaway,
            "url": self.url,
            "source": self.source,
            "lang": self.lang,
            "tags": list(self.tags),
            "published_at": self.published_at,
            "collected_at": self.collected_at,
        }


class BaseSummarizer(ABC):
    """Abstract summarizer producing schema-valid Korean briefings."""

    @abstractmethod
    def summarize(
        self,
        candidate: CandidateEntry,
        category_label: str,
        collected_at: str,
    ) -> SummarizedItem:
        """Summarize a deduplicated entry into a SummarizedItem."""


def _extract_deterministic_tags(candidate: CandidateEntry) -> list[str]:
    entry = candidate.entry
    tags: list[str] = [entry.category]
    seen = {entry.category.lower()}

    for tok in _TOKEN_RE.findall(entry.title):
        clean = tok.lower().strip("._+-")
        if len(clean) < 2 or clean in _STOPWORDS or clean in seen or clean.isdigit():
            continue
        tags.append(clean)
        seen.add(clean)
        if len(tags) >= 4:
            break

    if len(tags) < 2:
        fallback = entry.source_id.lower()
        if fallback not in seen:
            tags.append(fallback)
        else:
            tags.append("news")
    return tags[:4]


def _validate_summary_payload(
    data: dict[str, Any],
    fallback: SummarizedItem,
) -> SummarizedItem:
    """Validate and normalize LLM JSON output against schema with safe fallbacks."""
    title_ko = str(data.get("title_ko", "")).strip() or fallback.title_ko

    raw_bullets = data.get("summary_bullets")
    bullets: list[str] = []
    if isinstance(raw_bullets, list):
        for line in raw_bullets:
            text = str(line).strip().lstrip("-•* ").strip()
            if text:
                bullets.append(text)
    if len(bullets) < 3:
        bullets = list(fallback.summary_bullets)
    elif len(bullets) > 5:
        bullets = bullets[:5]

    takeaway = str(data.get("takeaway", "")).strip() or fallback.takeaway

    raw_tags = data.get("tags")
    tags: list[str] = []
    seen_tags: set[str] = set()
    if isinstance(raw_tags, list):
        for tag in raw_tags:
            clean = str(tag).strip().lstrip("#").lower()
            if clean and clean not in seen_tags:
                tags.append(clean[:24])
                seen_tags.add(clean)
    if len(tags) < 2:
        tags = list(fallback.tags)
    else:
        tags = tags[:4]

    return SummarizedItem(
        id=fallback.id,
        category=fallback.category,
        title_ko=title_ko,
        title_orig=fallback.title_orig,
        summary_bullets=bullets,
        takeaway=takeaway,
        url=fallback.url,
        source=fallback.source,
        lang=fallback.lang,
        tags=tags,
        published_at=fallback.published_at,
        collected_at=fallback.collected_at,
    )


class MockSummarizer(BaseSummarizer):
    """Deterministic offline summarizer requiring no network or API key."""

    def summarize(
        self,
        candidate: CandidateEntry,
        category_label: str,
        collected_at: str,
    ) -> SummarizedItem:
        entry = candidate.entry
        snippet = entry.summary[:220].strip() if entry.summary else entry.title

        if entry.lang == "ko":
            title_ko = entry.title
        else:
            title_ko = f"[{category_label}] {entry.title}"

        bullets = [
            f"{entry.source_name}에서 공개한 '{entry.title}' 소식의 핵심 내용을 정리했습니다.",
            f"주요 요약: {snippet}",
            f"카테고리 '{category_label}' 관점에서 기술·업계 변화를 추적할 수 있는 항목입니다.",
        ]
        takeaway = f"{category_label} 분야의 최신 동향을 빠르게 파악할 수 있는 핵심 브리핑입니다."

        return SummarizedItem(
            id=candidate.item_id,
            category=entry.category,
            title_ko=title_ko,
            title_orig=entry.title,
            summary_bullets=bullets,
            takeaway=takeaway,
            url=candidate.normalized_url,
            source=entry.source_name,
            lang=entry.lang,
            tags=_extract_deterministic_tags(candidate),
            published_at=entry.published_at,
            collected_at=collected_at,
        )


def _build_summary_prompt(
    candidate: CandidateEntry, category_label: str, max_content_chars: int = 6000
) -> str:
    entry = candidate.entry
    body = (entry.summary or "")[:max_content_chars]
    return (
        "당신은 GeekNews 스타일 기술·업계 뉴스 큐레이터입니다.\n"
        "아래 기사 정보를 읽고 반드시 JSON 객체만 출력하세요.\n\n"
        "요구 스키마:\n"
        "{\n"
        '  "title_ko": "간결하고 자연스러운 한국어 제목 (원문이 한국어면 핵심 유지)",\n'
        '  "summary_bullets": ["핵심 요약 1문장", "핵심 요약 2문장", "핵심 요약 3문장"],\n'
        '  "takeaway": "실무자/업계 관점의 한 줄 시사점",\n'
        '  "tags": ["짧은태그1", "짧은태그2", "짧은태그3"]\n'
        "}\n\n"
        "제약:\n"
        "- summary_bullets는 3~5개 항목, 각 항목은 사실 기반의 간결한 한국어 한 문장\n"
        "- tags는 2~4개, 소문자 영문 또는 짧은 한국어 키워드 (# 제외)\n"
        "- 기사 내용에 없는 사실을 지어내지 말 것\n\n"
        f"카테고리: {category_label} ({entry.category})\n"
        f"출처: {entry.source_name} (언어: {entry.lang})\n"
        f"원문 제목: {entry.title}\n"
        f"URL: {candidate.normalized_url}\n"
        f"본문/요약 발췌: {body}\n"
    )


class GeminiSummarizer(BaseSummarizer):
    """Google Gemini REST API summarizer with JSON validation and fallback."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        delay_sec: float | None = None,
        timeout_sec: float = 30.0,
        max_content_chars: int | None = None,
    ) -> None:
        self.api_key = (api_key or os.environ.get("GEMINI_API_KEY", "")).strip()
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY is required for GeminiSummarizer.")
        self.model = (model or os.environ.get("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)).strip()
        self.delay_sec = (
            float(os.environ.get("LLM_REQUEST_DELAY_SEC", "4.2"))
            if delay_sec is None
            else float(delay_sec)
        )
        self.timeout_sec = timeout_sec
        self.max_content_chars = (
            int(os.environ.get("MAX_CONTENT_CHARS", "6000"))
            if max_content_chars is None
            else int(max_content_chars)
        )
        self._fallback = MockSummarizer()
        self._last_call_ts = 0.0
        self._last_usage_meta: dict[str, int] = {}
        self.usage = UsageRunStat(provider="gemini", model=self.model)
        self.warnings: list[str] = []

    def _build_prompt(self, candidate: CandidateEntry, category_label: str) -> str:
        return _build_summary_prompt(candidate, category_label, self.max_content_chars)

    def _call_api(self, prompt: str) -> dict[str, Any]:
        if self.delay_sec > 0 and self._last_call_ts > 0:
            elapsed = time.monotonic() - self._last_call_ts
            if elapsed < self.delay_sec:
                time.sleep(self.delay_sec - elapsed)

        endpoint = GEMINI_ENDPOINT_TEMPLATE.format(model=self.model)
        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.2,
                "responseMimeType": "application/json",
            },
        }
        req = urllib.request.Request(
            endpoint,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": self.api_key,
            },
            method="POST",
        )
        raw: dict[str, Any] | None = None
        for attempt in range(3):
            self._last_call_ts = time.monotonic()
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                    raw = json.loads(resp.read().decode("utf-8"))
                break
            except urllib.error.HTTPError as exc:
                if exc.code == 429 and attempt < 2:
                    time.sleep(10.0 * (attempt + 1))
                    continue
                raise
        assert raw is not None

        usage_meta = raw.get("usageMetadata") or {}
        if isinstance(usage_meta, dict):
            p_tok = int(usage_meta.get("promptTokenCount") or 0)
            c_tok = int(usage_meta.get("candidatesTokenCount") or 0)
            t_tok = int(usage_meta.get("totalTokenCount") or (p_tok + c_tok))
            self._last_usage_meta = {
                "prompt_tokens": p_tok,
                "candidates_tokens": c_tok,
                "total_tokens": t_tok,
            }

        candidates = raw.get("candidates") or []
        if not candidates:
            raise ValueError("Gemini API returned no candidates.")
        parts = (candidates[0].get("content") or {}).get("parts") or []
        text = "".join(str(p.get("text", "")) for p in parts).strip()
        if text.startswith("```"):
            text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.DOTALL).strip()
        parsed = json.loads(text)
        if not isinstance(parsed, dict):
            raise ValueError("Gemini JSON response is not an object.")
        return parsed

    def summarize(
        self,
        candidate: CandidateEntry,
        category_label: str,
        collected_at: str,
    ) -> SummarizedItem:
        fallback_item = self._fallback.summarize(candidate, category_label, collected_at)
        self._last_usage_meta = {}
        self.usage.attempted += 1
        try:
            prompt = self._build_prompt(candidate, category_label)
            data = self._call_api(prompt)
            item = _validate_summary_payload(data, fallback_item)
            self.usage.gemini_success += 1
            self.usage.prompt_tokens += self._last_usage_meta.get("prompt_tokens", 0)
            self.usage.candidates_tokens += self._last_usage_meta.get("candidates_tokens", 0)
            self.usage.total_tokens += self._last_usage_meta.get("total_tokens", 0)
            return item
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError, json.JSONDecodeError) as exc:
            if (isinstance(exc, urllib.error.HTTPError) and exc.code == 429) or "429" in str(exc):
                self.usage.fallback_429 += 1
            else:
                self.usage.fallback_other += 1
            self.warnings.append(
                f"[{candidate.item_id}] Gemini 요약 실패, 폴백 요약 적용: {exc}"
            )
            return fallback_item


class AgyCliSummarizer(BaseSummarizer):
    """Local Antigravity CLI (`agy -p`) summarizer with JSON schema enforcement and fallback."""

    def __init__(
        self,
        agy_bin: str | None = None,
        model: str | None = None,
        timeout_sec: float | None = None,
        max_content_chars: int | None = None,
    ) -> None:
        self.agy_bin = (agy_bin or os.environ.get("AGY_BIN", "agy")).strip()
        self.model = (model or os.environ.get("AGY_MODEL", "")).strip()
        self.timeout_sec = (
            float(os.environ.get("AGY_TIMEOUT_SEC", "90"))
            if timeout_sec is None
            else float(timeout_sec)
        )
        self.max_content_chars = (
            int(os.environ.get("MAX_CONTENT_CHARS", "6000"))
            if max_content_chars is None
            else int(max_content_chars)
        )
        self._fallback = MockSummarizer()
        self.warnings: list[str] = []

    def _call_cli(self, prompt: str) -> dict[str, Any]:
        cmd = [
            self.agy_bin,
            "-p",
            prompt,
            "--output-format",
            "json",
            "--json-schema",
            SUMMARY_JSON_SCHEMA,
            "--disable-slash-commands",
        ]
        if self.model:
            cmd.extend(["--model", self.model])

        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=self.timeout_sec,
            check=False,
        )
        if proc.returncode != 0:
            err_msg = (proc.stderr or proc.stdout or "").strip()[:240]
            raise RuntimeError(f"agy exit {proc.returncode}: {err_msg}")

        raw_out = (proc.stdout or "").strip()
        if not raw_out:
            raise ValueError("agy CLI returned empty stdout.")

        parsed = json.loads(raw_out)
        if isinstance(parsed, dict) and "structured_output" in parsed:
            inner = parsed["structured_output"]
            if isinstance(inner, dict):
                return inner
        if isinstance(parsed, dict) and "result" in parsed and isinstance(parsed["result"], str):
            text = re.sub(r"^```(?:json)?\s*|\s*```$", "", parsed["result"].strip(), flags=re.DOTALL).strip()
            inner = json.loads(text)
            if isinstance(inner, dict):
                return inner
        if isinstance(parsed, dict) and ("title_ko" in parsed or "summary_bullets" in parsed):
            return parsed
        raise ValueError("agy CLI JSON output missing expected summary fields.")

    def summarize(
        self,
        candidate: CandidateEntry,
        category_label: str,
        collected_at: str,
    ) -> SummarizedItem:
        fallback_item = self._fallback.summarize(candidate, category_label, collected_at)
        try:
            prompt = _build_summary_prompt(candidate, category_label, self.max_content_chars)
            data = self._call_cli(prompt)
            return _validate_summary_payload(data, fallback_item)
        except (subprocess.SubprocessError, OSError, RuntimeError, ValueError, json.JSONDecodeError) as exc:
            self.warnings.append(
                f"[{candidate.item_id}] agy CLI 요약 실패, 폴백 요약 적용: {exc}"
            )
            return fallback_item
