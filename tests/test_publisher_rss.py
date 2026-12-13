"""Unit tests for JSON publishing and RSS 2.0 XML generation."""

from __future__ import annotations

import json
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

from src.collector import RawEntry
from src.config_loader import load_sources_config
from src.dedup import CandidateEntry, compute_url_hash
from src.publisher import (
    ATOM_NS,
    build_rss_xml,
    publish_items,
    rebuild_feed_from_latest,
)
from src.summarizer import SummarizedItem

PROJECT_ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = PROJECT_ROOT / "config" / "sources.yaml"


def test_build_rss_xml_valid_schema_and_xml_escaping() -> None:
    cfg = load_sources_config(CONFIG_PATH)
    items = [
        {
            "id": "abcdef123456",
            "category": "web-ai",
            "title_ko": "MCP & Playwright <v2> \"실전\" 가이드",
            "title_orig": "MCP & Playwright <v2>",
            "summary_bullets": [
                "핵심 1: A & B 통합",
                "핵심 2: <script>alert(1)</script> 텍스트 이스케이프 검증",
                "핵심 3: 3줄 요약 유지",
            ],
            "takeaway": "보안 & 안정성 확인.",
            "url": "https://example.com/article?a=1&b=2",
            "source": "GitHub Blog",
            "lang": "en",
            "tags": ["mcp", "playwright"],
            "published_at": "2026-12-12T00:30:00Z",
            "collected_at": "2026-12-12T01:00:00Z",
        }
    ]

    xml_str = build_rss_xml(
        items,
        site_base_url="https://tester.github.io/ai-news-board/",
        updated_at="2026-12-12T01:00:00Z",
        categories_meta=cfg.categories,
    )
    assert xml_str.startswith('<?xml version="1.0" encoding="UTF-8"?>')

    root = ET.fromstring(xml_str.encode("utf-8"))
    assert root.tag == "rss"
    assert root.attrib["version"] == "2.0"

    channel = root.find("channel")
    assert channel is not None
    assert channel.findtext("language") == "ko"
    assert channel.findtext("link") == "https://tester.github.io/ai-news-board/"
    atom_link = channel.find(f"{{{ATOM_NS}}}link")
    assert atom_link is not None
    assert atom_link.attrib["href"] == "https://tester.github.io/ai-news-board/feed.xml"
    assert atom_link.attrib["rel"] == "self"

    # RFC 2822 lastBuildDate parses cleanly
    last_build = parsedate_to_datetime(channel.findtext("lastBuildDate") or "")
    assert last_build.year == 2026

    rss_items = channel.findall("item")
    assert len(rss_items) == 1
    it = rss_items[0]
    assert it.findtext("title") == '[웹×AI] MCP & Playwright <v2> "실전" 가이드'
    assert it.findtext("link") == "https://tester.github.io/ai-news-board/#item-abcdef123456"
    guid = it.find("guid")
    assert guid is not None and guid.attrib["isPermaLink"] == "false"
    assert guid.text == "ai-news-board:abcdef123456"
    assert it.findtext("category") == "web-ai"
    pub_dt = parsedate_to_datetime(it.findtext("pubDate") or "")
    assert pub_dt.hour == 0 and pub_dt.minute == 30
    desc = it.findtext("description") or ""
    assert "A & B 통합" in desc
    assert "https://example.com/article?a=1&b=2" in desc
    assert "https://tester.github.io/ai-news-board/#item-abcdef123456" in desc


def test_publish_items_replaces_sample_and_writes_archives_atomically(tmp_path: Path) -> None:
    cfg = load_sources_config(CONFIG_PATH)
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    feed_path = tmp_path / "web" / "feed.xml"

    # Pre-seed a sample latest.json that should be replaced by real items
    (data_dir / "latest.json").write_text(
        json.dumps({"schema_version": 1, "is_sample": True, "items": [{"id": "sample000001"}]}),
        encoding="utf-8",
    )

    norm_url = "https://deepmind.google/blog/test-article"
    url_hash = compute_url_hash(norm_url)
    item_id = url_hash[:12]

    cand = CandidateEntry(
        entry=RawEntry(
            source_id="deepmind-blog",
            source_name="Google DeepMind Blog",
            category="ai-bigtech",
            lang="en",
            title="Test DeepMind Article",
            url=norm_url,
            summary="Summary text",
            published_at="2026-12-12T00:15:00Z",
        ),
        normalized_url=norm_url,
        url_hash=url_hash,
        item_id=item_id,
    )
    item = SummarizedItem(
        id=item_id,
        category="ai-bigtech",
        title_ko="딥마인드 테스트 아티클",
        title_orig="Test DeepMind Article",
        summary_bullets=["요약 1", "요약 2", "요약 3"],
        takeaway="핵심 시사점",
        url=norm_url,
        source="Google DeepMind Blog",
        lang="en",
        tags=["deepmind", "ai"],
        published_at="2026-12-12T00:15:00Z",
        collected_at="2026-12-12T01:00:00Z",
    )

    res = publish_items(
        new_items=[item],
        candidates=[cand],
        config=cfg,
        data_dir=data_dir,
        feed_path=feed_path,
        site_base_url="https://tester.github.io/ai-news-board",
        now_utc=datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc),
    )

    assert res.new_count == 1
    assert res.total_latest == 1
    assert res.months_updated == ("2026-12",)

    latest = json.loads((data_dir / "latest.json").read_text(encoding="utf-8"))
    assert latest["is_sample"] is False
    assert latest["counts"]["total"] == 1
    assert latest["counts"]["ai-bigtech"] == 1
    assert [it["id"] for it in latest["items"]] == [item_id]

    monthly = json.loads((data_dir / "items" / "2026-12.json").read_text(encoding="utf-8"))
    assert monthly["month"] == "2026-12"
    assert len(monthly["items"]) == 1

    seen = json.loads((data_dir / "seen.json").read_text(encoding="utf-8"))
    assert url_hash in seen
    assert seen[url_hash]["id"] == item_id

    rss_root = ET.fromstring(feed_path.read_bytes())
    assert len(rss_root.findall("./channel/item")) == 1


def test_rebuild_feed_from_existing_sample_latest(tmp_path: Path) -> None:
    cfg = load_sources_config(CONFIG_PATH)
    latest_path = PROJECT_ROOT / "data" / "latest.json"
    expected_count = len(json.loads(latest_path.read_text(encoding="utf-8"))["items"])
    assert expected_count > 0
    out_feed = tmp_path / "feed.xml"
    count = rebuild_feed_from_latest(
        latest_path,
        out_feed,
        site_base_url="https://tester.github.io/ai-news-board",
        categories_meta=cfg.categories,
    )
    assert count == expected_count
    root = ET.fromstring(out_feed.read_bytes())
    assert len(root.findall("./channel/item")) == min(expected_count, 50)


def test_hidden_json_excludes_items_from_latest_and_rss(tmp_path: Path) -> None:
    cfg = load_sources_config(CONFIG_PATH)
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    feed_path = tmp_path / "web" / "feed.xml"

    url_keep = "https://deepmind.google/blog/keep-me"
    url_hide = "https://deepmind.google/blog/hide-me"
    h_keep, h_hide = compute_url_hash(url_keep), compute_url_hash(url_hide)
    id_keep, id_hide = h_keep[:12], h_hide[:12]

    (data_dir / "hidden.json").write_text(
        json.dumps({"schema_version": 1, "hidden_ids": [id_hide]}),
        encoding="utf-8",
    )

    cands = [
        CandidateEntry(
            entry=RawEntry("deepmind-blog", "DeepMind", "ai-bigtech", "en", "Keep", url_keep, "s", "2026-12-12T00:15:00Z"),
            normalized_url=url_keep, url_hash=h_keep, item_id=id_keep,
        ),
        CandidateEntry(
            entry=RawEntry("deepmind-blog", "DeepMind", "ai-bigtech", "en", "Hide", url_hide, "s", "2026-12-12T00:10:00Z"),
            normalized_url=url_hide, url_hash=h_hide, item_id=id_hide,
        ),
    ]
    items = [
        SummarizedItem(id_keep, "ai-bigtech", "유지 기사", "Keep", ["1", "2", "3"], "t", url_keep, "DeepMind", "en", ["ai", "keep"], "2026-12-12T00:15:00Z", "2026-12-12T01:00:00Z"),
        SummarizedItem(id_hide, "ai-bigtech", "숨김 기사", "Hide", ["1", "2", "3"], "t", url_hide, "DeepMind", "en", ["ai", "hide"], "2026-12-12T00:10:00Z", "2026-12-12T01:00:00Z"),
    ]

    res = publish_items(
        new_items=items,
        candidates=cands,
        config=cfg,
        data_dir=data_dir,
        feed_path=feed_path,
        site_base_url="https://tester.github.io/ai-news-board",
        now_utc=datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc),
    )
    assert res.hidden_excluded == 1
    assert res.total_latest == 1

    latest = json.loads((data_dir / "latest.json").read_text(encoding="utf-8"))
    assert [it["id"] for it in latest["items"]] == [id_keep]

    rss_root = ET.fromstring(feed_path.read_bytes())
    rss_guids = [el.text for el in rss_root.findall("./channel/item/guid")]
    assert rss_guids == [f"ai-news-board:{id_keep}"]


def test_seen_json_365_day_ttl_and_sources_json_catalog(tmp_path: Path) -> None:
    from src.collector import SourceRunStat

    cfg = load_sources_config(CONFIG_PATH)
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    feed_path = tmp_path / "web" / "feed.xml"

    # Pre-seed seen.json with one 400-day old entry (expired) and one 100-day old entry (kept)
    (data_dir / "seen.json").write_text(
        json.dumps(
            {
                "expired_hash": {"first_seen": "2025-10-01T00:00:00Z", "id": "expired00001"},
                "recent_hash": {"first_seen": "2026-09-01T00:00:00Z", "id": "recent000001"},
            }
        ),
        encoding="utf-8",
    )

    norm_url = "https://deepmind.google/blog/ttl-check"
    url_hash = compute_url_hash(norm_url)
    item_id = url_hash[:12]
    cand = CandidateEntry(
        entry=RawEntry("deepmind-blog", "DeepMind", "ai-bigtech", "en", "TTL", norm_url, "s", "2026-12-12T00:15:00Z"),
        normalized_url=norm_url, url_hash=url_hash, item_id=item_id,
    )
    item = SummarizedItem(
        item_id, "ai-bigtech", "TTL 확인", "TTL", ["1", "2", "3"], "t",
        norm_url, "DeepMind", "en", ["ai", "ttl"], "2026-12-12T00:15:00Z", "2026-12-12T01:00:00Z",
    )

    stats = {
        "deepmind-blog": SourceRunStat("deepmind-blog", "ai-bigtech", "ok", fetched=4, checked_at="2026-12-12T01:00:00Z"),
        "openai-news": SourceRunStat("openai-news", "ai-bigtech", "error", fetched=0, error="timeout", checked_at="2026-12-12T01:00:00Z"),
    }

    res = publish_items(
        new_items=[item],
        candidates=[cand],
        config=cfg,
        data_dir=data_dir,
        feed_path=feed_path,
        site_base_url="https://tester.github.io/ai-news-board",
        now_utc=datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc),
        source_stats=stats,
    )

    seen = json.loads((data_dir / "seen.json").read_text(encoding="utf-8"))
    assert "expired_hash" not in seen
    assert "recent_hash" in seen
    assert url_hash in seen

    catalog = json.loads(res.sources_path.read_text(encoding="utf-8"))
    assert catalog["summary"]["total_categories"] == len(cfg.categories)
    assert catalog["summary"]["total_sources"] >= 50
    cat_keys = {c["key"] for c in catalog["categories"]}
    assert "kr-tech" in cat_keys
    kr_cat = next(c for c in catalog["categories"] if c["key"] == "kr-tech")
    assert len(kr_cat["sources"]) == 7
    ai_cat = next(c for c in catalog["categories"] if c["key"] == "ai-bigtech")
    dm_src = next(s for s in ai_cat["sources"] if s["id"] == "deepmind-blog")
    oa_src = next(s for s in ai_cat["sources"] if s["id"] == "openai-news")
    assert dm_src["last_status"] == "ok" and dm_src["last_count"] == 4
    assert oa_src["last_status"] == "error" and oa_src["last_error"] == "timeout"

