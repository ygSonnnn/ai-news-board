"""CLI entrypoint for the AI News Board collect -> dedup -> summarize -> publish pipeline."""

from __future__ import annotations

import argparse
import os
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Sequence

from src.collector import SourceRunStat, collect_from_fixture, collect_from_sources_with_stats
from src.config_loader import load_sources_config
from src.dedup import filter_and_dedup
from src.publisher import (
    DEFAULT_SITE_BASE_URL,
    PublishResult,
    load_json_safe,
    publish_items,
    rebuild_feed_from_latest,
    rebuild_sources_catalog,
    record_usage_run,
)
from src.summarizer import (
    AgyCliSummarizer,
    BaseSummarizer,
    GeminiSummarizer,
    MockSummarizer,
    SummarizedItem,
)


@dataclass(frozen=True)
class PipelineReport:
    raw_count: int
    selected_count: int
    summarized_count: int
    dry_run: bool
    stats: dict[str, int]
    warnings: tuple[str, ...]
    publish_result: PublishResult | None


def _select_summarizer(mock_llm: bool) -> BaseSummarizer:
    provider = os.environ.get("LLM_PROVIDER", "gemini").strip().lower()
    if mock_llm or provider == "mock":
        return MockSummarizer()
    if provider == "agy":
        return AgyCliSummarizer()
    return GeminiSummarizer()


def run_pipeline(
    *,
    config_path: Path,
    data_dir: Path,
    feed_path: Path,
    site_base_url: str,
    dry_run: bool = False,
    mock_llm: bool = False,
    fixture_path: Path | None = None,
    limit: int | None = None,
    max_age_hours: int | None = None,
    now_utc: datetime | None = None,
    summarizer: BaseSummarizer | None = None,
) -> PipelineReport:
    """Execute the full pipeline end-to-end."""
    ref_now = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    collected_at = ref_now.strftime("%Y-%m-%dT%H:%M:%SZ")

    config = load_sources_config(config_path)

    source_stats: dict[str, SourceRunStat] | None = None
    if fixture_path is not None:
        raw_entries, warnings = collect_from_fixture(fixture_path, config, now_utc=ref_now)
    else:
        raw_entries, warnings, source_stats = collect_from_sources_with_stats(
            config, now_utc=ref_now
        )

    seen_raw = load_json_safe(data_dir / "seen.json", {})
    seen_map = seen_raw if isinstance(seen_raw, dict) else {}

    effective_age = max_age_hours
    if effective_age is None and os.environ.get("MAX_AGE_HOURS"):
        try:
            effective_age = int(os.environ["MAX_AGE_HOURS"])
        except ValueError:
            effective_age = None

    candidates, stats = filter_and_dedup(
        raw_entries,
        config,
        seen_map,
        max_age_hours=effective_age,
        total_limit=limit,
        now_utc=ref_now,
    )

    active_summarizer = summarizer or _select_summarizer(mock_llm=mock_llm)
    summarized_items: list[SummarizedItem] = []

    for cand in candidates:
        cat_cfg = config.categories[cand.entry.category]
        summarized_items.append(
            active_summarizer.summarize(cand, cat_cfg.label_ko, collected_at)
        )

    if getattr(active_summarizer, "warnings", None):
        warnings.extend(active_summarizer.warnings)

    publish_res: PublishResult | None = None
    if not dry_run:
        if summarized_items:
            publish_res = publish_items(
                new_items=summarized_items,
                candidates=candidates,
                config=config,
                data_dir=data_dir,
                feed_path=feed_path,
                site_base_url=site_base_url,
                now_utc=ref_now,
                source_stats=source_stats,
            )
        else:
            # Keep sources.json catalog & feed.xml synced even on zero-new-items runs
            rebuild_sources_catalog(
                config,
                data_dir=data_dir,
                source_stats=source_stats,
                now_utc=ref_now,
            )
            if (data_dir / "latest.json").is_file():
                rebuild_feed_from_latest(
                    data_dir / "latest.json",
                    feed_path,
                    site_base_url=site_base_url,
                    categories_meta=config.categories,
                )

    if not dry_run and isinstance(active_summarizer, GeminiSummarizer) and active_summarizer.usage.attempted > 0:
        record_usage_run(data_dir, active_summarizer.usage, now_utc=ref_now)

    return PipelineReport(
        raw_count=len(raw_entries),
        selected_count=len(candidates),
        summarized_count=len(summarized_items),
        dry_run=dry_run,
        stats=stats,
        warnings=tuple(warnings),
        publish_result=publish_res,
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m src.pipeline",
        description="AI News Board: RSS 수집 · 중복 제거 · Gemini 요약 · JSON/RSS 발행 파이프라인",
    )
    parser.add_argument(
        "--config",
        type=Path,
        default=Path("config/sources.yaml"),
        help="Path to sources.yaml (default: config/sources.yaml)",
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path("data"),
        help="Directory for latest.json, seen.json, items/ (default: data)",
    )
    parser.add_argument(
        "--feed-out",
        type=Path,
        default=Path("web/feed.xml"),
        help="Output path for RSS 2.0 feed.xml (default: web/feed.xml)",
    )
    parser.add_argument(
        "--site-url",
        type=str,
        default="",
        help="Base URL of the published board (overrides SITE_BASE_URL env)",
    )
    parser.add_argument(
        "--fixture",
        type=Path,
        default=None,
        help="Optional local JSON/XML fixture path for offline runs",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Override max total items per run",
    )
    parser.add_argument(
        "--max-age-hours",
        type=int,
        default=None,
        help="Override max age in hours (0 disables age filtering)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Run collection, dedup, and summarization without writing output files",
    )
    parser.add_argument(
        "--mock-llm",
        action="store_true",
        help="Use deterministic offline MockSummarizer instead of Gemini API",
    )
    parser.add_argument(
        "--rebuild-feed-only",
        action="store_true",
        help="Rebuild web/feed.xml directly from existing data/latest.json and exit",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    site_url = (
        args.site_url.strip()
        or os.environ.get("SITE_BASE_URL", "").strip()
        or DEFAULT_SITE_BASE_URL
    )

    if args.rebuild_feed_only:
        config = load_sources_config(args.config)
        sources_path = rebuild_sources_catalog(config, data_dir=args.data_dir)
        count = rebuild_feed_from_latest(
            args.data_dir / "latest.json",
            args.feed_out,
            site_base_url=site_url,
            categories_meta=config.categories,
        )
        print(
            f"[OK] Rebuilt {sources_path} and {args.feed_out} from "
            f"{args.data_dir / 'latest.json'} ({count} items)"
        )
        return 0

    report = run_pipeline(
        config_path=args.config,
        data_dir=args.data_dir,
        feed_path=args.feed_out,
        site_base_url=site_url,
        dry_run=args.dry_run,
        mock_llm=args.mock_llm,
        fixture_path=args.fixture,
        limit=args.limit,
        max_age_hours=args.max_age_hours,
    )

    for warn in report.warnings:
        print(f"[WARN] {warn}", file=sys.stderr)

    mode = "DRY-RUN" if report.dry_run else "PUBLISHED"
    print(
        f"[{mode}] raw={report.raw_count} selected={report.selected_count} "
        f"summarized={report.summarized_count} stats={report.stats}"
    )
    if report.publish_result is not None:
        print(
            f"[OUTPUT] latest={report.publish_result.latest_path} "
            f"(total={report.publish_result.total_latest}), "
            f"feed={report.publish_result.feed_path}, "
            f"months={list(report.publish_result.months_updated)}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
