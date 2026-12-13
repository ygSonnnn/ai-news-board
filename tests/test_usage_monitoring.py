"""Unit tests for Gemini API token/fallback usage tracking and data/usage.json persistence."""

from __future__ import annotations

import io
import json
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from src.collector import RawEntry
from src.dedup import CandidateEntry, compute_item_id, compute_url_hash
from src.publisher import record_usage_run
from src.summarizer import GeminiSummarizer, UsageRunStat


def _make_candidate(idx: int) -> CandidateEntry:
    url = f"https://example.com/article-{idx}"
    return CandidateEntry(
        entry=RawEntry(
            source_id="geeknews",
            source_name="GeekNews",
            category="web-ai",
            lang="en",
            title=f"Sample Tech Article {idx}",
            url=url,
            summary="Detailed technical summary text for testing.",
            published_at="2026-12-13T00:00:00Z",
        ),
        normalized_url=url,
        url_hash=compute_url_hash(url),
        item_id=compute_item_id(url),
    )


class _FakeResponse:
    def __init__(self, payload: dict[str, Any]) -> None:
        self._data = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._data

    def __enter__(self) -> _FakeResponse:
        return self

    def __exit__(self, *args: object) -> None:
        return None


def test_gemini_summarizer_tracks_tokens_and_fallbacks(monkeypatch) -> None:
    # Avoid real sleep during 429 retries
    monkeypatch.setattr("src.summarizer.time.sleep", lambda _s: None)

    call_idx = {"n": 0}

    def fake_urlopen(req, timeout=30.0):  # noqa: ANN001
        call_idx["n"] += 1
        # Call 1: success with usageMetadata
        if call_idx["n"] == 1:
            return _FakeResponse(
                {
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": json.dumps(
                                            {
                                                "title_ko": "테스트 기사 1",
                                                "summary_bullets": ["요약 1", "요약 2", "요약 3"],
                                                "takeaway": "핵심 시사점",
                                                "tags": ["ai", "web"],
                                            }
                                        )
                                    }
                                ]
                            }
                        }
                    ],
                    "usageMetadata": {
                        "promptTokenCount": 420,
                        "candidatesTokenCount": 180,
                        "totalTokenCount": 600,
                    },
                }
            )
        # Calls 2, 3, 4: 3 attempts all fail with HTTP 429 -> fallback_429 += 1
        if call_idx["n"] in (2, 3, 4):
            raise urllib.error.HTTPError(
                req.full_url, 429, "Too Many Requests", hdrs=None, fp=io.BytesIO(b"quota")
            )
        # Call 5: HTTP 500 -> fallback_other += 1
        raise urllib.error.HTTPError(
            req.full_url, 500, "Server Error", hdrs=None, fp=io.BytesIO(b"err")
        )

    monkeypatch.setattr("src.summarizer.urllib.request.urlopen", fake_urlopen)

    summarizer = GeminiSummarizer(api_key="dummy-key", model="gemini-3.5-flash-lite", delay_sec=0.0)
    r1 = summarizer.summarize(_make_candidate(1), "웹개발×AI", "2026-12-13T01:00:00Z")
    r2 = summarizer.summarize(_make_candidate(2), "웹개발×AI", "2026-12-13T01:00:00Z")
    r3 = summarizer.summarize(_make_candidate(3), "웹개발×AI", "2026-12-13T01:00:00Z")

    assert r1.title_ko == "테스트 기사 1"
    assert r2.id != r3.id
    assert summarizer.usage.attempted == 3
    assert summarizer.usage.gemini_success == 1
    assert summarizer.usage.fallback_429 == 1
    assert summarizer.usage.fallback_other == 1
    assert summarizer.usage.prompt_tokens == 420
    assert summarizer.usage.candidates_tokens == 180
    assert summarizer.usage.total_tokens == 600
    assert len(summarizer.warnings) == 2


def test_record_usage_run_aggregates_kst_daily_monthly_and_retention(tmp_path: Path) -> None:
    data_dir = tmp_path / "data"
    data_dir.mkdir()

    # Seed an old 100-day-old record that should be pruned with 90-day retention
    old_day = (datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc) - timedelta(days=100)).strftime(
        "%Y-%m-%d"
    )
    (data_dir / "usage.json").write_text(
        json.dumps(
            {
                "schema_version": 1,
                "daily": [
                    {
                        "date": old_day,
                        "runs": 1,
                        "attempted": 5,
                        "gemini_success": 5,
                        "fallback_429": 0,
                        "fallback_other": 0,
                        "prompt_tokens": 1000,
                        "candidates_tokens": 300,
                        "total_tokens": 1300,
                    }
                ],
                "monthly": [],
                "recent_runs": [],
            }
        ),
        encoding="utf-8",
    )

    # 2026-12-13T16:00:00Z is 2026-12-14 01:00 KST (UTC+9)!
    t1 = datetime(2026, 12, 13, 16, 0, tzinfo=timezone.utc)
    stat1 = UsageRunStat(
        provider="gemini",
        model="gemini-3.5-flash-lite",
        attempted=10,
        gemini_success=8,
        fallback_429=2,
        fallback_other=0,
        prompt_tokens=3000,
        candidates_tokens=1200,
        total_tokens=4200,
    )
    record_usage_run(data_dir, stat1, now_utc=t1, retention_days=90, max_recent_runs=3)

    # Same KST day second run
    t2 = datetime(2026, 12, 14, 2, 0, tzinfo=timezone.utc)  # 2026-12-14 11:00 KST
    stat2 = UsageRunStat(
        provider="gemini",
        model="gemini-3.5-flash-lite",
        attempted=5,
        gemini_success=5,
        fallback_429=0,
        fallback_other=0,
        prompt_tokens=1500,
        candidates_tokens=500,
        total_tokens=2000,
    )
    record_usage_run(data_dir, stat2, now_utc=t2, retention_days=90, max_recent_runs=3)

    # Push 3 more runs to verify max_recent_runs=3 cap
    for i in range(3):
        record_usage_run(
            data_dir,
            UsageRunStat(
                provider="gemini",
                model="gemini-3.5-flash-lite",
                attempted=1,
                gemini_success=1,
                prompt_tokens=100,
                candidates_tokens=50,
                total_tokens=150,
            ),
            now_utc=t2 + timedelta(minutes=i + 1),
            retention_days=90,
            max_recent_runs=3,
        )

    usage = json.loads((data_dir / "usage.json").read_text(encoding="utf-8"))
    assert usage["timezone"] == "Asia/Seoul"
    assert len(usage["daily"]) == 1  # old_day pruned!
    day_row = usage["daily"][0]
    assert day_row["date"] == "2026-12-14"
    assert day_row["runs"] == 5
    assert day_row["attempted"] == 18
    assert day_row["gemini_success"] == 16
    assert day_row["fallback_429"] == 2
    assert day_row["total_tokens"] == 6650

    assert len(usage["monthly"]) == 1
    assert usage["monthly"][0]["month"] == "2026-12"
    assert usage["monthly"][0]["total_tokens"] == 6650

    # Capped at max_recent_runs=3
    assert len(usage["recent_runs"]) == 3
    assert usage["recent_runs"][0]["run_at"] == "2026-12-14T02:03:00Z"
