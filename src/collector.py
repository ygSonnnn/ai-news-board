"""Collect and normalize RSS 2.0 / Atom / RDF / Google News feed entries."""

from __future__ import annotations

import html
import json
import re
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, Callable

from src.config_loader import SourceConfig, SourcesConfig

try:
    import feedparser as _feedparser  # type: ignore
except ImportError:  # pragma: no cover - optional fallback
    _feedparser = None

_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")


@dataclass(frozen=True)
class RawEntry:
    source_id: str
    source_name: str
    category: str
    lang: str
    title: str
    url: str
    summary: str
    published_at: str  # ISO-8601 UTC string ending in 'Z'


@dataclass(frozen=True)
class SourceRunStat:
    source_id: str
    category: str
    status: str  # "ok" | "error" | "disabled" | "idle"
    fetched: int = 0
    error: str = ""
    checked_at: str = ""


def strip_html(raw: str | None) -> str:
    """Remove HTML markup and normalize whitespace."""
    if not raw:
        return ""
    unescaped = html.unescape(str(raw))
    no_tags = _TAG_RE.sub(" ", unescaped)
    return _WS_RE.sub(" ", html.unescape(no_tags)).strip()


def parse_datetime_utc(value: str | None, fallback: datetime | None = None) -> str:
    """Parse RFC 2822 or ISO-8601 date string into UTC ISO-8601 ('...Z')."""
    default_dt = fallback or datetime.now(timezone.utc)
    if not value or not str(value).strip():
        return default_dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    text = str(value).strip()

    # 1. Try ISO-8601
    iso_candidate = text[:-1] + "+00:00" if text.endswith("Z") else text
    try:
        dt = datetime.fromisoformat(iso_candidate)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        pass

    # 2. Try RFC 2822 (standard RSS pubDate)
    try:
        dt = parsedate_to_datetime(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (TypeError, ValueError):
        pass

    return default_dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _local_name(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[1].lower()
    return tag.lower()


def _child_text(elem: ET.Element, *names: str) -> str:
    wanted = {n.lower() for n in names}
    for child in elem:
        if _local_name(child.tag) in wanted:
            text = "".join(child.itertext()).strip()
            if text:
                return text
    return ""


def _atom_link(entry_elem: ET.Element) -> str:
    fallback = ""
    for child in entry_elem:
        if _local_name(child.tag) == "link":
            href = (child.attrib.get("href") or "").strip()
            rel = (child.attrib.get("rel") or "alternate").strip().lower()
            if href:
                if rel == "alternate":
                    return href
                if not fallback:
                    fallback = href
            elif child.text and child.text.strip():
                if not fallback:
                    fallback = child.text.strip()
    return fallback


def _parse_with_elementtree(
    xml_bytes: bytes,
    source: SourceConfig,
    category: str,
    now_utc: datetime | None = None,
) -> list[RawEntry]:
    root = ET.fromstring(xml_bytes)
    root_name = _local_name(root.tag)
    entries: list[RawEntry] = []

    if root_name == "feed":
        # Atom 1.0
        for child in root:
            if _local_name(child.tag) != "entry":
                continue
            title = strip_html(_child_text(child, "title"))
            url = _atom_link(child)
            summary = strip_html(_child_text(child, "summary", "content"))
            raw_date = _child_text(child, "published", "updated")
            if not title or not url:
                continue
            entries.append(
                RawEntry(
                    source_id=source.id,
                    source_name=source.name,
                    category=category,
                    lang=source.lang,
                    title=title,
                    url=url,
                    summary=summary,
                    published_at=parse_datetime_utc(raw_date, fallback=now_utc),
                )
            )
        return entries

    # RSS 2.0 (<rss><channel><item>) or RDF / RSS 1.0 (<rdf:RDF><item>)
    item_elems = [el for el in root.iter() if _local_name(el.tag) == "item"]
    for item in item_elems:
        title = strip_html(_child_text(item, "title"))
        url = _child_text(item, "link")
        if not url:
            guid_text = _child_text(item, "guid")
            if guid_text.startswith(("http://", "https://")):
                url = guid_text
        summary = strip_html(_child_text(item, "description", "encoded", "summary"))
        raw_date = _child_text(item, "pubdate", "date", "published", "updated")
        if not title or not url:
            continue
        entries.append(
            RawEntry(
                source_id=source.id,
                source_name=source.name,
                category=category,
                lang=source.lang,
                title=title,
                url=url,
                summary=summary,
                published_at=parse_datetime_utc(raw_date, fallback=now_utc),
            )
        )
    return entries


def _parse_with_feedparser(
    xml_bytes: bytes,
    source: SourceConfig,
    category: str,
    now_utc: datetime | None = None,
) -> list[RawEntry]:
    if _feedparser is None:
        return []
    parsed = _feedparser.parse(xml_bytes)
    entries: list[RawEntry] = []
    for item in parsed.get("entries", []):
        title = strip_html(item.get("title", ""))
        url = str(item.get("link", "")).strip()
        summary = strip_html(item.get("summary") or item.get("description") or "")
        raw_date = item.get("published") or item.get("updated") or ""
        if not raw_date and item.get("published_parsed"):
            try:
                t = item["published_parsed"]
                dt = datetime(t.tm_year, t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec, tzinfo=timezone.utc)
                raw_date = dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            except Exception:
                raw_date = ""
        if not title or not url:
            continue
        entries.append(
            RawEntry(
                source_id=source.id,
                source_name=source.name,
                category=category,
                lang=source.lang,
                title=title,
                url=url,
                summary=summary,
                published_at=parse_datetime_utc(raw_date, fallback=now_utc),
            )
        )
    return entries


def parse_feed_xml(
    xml_bytes: bytes,
    source: SourceConfig,
    category: str,
    now_utc: datetime | None = None,
) -> list[RawEntry]:
    """Parse RSS 2.0 / Atom / RDF XML bytes with ElementTree primary and feedparser fallback."""
    try:
        entries = _parse_with_elementtree(xml_bytes, source, category, now_utc=now_utc)
        if entries:
            return entries
    except ET.ParseError:
        if _feedparser is None:
            raise

    if _feedparser is not None:
        return _parse_with_feedparser(xml_bytes, source, category, now_utc=now_utc)
    return []


def fetch_feed_bytes(url: str, timeout_sec: float, user_agent: str) -> bytes:
    """Fetch raw feed bytes over HTTP(S) using stdlib urllib."""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": user_agent,
            "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        return resp.read()


def collect_from_sources_with_stats(
    config: SourcesConfig,
    timeout_sec: float | None = None,
    fetcher: Callable[[str, float, str], bytes] = fetch_feed_bytes,
    now_utc: datetime | None = None,
) -> tuple[list[RawEntry], list[str], dict[str, SourceRunStat]]:
    """Collect entries across all enabled sources with soft-fail isolation and per-source stats."""
    effective_timeout = timeout_sec if timeout_sec is not None else config.defaults.feed_timeout_sec
    user_agent = config.defaults.user_agent
    checked_at = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
    collected: list[RawEntry] = []
    warnings: list[str] = []
    stats: dict[str, SourceRunStat] = {}
    seen_google_news = False

    for cat_key, cat_cfg in config.categories.items():
        for src in cat_cfg.sources:
            if not src.enabled:
                stats[src.id] = SourceRunStat(
                    source_id=src.id,
                    category=cat_key,
                    status="disabled",
                    fetched=0,
                    checked_at=checked_at,
                )
                continue
            try:
                if fetcher is fetch_feed_bytes and "news.google.com" in src.url:
                    if seen_google_news:
                        time.sleep(1.0)
                    seen_google_news = True
                raw_bytes = fetcher(src.url, effective_timeout, user_agent)
                entries = parse_feed_xml(raw_bytes, src, cat_key, now_utc=now_utc)
                collected.extend(entries)
                stats[src.id] = SourceRunStat(
                    source_id=src.id,
                    category=cat_key,
                    status="ok",
                    fetched=len(entries),
                    checked_at=checked_at,
                )
            except (urllib.error.URLError, TimeoutError, OSError, ET.ParseError, ValueError) as exc:
                warnings.append(f"[{cat_key}/{src.id}] 수집 실패 (스킵): {exc}")
                stats[src.id] = SourceRunStat(
                    source_id=src.id,
                    category=cat_key,
                    status="error",
                    fetched=0,
                    error=str(exc)[:200],
                    checked_at=checked_at,
                )
            except Exception as exc:  # pragma: no cover - defensive soft-fail
                warnings.append(f"[{cat_key}/{src.id}] 예기치 않은 수집 오류 (스킵): {exc}")
                stats[src.id] = SourceRunStat(
                    source_id=src.id,
                    category=cat_key,
                    status="error",
                    fetched=0,
                    error=str(exc)[:200],
                    checked_at=checked_at,
                )

    return collected, warnings, stats


def collect_from_sources(
    config: SourcesConfig,
    timeout_sec: float | None = None,
    fetcher: Callable[[str, float, str], bytes] = fetch_feed_bytes,
    now_utc: datetime | None = None,
) -> tuple[list[RawEntry], list[str]]:
    """Collect entries across all enabled sources with per-source soft-fail isolation."""
    collected, warnings, _ = collect_from_sources_with_stats(
        config,
        timeout_sec=timeout_sec,
        fetcher=fetcher,
        now_utc=now_utc,
    )
    return collected, warnings


def collect_from_fixture(
    fixture_path: Path | str,
    config: SourcesConfig,
    now_utc: datetime | None = None,
) -> tuple[list[RawEntry], list[str]]:
    """Load entries from a local JSON or XML fixture for offline E2E runs."""
    path = Path(fixture_path)
    if not path.is_file():
        raise FileNotFoundError(f"Fixture file not found: {path}")

    raw_bytes = path.read_bytes()
    warnings: list[str] = []

    # Support single XML feed fixture
    if path.suffix.lower() in (".xml", ".rss", ".atom", ".rdf"):
        first_cat = next(iter(config.categories.keys()))
        first_src = config.categories[first_cat].sources[0]
        return parse_feed_xml(raw_bytes, first_src, first_cat, now_utc=now_utc), warnings

    payload: Any = json.loads(raw_bytes.decode("utf-8"))
    entries: list[RawEntry] = []

    # Format A: {"feeds": [{"category": ..., "source_id": ..., "xml": "..."}]}
    if isinstance(payload, dict) and isinstance(payload.get("feeds"), list):
        for feed_spec in payload["feeds"]:
            cat_key = str(feed_spec.get("category", "")).strip()
            sid = str(feed_spec.get("source_id", "")).strip()
            src = config.get_source(sid)
            if src is None:
                src = SourceConfig(
                    id=sid or "fixture",
                    name=str(feed_spec.get("source_name", sid or "Fixture Feed")),
                    url=str(feed_spec.get("url", "https://example.com/feed.xml")),
                    type="rss",
                    lang=str(feed_spec.get("lang", "en")),
                )
            xml_str = str(feed_spec.get("xml", ""))
            try:
                entries.extend(parse_feed_xml(xml_str.encode("utf-8"), src, cat_key, now_utc=now_utc))
            except Exception as exc:
                warnings.append(f"[{cat_key}/{src.id}] 픽스처 XML 파싱 실패 (스킵): {exc}")
        return entries, warnings

    # Format B: {"entries": [...]} or raw list of dicts
    raw_list = payload.get("entries", []) if isinstance(payload, dict) else payload
    if not isinstance(raw_list, list):
        raise ValueError("Unsupported fixture JSON structure.")

    for row in raw_list:
        if not isinstance(row, dict):
            continue
        cat_key = str(row.get("category", "")).strip()
        sid = str(row.get("source_id", "fixture")).strip()
        src = config.get_source(sid)
        entries.append(
            RawEntry(
                source_id=sid,
                source_name=str(row.get("source_name") or (src.name if src else sid)),
                category=cat_key,
                lang=str(row.get("lang") or (src.lang if src else "en")).lower(),
                title=strip_html(str(row.get("title", ""))),
                url=str(row.get("url", "")).strip(),
                summary=strip_html(str(row.get("summary", ""))),
                published_at=parse_datetime_utc(row.get("published_at"), fallback=now_utc),
            )
        )

    return entries, warnings
