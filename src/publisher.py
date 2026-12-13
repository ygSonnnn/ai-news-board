"""Atomic publisher for data/latest.json, data/items/YYYY-MM.json, data/seen.json, data/sources.json, and web/feed.xml."""

from __future__ import annotations

import json
import os
import re
import tempfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from typing import Any

from src.collector import SourceRunStat
from src.config_loader import CategoryConfig, SourcesConfig
from src.dedup import CandidateEntry
from src.summarizer import SummarizedItem, UsageRunStat

DEFAULT_SITE_BASE_URL = "https://example.github.io/ai-news-board"
DEFAULT_SEEN_RETENTION_DAYS = 365
DEFAULT_USAGE_RETENTION_DAYS = 90
DEFAULT_USAGE_MAX_RECENT_RUNS = 30
KST_TZ = timezone(timedelta(hours=9))
ATOM_NS = "http://www.w3.org/2005/Atom"
_XML_ILLEGAL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


@dataclass(frozen=True)
class PublishResult:
    new_count: int
    total_latest: int
    months_updated: tuple[str, ...]
    latest_path: Path
    seen_path: Path
    feed_path: Path
    sources_path: Path
    hidden_excluded: int = 0


def _clean_xml_text(value: str) -> str:
    return _XML_ILLEGAL_RE.sub("", str(value or ""))


def _parse_iso_utc(value: str | None) -> datetime:
    if value:
        candidate = value[:-1] + "+00:00" if value.endswith("Z") else value
        try:
            dt = datetime.fromisoformat(candidate)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
        except ValueError:
            pass
    return datetime.now(timezone.utc)


def _format_rfc2822_utc(iso_str: str | None) -> str:
    return format_datetime(_parse_iso_utc(iso_str), usegmt=True)


def atomic_write_text(path: Path, content: str) -> None:
    """Write UTF-8 text atomically via temp file + os.replace in target directory."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fp:
            fp.write(content)
            fp.flush()
            os.fsync(fp.fileno())
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def load_json_safe(path: Path, default: Any) -> Any:
    if not path.is_file():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return default


def load_hidden_ids(data_dir: Path) -> set[str]:
    """Load permanently hidden article IDs from data/hidden.json if present."""
    raw = load_json_safe(data_dir / "hidden.json", {})
    ids: set[str] = set()
    if isinstance(raw, dict):
        raw_list = raw.get("hidden_ids")
        if isinstance(raw_list, list):
            for entry in raw_list:
                if isinstance(entry, str) and entry.strip():
                    ids.add(entry.strip())
                elif isinstance(entry, dict) and entry.get("id"):
                    ids.add(str(entry["id"]).strip())
    elif isinstance(raw, list):
        for entry in raw:
            if isinstance(entry, str) and entry.strip():
                ids.add(entry.strip())
    return ids


def _compute_counts(items: list[dict[str, Any]], category_keys: list[str]) -> dict[str, int]:
    counts = {"total": len(items)}
    for key in category_keys:
        counts[key] = 0
    for item in items:
        cat = str(item.get("category", ""))
        if cat in counts:
            counts[cat] += 1
    return counts


def build_sources_catalog(
    config: SourcesConfig,
    updated_at: str,
    source_stats: dict[str, SourceRunStat] | None = None,
    previous_catalog: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build JSON-serializable catalog of categories, feeds, filter rules, and run statuses."""
    prev_source_map: dict[str, dict[str, Any]] = {}
    if isinstance(previous_catalog, dict) and isinstance(previous_catalog.get("categories"), list):
        for cat_obj in previous_catalog["categories"]:
            if isinstance(cat_obj, dict) and isinstance(cat_obj.get("sources"), list):
                for src_obj in cat_obj["sources"]:
                    if isinstance(src_obj, dict) and src_obj.get("id"):
                        prev_source_map[str(src_obj["id"])] = src_obj

    categories_out: list[dict[str, Any]] = []
    total_sources = 0
    enabled_sources = 0

    for cat_key, cat_cfg in config.categories.items():
        sources_out: list[dict[str, Any]] = []
        for src in cat_cfg.sources:
            total_sources += 1
            if src.enabled:
                enabled_sources += 1

            stat = source_stats.get(src.id) if source_stats else None
            prev = prev_source_map.get(src.id, {})

            if stat is not None:
                last_status = stat.status
                last_count = stat.fetched
                last_error = stat.error
                checked_at = stat.checked_at
            else:
                last_status = (
                    "disabled"
                    if not src.enabled
                    else str(prev.get("last_status") or "idle")
                )
                last_count = int(prev.get("last_count") or 0)
                last_error = str(prev.get("last_error") or "")
                checked_at = str(prev.get("checked_at") or "")

            sources_out.append(
                {
                    "id": src.id,
                    "name": src.name,
                    "url": src.url,
                    "type": src.type,
                    "lang": src.lang,
                    "enabled": src.enabled,
                    "require_filter": src.require_filter,
                    "include_keywords": list(src.include_keywords),
                    "exclude_keywords": list(src.exclude_keywords),
                    "note": src.note,
                    "last_status": last_status,
                    "last_count": last_count,
                    "last_error": last_error,
                    "checked_at": checked_at,
                }
            )

        categories_out.append(
            {
                "key": cat_key,
                "label_ko": cat_cfg.label_ko,
                "short_label": cat_cfg.short_label,
                "description": cat_cfg.description,
                "max_items_per_run": cat_cfg.max_items_per_run,
                "default_include_keywords": list(cat_cfg.default_include_keywords),
                "default_exclude_keywords": list(cat_cfg.default_exclude_keywords),
                "sources": sources_out,
            }
        )

    return {
        "schema_version": 1,
        "updated_at": updated_at,
        "summary": {
            "total_categories": len(categories_out),
            "total_sources": total_sources,
            "enabled_sources": enabled_sources,
        },
        "defaults": {
            "max_age_hours": config.defaults.max_age_hours,
            "max_total_items_per_run": config.defaults.max_total_items_per_run,
            "latest_window_days": config.defaults.latest_window_days,
            "latest_max_items": config.defaults.latest_max_items,
            "global_exclude_keywords": list(config.defaults.global_exclude_keywords),
        },
        "categories": categories_out,
    }


def rebuild_sources_catalog(
    config: SourcesConfig,
    data_dir: Path,
    source_stats: dict[str, SourceRunStat] | None = None,
    now_utc: datetime | None = None,
) -> Path:
    """Write data/sources.json atomically from config/sources.yaml and optional run stats."""
    ref_now = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    updated_at = ref_now.strftime("%Y-%m-%dT%H:%M:%SZ")
    sources_path = data_dir / "sources.json"
    previous = load_json_safe(sources_path, None)
    catalog = build_sources_catalog(
        config,
        updated_at=updated_at,
        source_stats=source_stats,
        previous_catalog=previous if isinstance(previous, dict) else None,
    )
    atomic_write_text(
        sources_path,
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
    )
    return sources_path


def build_rss_xml(
    items: list[dict[str, Any]],
    site_base_url: str,
    updated_at: str,
    categories_meta: dict[str, CategoryConfig] | None = None,
    max_items: int = 50,
) -> str:
    """Generate a standards-compliant RSS 2.0 XML document for web/feed.xml."""
    base = (site_base_url or DEFAULT_SITE_BASE_URL).strip().rstrip("/")
    feed_self_url = f"{base}/feed.xml"

    ET.register_namespace("atom", ATOM_NS)
    rss = ET.Element("rss", {"version": "2.0"})
    channel = ET.SubElement(rss, "channel")

    ET.SubElement(channel, "title").text = "AI News Board — 핵심 기술·업계 뉴스 요약"
    ET.SubElement(channel, "link").text = f"{base}/"
    ET.SubElement(channel, "description").text = (
        "웹개발×AI, 스트리밍 플랫폼, 버튜버 MCN, AI 대기업 동향의 한국어 핵심 요약 피드"
    )
    ET.SubElement(channel, "language").text = "ko"
    ET.SubElement(channel, "lastBuildDate").text = _format_rfc2822_utc(updated_at)

    atom_link = ET.SubElement(
        channel,
        f"{{{ATOM_NS}}}link",
        {
            "href": feed_self_url,
            "rel": "self",
            "type": "application/rss+xml",
        },
    )
    atom_link.text = None

    sorted_items = sorted(
        items,
        key=lambda it: str(it.get("published_at", "")),
        reverse=True,
    )[:max_items]

    for it in sorted_items:
        item_id = _clean_xml_text(str(it.get("id", "")))
        category = _clean_xml_text(str(it.get("category", "")))
        cat_label = (
            categories_meta[category].short_label
            if categories_meta and category in categories_meta
            else category
        )
        title_ko = _clean_xml_text(str(it.get("title_ko") or it.get("title_orig") or "(제목 없음)"))
        source = _clean_xml_text(str(it.get("source", "")))
        orig_url = _clean_xml_text(str(it.get("url", "")))
        board_url = f"{base}/#item-{item_id}" if item_id else f"{base}/"

        bullets = it.get("summary_bullets") or []
        takeaway = _clean_xml_text(str(it.get("takeaway", "")))

        desc_lines: list[str] = []
        for b in bullets:
            cleaned = _clean_xml_text(str(b)).strip()
            if cleaned:
                desc_lines.append(f"• {cleaned}")
        if takeaway:
            desc_lines.append(f"시사점: {takeaway}")
        meta_parts = [
            p
            for p in [
                f"출처: {source}" if source else "",
                f"원문: {orig_url}" if orig_url else "",
                f"게시판: {board_url}",
            ]
            if p
        ]
        if meta_parts:
            desc_lines.append(" | ".join(meta_parts))

        item_el = ET.SubElement(channel, "item")
        ET.SubElement(item_el, "title").text = f"[{cat_label}] {title_ko}" if cat_label else title_ko
        ET.SubElement(item_el, "link").text = board_url
        guid_el = ET.SubElement(item_el, "guid", {"isPermaLink": "false"})
        guid_el.text = f"ai-news-board:{item_id}"
        if category:
            ET.SubElement(item_el, "category").text = category
        ET.SubElement(item_el, "pubDate").text = _format_rfc2822_utc(it.get("published_at"))
        ET.SubElement(item_el, "description").text = "\n".join(desc_lines)

    if hasattr(ET, "indent"):
        ET.indent(rss, space="  ")

    xml_body = ET.tostring(rss, encoding="unicode")
    return f'<?xml version="1.0" encoding="UTF-8"?>\n{xml_body}\n'


def publish_items(
    new_items: list[SummarizedItem],
    candidates: list[CandidateEntry],
    config: SourcesConfig,
    data_dir: Path,
    feed_path: Path,
    site_base_url: str,
    now_utc: datetime | None = None,
    seen_retention_days: int = DEFAULT_SEEN_RETENTION_DAYS,
    source_stats: dict[str, SourceRunStat] | None = None,
) -> PublishResult:
    """Atomically update latest.json, monthly archives, seen.json (TTL), sources.json, and web/feed.xml."""
    ref_now = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    updated_at = ref_now.strftime("%Y-%m-%dT%H:%M:%SZ")

    latest_path = data_dir / "latest.json"
    seen_path = data_dir / "seen.json"
    items_dir = data_dir / "items"
    hidden_ids = load_hidden_ids(data_dir)

    existing_latest = load_json_safe(latest_path, {})
    existing_items: list[dict[str, Any]] = []
    # Automatically discard initial sample placeholder items once real items arrive
    if isinstance(existing_latest, dict) and not existing_latest.get("is_sample", False):
        raw_existing = existing_latest.get("items")
        if isinstance(raw_existing, list):
            existing_items = [it for it in raw_existing if isinstance(it, dict)]

    # Merge new items into existing by id
    merged_by_id: dict[str, dict[str, Any]] = {
        str(it["id"]): it for it in existing_items if it.get("id")
    }
    for item in new_items:
        merged_by_id[item.id] = item.to_dict()

    # Apply hidden.json exclusion, latest window days & max items cap
    window_cutoff = ref_now - timedelta(days=config.defaults.latest_window_days)
    hidden_excluded = 0
    latest_items: list[dict[str, Any]] = []
    for it in merged_by_id.values():
        item_id = str(it.get("id", ""))
        if item_id in hidden_ids:
            hidden_excluded += 1
            continue
        if _parse_iso_utc(it.get("published_at")) >= window_cutoff:
            latest_items.append(it)

    latest_items.sort(key=lambda it: str(it.get("published_at", "")), reverse=True)
    latest_items = latest_items[: config.defaults.latest_max_items]

    category_keys = list(config.categories.keys())
    latest_payload = {
        "schema_version": 1,
        "is_sample": False,
        "updated_at": updated_at,
        "counts": _compute_counts(latest_items, category_keys),
        "items": latest_items,
    }
    atomic_write_text(
        latest_path,
        json.dumps(latest_payload, ensure_ascii=False, indent=2) + "\n",
    )

    # Update monthly archives (data/items/YYYY-MM.json)
    by_month: dict[str, list[dict[str, Any]]] = {}
    for item in new_items:
        if item.id in hidden_ids:
            continue
        month_key = _parse_iso_utc(item.published_at).strftime("%Y-%m")
        by_month.setdefault(month_key, []).append(item.to_dict())

    months_updated: list[str] = []
    for month_key, month_new in sorted(by_month.items()):
        month_path = items_dir / f"{month_key}.json"
        existing_month = load_json_safe(month_path, {})
        month_map: dict[str, dict[str, Any]] = {}
        if isinstance(existing_month, dict) and isinstance(existing_month.get("items"), list):
            for it in existing_month["items"]:
                if isinstance(it, dict) and it.get("id") and str(it["id"]) not in hidden_ids:
                    month_map[str(it["id"])] = it
        for it in month_new:
            month_map[str(it["id"])] = it
        month_list = sorted(
            month_map.values(),
            key=lambda it: str(it.get("published_at", "")),
            reverse=True,
        )
        month_payload = {
            "schema_version": 1,
            "month": month_key,
            "updated_at": updated_at,
            "counts": _compute_counts(month_list, category_keys),
            "items": month_list,
        }
        atomic_write_text(
            month_path,
            json.dumps(month_payload, ensure_ascii=False, indent=2) + "\n",
        )
        months_updated.append(month_key)

    # Update seen.json (url_hash -> metadata) & prune expired entries using seen_retention_days TTL
    existing_seen = load_json_safe(seen_path, {})
    seen_map: dict[str, Any] = dict(existing_seen) if isinstance(existing_seen, dict) else {}
    if seen_retention_days > 0:
        prune_cutoff = ref_now - timedelta(days=seen_retention_days)
        for k in list(seen_map.keys()):
            meta = seen_map[k]
            if isinstance(meta, dict) and meta.get("first_seen"):
                if _parse_iso_utc(meta["first_seen"]) < prune_cutoff:
                    del seen_map[k]

    cand_by_id = {c.item_id: c for c in candidates}
    for item in new_items:
        cand = cand_by_id.get(item.id)
        key = cand.url_hash if cand is not None else item.id
        seen_map[key] = {
            "first_seen": updated_at,
            "id": item.id,
            "source": item.source,
            "category": item.category,
        }
    atomic_write_text(
        seen_path,
        json.dumps(seen_map, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
    )

    # Update data/sources.json catalog
    sources_path = rebuild_sources_catalog(
        config,
        data_dir=data_dir,
        source_stats=source_stats,
        now_utc=ref_now,
    )

    # Generate RSS 2.0 web/feed.xml (already excludes hidden_ids)
    rss_xml = build_rss_xml(
        latest_items,
        site_base_url=site_base_url,
        updated_at=updated_at,
        categories_meta=config.categories,
    )
    atomic_write_text(feed_path, rss_xml)

    return PublishResult(
        new_count=len(new_items),
        total_latest=len(latest_items),
        months_updated=tuple(months_updated),
        latest_path=latest_path,
        seen_path=seen_path,
        feed_path=feed_path,
        sources_path=sources_path,
        hidden_excluded=hidden_excluded,
    )


def rebuild_feed_from_latest(
    latest_path: Path,
    feed_path: Path,
    site_base_url: str,
    categories_meta: dict[str, CategoryConfig] | None = None,
) -> int:
    """Rebuild web/feed.xml directly from an existing data/latest.json file (respecting hidden.json)."""
    data = load_json_safe(latest_path, None)
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise ValueError(f"Invalid latest.json file: {latest_path}")
    hidden_ids = load_hidden_ids(latest_path.parent)
    items = [
        it
        for it in data["items"]
        if isinstance(it, dict) and str(it.get("id", "")) not in hidden_ids
    ]
    updated_at = str(
        data.get("updated_at") or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    )
    rss_xml = build_rss_xml(
        items,
        site_base_url=site_base_url,
        updated_at=updated_at,
        categories_meta=categories_meta,
    )
    atomic_write_text(feed_path, rss_xml)
    return len(items)


def record_usage_run(
    data_dir: Path,
    run_stat: UsageRunStat,
    now_utc: datetime | None = None,
    retention_days: int = DEFAULT_USAGE_RETENTION_DAYS,
    max_recent_runs: int = DEFAULT_USAGE_MAX_RECENT_RUNS,
) -> Path:
    """Persist Gemini API token & success/429-fallback usage stats atomically into data/usage.json."""
    ref_now = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    run_at = ref_now.strftime("%Y-%m-%dT%H:%M:%SZ")
    day_key = ref_now.astimezone(KST_TZ).strftime("%Y-%m-%d")

    usage_path = data_dir / "usage.json"
    existing = load_json_safe(usage_path, {})
    if not isinstance(existing, dict):
        existing = {}

    # 1. Load & update daily map (KST date keys, rolling retention_days)
    daily_map: dict[str, dict[str, Any]] = {}
    raw_daily = existing.get("daily")
    if isinstance(raw_daily, list):
        for row in raw_daily:
            if isinstance(row, dict) and row.get("date"):
                daily_map[str(row["date"])] = dict(row)

    cur = daily_map.get(
        day_key,
        {
            "date": day_key,
            "runs": 0,
            "attempted": 0,
            "gemini_success": 0,
            "fallback_429": 0,
            "fallback_other": 0,
            "prompt_tokens": 0,
            "candidates_tokens": 0,
            "total_tokens": 0,
        },
    )
    cur["runs"] = int(cur.get("runs", 0)) + 1
    cur["attempted"] = int(cur.get("attempted", 0)) + run_stat.attempted
    cur["gemini_success"] = int(cur.get("gemini_success", 0)) + run_stat.gemini_success
    cur["fallback_429"] = int(cur.get("fallback_429", 0)) + run_stat.fallback_429
    cur["fallback_other"] = int(cur.get("fallback_other", 0)) + run_stat.fallback_other
    cur["prompt_tokens"] = int(cur.get("prompt_tokens", 0)) + run_stat.prompt_tokens
    cur["candidates_tokens"] = int(cur.get("candidates_tokens", 0)) + run_stat.candidates_tokens
    cur["total_tokens"] = int(cur.get("total_tokens", 0)) + run_stat.total_tokens
    daily_map[day_key] = cur

    cutoff_day = (ref_now.astimezone(KST_TZ) - timedelta(days=max(0, retention_days - 1))).strftime(
        "%Y-%m-%d"
    )
    retained_daily = [
        daily_map[k] for k in sorted(daily_map.keys(), reverse=True) if k >= cutoff_day
    ]

    # 2. Recompute monthly totals from retained daily records
    monthly_map: dict[str, dict[str, Any]] = {}
    for row in retained_daily:
        mkey = str(row["date"])[:7]
        m = monthly_map.setdefault(
            mkey,
            {
                "month": mkey,
                "runs": 0,
                "attempted": 0,
                "gemini_success": 0,
                "fallback_429": 0,
                "fallback_other": 0,
                "prompt_tokens": 0,
                "candidates_tokens": 0,
                "total_tokens": 0,
            },
        )
        for field in (
            "runs",
            "attempted",
            "gemini_success",
            "fallback_429",
            "fallback_other",
            "prompt_tokens",
            "candidates_tokens",
            "total_tokens",
        ):
            m[field] += int(row.get(field, 0))
    monthly_list = [monthly_map[k] for k in sorted(monthly_map.keys(), reverse=True)]

    # 3. Prepend recent run log (newest first, capped at max_recent_runs)
    raw_runs = existing.get("recent_runs")
    recent_runs = [r for r in raw_runs if isinstance(r, dict)] if isinstance(raw_runs, list) else []
    recent_runs.insert(0, run_stat.to_run_dict(run_at))
    recent_runs = recent_runs[:max_recent_runs]

    payload = {
        "schema_version": 1,
        "updated_at": run_at,
        "timezone": "Asia/Seoul",
        "retention_days": retention_days,
        "model": run_stat.model,
        "daily": retained_daily,
        "monthly": monthly_list,
        "recent_runs": recent_runs,
    }
    atomic_write_text(usage_path, json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    return usage_path
