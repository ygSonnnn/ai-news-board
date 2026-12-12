"""Integration tests for collector soft-fail, GeminiSummarizer fallback, and full E2E pipeline."""

from __future__ import annotations

import json
import urllib.error
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from src.collector import RawEntry, collect_from_sources
from src.config_loader import load_sources_config
from src.dedup import CandidateEntry, compute_url_hash
from src.pipeline import main as cli_main
from src.pipeline import run_pipeline
from src.summarizer import GeminiSummarizer

PROJECT_ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = PROJECT_ROOT / "config" / "sources.yaml"
FIXTURE_PATH = PROJECT_ROOT / "tests" / "fixtures" / "sample_feeds.json"


def test_collector_soft_fail_isolates_broken_sources() -> None:
    cfg = load_sources_config(CONFIG_PATH)
    good_xml = (
        b'<?xml version="1.0" encoding="UTF-8"?>'
        b"<rss version='2.0'><channel><title>Good</title>"
        b"<item><title>OpenAI Agent API</title><link>https://openai.com/news/agent-api</link>"
        b"<description>Official update</description>"
        b"<pubDate>Sat, 12 Dec 2026 00:00:00 GMT</pubDate></item></channel></rss>"
    )

    def fake_fetcher(url: str, timeout: float, ua: str) -> bytes:
        if "openai.com" in url:
            return good_xml
        raise urllib.error.URLError("simulated network timeout")

    entries, warnings = collect_from_sources(cfg, fetcher=fake_fetcher)
    assert len(entries) == 1
    assert entries[0].title == "OpenAI Agent API"
    assert len(warnings) >= 1


def test_gemini_summarizer_validates_json_and_falls_back_on_error(monkeypatch: Any) -> None:
    norm_url = "https://openai.com/news/test"
    cand = CandidateEntry(
        entry=RawEntry(
            source_id="openai-news",
            source_name="OpenAI News",
            category="ai-bigtech",
            lang="en",
            title="Agent Evaluation Update",
            url=norm_url,
            summary="Details about evals and tracing.",
            published_at="2026-12-12T00:00:00Z",
        ),
        normalized_url=norm_url,
        url_hash=compute_url_hash(norm_url),
        item_id=compute_url_hash(norm_url)[:12],
    )

    # 1. Valid structured JSON response
    summarizer = GeminiSummarizer(api_key="dummy-test-key", delay_sec=0.0)
    monkeypatch.setattr(
        summarizer,
        "_call_api",
        lambda prompt: {
            "title_ko": "OpenAI 에이전트 평가 업데이트",
            "summary_bullets": ["첫째 요약", "둘째 요약", "셋째 요약"],
            "takeaway": "실무 평가 파이프라인 강화.",
            "tags": ["OpenAI", "#Evals", "Agent"],
        },
    )
    ok_item = summarizer.summarize(cand, "AI 대기업", "2026-12-12T01:00:00Z")
    assert ok_item.title_ko == "OpenAI 에이전트 평가 업데이트"
    assert len(ok_item.summary_bullets) == 3
    assert ok_item.tags == ["openai", "evals", "agent"]
    assert summarizer.warnings == []

    # 2. Malformed / failed API call falls back safely without crashing
    monkeypatch.setattr(
        summarizer,
        "_call_api",
        lambda prompt: (_ for _ in ()).throw(ValueError("bad json")),
    )
    fb_item = summarizer.summarize(cand, "AI 대기업", "2026-12-12T01:00:00Z")
    assert fb_item.id == cand.item_id
    assert len(fb_item.summary_bullets) == 3
    assert len(summarizer.warnings) == 1


def test_pipeline_e2e_dry_run_and_publish_idempotency(tmp_path: Path) -> None:
    data_dir = tmp_path / "data"
    feed_path = tmp_path / "web" / "feed.xml"
    fixed_now = datetime(2026, 12, 12, 1, 0, tzinfo=timezone.utc)

    # 1. Dry-run writes nothing
    dry_report = run_pipeline(
        config_path=CONFIG_PATH,
        data_dir=data_dir,
        feed_path=feed_path,
        site_base_url="https://tester.github.io/ai-news-board",
        dry_run=True,
        mock_llm=True,
        fixture_path=FIXTURE_PATH,
        now_utc=fixed_now,
    )
    assert dry_report.dry_run is True
    assert dry_report.selected_count == 5  # 4 categories + GAME Watch RDF item; excludes promo, noise, in-batch dup
    assert dry_report.stats["batch_duplicate"] == 1
    assert dry_report.stats["keyword_filtered"] == 2
    assert not (data_dir / "latest.json").exists()
    assert not feed_path.exists()

    # 2. Real publish to tmp_path
    pub_report = run_pipeline(
        config_path=CONFIG_PATH,
        data_dir=data_dir,
        feed_path=feed_path,
        site_base_url="https://tester.github.io/ai-news-board",
        dry_run=False,
        mock_llm=True,
        fixture_path=FIXTURE_PATH,
        now_utc=fixed_now,
    )
    assert pub_report.publish_result is not None
    assert pub_report.publish_result.new_count == 5
    latest = json.loads((data_dir / "latest.json").read_text(encoding="utf-8"))
    assert latest["counts"]["total"] == 5
    assert latest["counts"]["web-ai"] == 1
    assert latest["counts"]["streaming"] == 2
    assert latest["counts"]["vtuber-mcn"] == 1
    assert latest["counts"]["ai-bigtech"] == 1

    rss_root = ET.fromstring(feed_path.read_bytes())
    assert len(rss_root.findall("./channel/item")) == 5

    # 3. Re-running same fixture produces 0 new items because seen.json blocks all 6 matching entries (5 unique + 1 duplicate URL)
    rerun_report = run_pipeline(
        config_path=CONFIG_PATH,
        data_dir=data_dir,
        feed_path=feed_path,
        site_base_url="https://tester.github.io/ai-news-board",
        dry_run=False,
        mock_llm=True,
        fixture_path=FIXTURE_PATH,
        now_utc=fixed_now,
    )
    assert rerun_report.selected_count == 0
    assert rerun_report.stats["seen_duplicate"] == 6


def test_cli_dry_run_exit_zero(tmp_path: Path) -> None:
    rc = cli_main(
        [
            "--config",
            str(CONFIG_PATH),
            "--data-dir",
            str(tmp_path / "data"),
            "--feed-out",
            str(tmp_path / "feed.xml"),
            "--fixture",
            str(FIXTURE_PATH),
            "--mock-llm",
            "--dry-run",
            "--max-age-hours",
            "0",
            "--limit",
            "3",
        ]
    )
    assert rc == 0


def test_agy_cli_summarizer_parses_structured_json_and_falls_back(monkeypatch) -> None:
    import subprocess
    from src.summarizer import AgyCliSummarizer

    cand = CandidateEntry(
        entry=RawEntry(
            source_id="toss-tech",
            source_name="Toss Tech",
            category="web-ai",
            lang="ko",
            title="Toss AI Engineering",
            url="https://toss.tech/article/1",
            published_at="2026-12-12T00:00:00Z",
            summary="Toss frontend AI article",
        ),
        normalized_url="https://toss.tech/article/1",
        url_hash="b" * 64,
        item_id="b" * 12,
    )

    def _ok_run(cmd, **kwargs):
        payload = {
            "structured_output": {
                "title_ko": "토스 AI 엔지니어링",
                "summary_bullets": ["첫 번째 요약입니다.", "두 번째 요약입니다.", "세 번째 요약입니다."],
                "takeaway": "실무 적용 가치가 높습니다.",
                "tags": ["ai", "frontend"],
            }
        }
        return subprocess.CompletedProcess(cmd, 0, stdout=json.dumps(payload), stderr="")

    monkeypatch.setattr(subprocess, "run", _ok_run)
    summ = AgyCliSummarizer(agy_bin="agy")
    ok_item = summ.summarize(cand, "웹개발 × AI", "2026-12-12T01:00:00Z")
    assert ok_item.title_ko == "토스 AI 엔지니어링"
    assert len(ok_item.summary_bullets) == 3
    assert summ.warnings == []

    def _fail_run(cmd, **kwargs):
        return subprocess.CompletedProcess(cmd, 1, stdout="", stderr="boom")

    monkeypatch.setattr(subprocess, "run", _fail_run)
    fb_item = summ.summarize(cand, "웹개발 × AI", "2026-12-12T01:00:00Z")
    assert fb_item.title_ko == "Toss AI Engineering"
    assert len(summ.warnings) == 1
