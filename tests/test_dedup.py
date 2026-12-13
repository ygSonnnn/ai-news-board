"""Unit tests for URL normalization, deduplication, keyword filtering, and caps."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from src.collector import RawEntry
from src.config_loader import load_sources_config
from src.dedup import (
    are_titles_duplicate,
    compute_item_id,
    compute_url_hash,
    filter_and_dedup,
    is_within_max_age,
    normalize_title,
    normalize_url,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = PROJECT_ROOT / "config" / "sources.yaml"


def _make_entry(
    *,
    url: str,
    title: str = "Playwright MCP testing guide",
    summary: str = "Web frontend AI agent workflow",
    category: str = "web-ai",
    source_id: str = "geeknews",
    published_at: str = "2026-12-12T00:00:00Z",
) -> RawEntry:
    return RawEntry(
        source_id=source_id,
        source_name="Test Source",
        category=category,
        lang="en",
        title=title,
        url=url,
        summary=summary,
        published_at=published_at,
    )


def test_normalize_url_strips_tracking_params_fragment_and_trailing_slash() -> None:
    u1 = "HTTPS://Example.COM:443/blog/post/?utm_source=hn&fbclid=123&id=42&gclid=999&ref=top#section"
    u2 = "https://example.com/blog/post?id=42"
    assert normalize_url(u1) == u2
    assert compute_url_hash(normalize_url(u1)) == compute_url_hash(normalize_url(u2))
    assert len(compute_item_id(normalize_url(u1))) == 12


def test_normalize_url_rejects_non_http_schemes() -> None:
    assert normalize_url("javascript:alert(1)") == ""
    assert normalize_url("ftp://example.com/file") == ""
    assert normalize_url("") == ""


def test_dedup_blocks_seen_and_in_batch_duplicates() -> None:
    cfg = load_sources_config(CONFIG_PATH)
    now = datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc)

    seen_url = normalize_url("https://example.com/already-seen")
    seen_hash = compute_url_hash(seen_url)
    seen_map = {seen_hash: {"first_seen": "2026-12-11T00:00:00Z", "id": seen_hash[:12]}}

    entries = [
        _make_entry(url="https://example.com/already-seen/?utm_campaign=abc", source_id="simon-willison"),
        _make_entry(url="https://example.com/fresh-1?utm_source=a", source_id="simon-willison"),
        _make_entry(url="https://example.com/fresh-1/", source_id="simon-willison"),
    ]

    candidates, stats = filter_and_dedup(entries, cfg, seen_map, max_age_hours=48, now_utc=now)
    assert len(candidates) == 1
    assert candidates[0].normalized_url == "https://example.com/fresh-1"
    assert stats["seen_duplicate"] == 1
    assert stats["batch_duplicate"] == 1


def test_keyword_include_and_exclude_filtering() -> None:
    cfg = load_sources_config(CONFIG_PATH)
    now = datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc)

    entries = [
        # Matches geeknews (require_filter=True) include keyword 'playwright'
        _make_entry(url="https://example.com/keep", title="Playwright 웹 테스트 자동화", source_id="geeknews"),
        # Filtered out because no include keyword matches
        _make_entry(url="https://example.com/noise", title="오늘의 커피 레시피", summary="원두 로스팅", source_id="geeknews"),
        # Filtered out by global_exclude_keywords ('sponsored')
        _make_entry(url="https://example.com/ad", title="Sponsored Playwright Tool", source_id="simon-willison"),
        # Filtered out by category default_exclude_keywords ('crypto')
        _make_entry(url="https://example.com/crypto", title="AI crypto token launch", source_id="simon-willison"),
    ]

    candidates, stats = filter_and_dedup(entries, cfg, {}, max_age_hours=48, now_utc=now)
    assert [c.normalized_url for c in candidates] == ["https://example.com/keep"]
    assert stats["keyword_filtered"] == 3


def test_age_filter_and_balanced_total_limit() -> None:
    cfg = load_sources_config(CONFIG_PATH)
    now = datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc)

    assert is_within_max_age("2026-12-11T12:00:00Z", 48, now_utc=now) is True
    assert is_within_max_age("2026-12-01T12:00:00Z", 48, now_utc=now) is False
    assert is_within_max_age("2020-01-01T00:00:00Z", 0, now_utc=now) is True

    entries = [
        _make_entry(url="https://example.com/old", source_id="simon-willison", published_at="2026-12-01T00:00:00Z"),
        _make_entry(url="https://example.com/web-1", category="web-ai", source_id="simon-willison"),
        _make_entry(url="https://example.com/web-2", category="web-ai", source_id="simon-willison"),
        _make_entry(url="https://example.com/vt-1", category="vtuber-mcn", source_id="panora-vtuber", title="ホロライブ 3D"),
        _make_entry(url="https://example.com/ai-1", category="ai-bigtech", source_id="deepmind-blog", title="Gemini update"),
    ]

    candidates, stats = filter_and_dedup(entries, cfg, {}, max_age_hours=48, total_limit=3, now_utc=now)
    assert stats["too_old"] == 1
    assert len(candidates) == 3
    # Round-robin ensures all 3 active categories are represented rather than web-ai taking 2 slots first
    assert {c.entry.category for c in candidates} == {"web-ai", "vtuber-mcn", "ai-bigtech"}


def test_per_source_limit_prevents_single_source_monopoly() -> None:
    cfg = load_sources_config(CONFIG_PATH)
    now = datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc)
    unique_titles = [
        "Building Reliable MCP Servers with TypeScript",
        "Browser Sandbox Architecture for Coding Agents",
        "Zero-Overhead SQLite Full-Text Search Patterns",
        "Practical Prompt Caching Benchmarks in Production",
        "Evaluating Structured Output Reliability Across LLMs",
    ]
    entries = [
        _make_entry(
            url=f"https://example.com/sw-{i}",
            title=unique_titles[i],
            category="web-ai",
            source_id="simon-willison",
        )
        for i in range(5)
    ] + [
        _make_entry(
            url="https://example.com/toss-1",
            title="토스 프론트엔드 디자인 시스템 아키텍처 개편기",
            category="web-ai",
            source_id="toss-tech",
        )
    ]

    candidates, stats = filter_and_dedup(entries, cfg, {}, max_age_hours=48, total_limit=10, now_utc=now)
    sw_count = sum(1 for c in candidates if c.entry.source_id == "simon-willison")
    assert sw_count == cfg.defaults.per_source_limit
    assert any(c.entry.source_id == "toss-tech" for c in candidates)
    assert stats["capped"] >= 3


def test_cross_url_title_dedup_prefers_first_party_over_google_news() -> None:
    cfg = load_sources_config(CONFIG_PATH)
    now = datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc)

    t_direct = "カバー株式会社、ホロライブ新規3Dスタジオ稼働を発表"
    t_gnews = "カバー株式会社、ホロライブ新規3Dスタジオ稼働を発表 - PR TIMES"
    assert are_titles_duplicate(normalize_title(t_direct), normalize_title(t_gnews)) is True

    entries = [
        # Aggregator comes first in raw input and has slightly newer timestamp
        _make_entry(
            url="https://news.google.com/rss/articles/CBMi12345",
            title=t_gnews,
            summary="ホロライブ カバー 新規3Dスタジオ",
            category="vtuber-mcn",
            source_id="gnews-cover-hololive",
            published_at="2026-12-12T00:30:00Z",
        ),
        # 1st-party PANORA direct feed MUST win over Google News aggregator
        _make_entry(
            url="https://panora.tokyo/archives/99999",
            title=t_direct,
            summary="ホロライブ カバー 新規3Dスタジオ",
            category="vtuber-mcn",
            source_id="panora-vtuber",
            published_at="2026-12-12T00:00:00Z",
        ),
    ]

    candidates, stats = filter_and_dedup(entries, cfg, {}, max_age_hours=48, now_utc=now)
    assert len(candidates) == 1
    assert candidates[0].entry.source_id == "panora-vtuber"
    assert candidates[0].normalized_url == "https://panora.tokyo/archives/99999"
    assert stats["title_duplicate"] == 1


def test_streaming_excludes_sports_live_stream_noise() -> None:
    cfg = load_sources_config(CONFIG_PATH)
    now = datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc)

    entries = [
        _make_entry(
            url="https://example.com/napoli-milan",
            title="How to watch Napoli v AC Milan live stream on YouTube TV",
            summary="Serie A match broadcast guide",
            category="streaming",
            source_id="automaton-west-streaming",
        ),
        _make_entry(
            url="https://example.com/twitch-update",
            title="Twitch rolls out updated creator monetization policy for streamers",
            summary="Twitch streaming platform revenue share changes",
            category="streaming",
            source_id="automaton-west-streaming",
        ),
    ]

    candidates, stats = filter_and_dedup(entries, cfg, {}, max_age_hours=48, now_utc=now)
    assert [c.normalized_url for c in candidates] == ["https://example.com/twitch-update"]
    assert stats["keyword_filtered"] == 1
