"""URL normalization, SHA-256 deduplication, keyword filtering, and run caps."""

from __future__ import annotations

import difflib
import hashlib
import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from src.collector import RawEntry
from src.config_loader import CategoryConfig, SourceConfig, SourcesConfig

TRACKING_PARAM_PREFIXES = ("utm_",)
TRACKING_PARAM_EXACT = frozenset(
    {
        "fbclid",
        "gclid",
        "dclid",
        "yclid",
        "msclkid",
        "mc_cid",
        "mc_eid",
        "ref",
        "ref_src",
        "ref_url",
        "spm",
        "si",
        "oc",
        "igshid",
        "feature",
        "source",
    }
)


@dataclass(frozen=True)
class CandidateEntry:
    entry: RawEntry
    normalized_url: str
    url_hash: str
    item_id: str


def normalize_url(raw_url: str) -> str:
    """Normalize HTTP(S) URL by removing tracking params, fragments, and trailing slashes."""
    if not raw_url or not isinstance(raw_url, str):
        return ""

    parsed = urlparse(raw_url.strip())
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https") or not parsed.netloc:
        return ""

    hostname = (parsed.hostname or "").lower()
    if not hostname:
        return ""

    port = parsed.port
    if (scheme == "http" and port == 80) or (scheme == "https" and port == 443):
        port = None
    netloc = f"{hostname}:{port}" if port else hostname

    path = parsed.path or "/"
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")

    filtered_query: list[tuple[str, str]] = []
    for k, v in parse_qsl(parsed.query, keep_blank_values=False):
        kl = k.lower()
        if any(kl.startswith(prefix) for prefix in TRACKING_PARAM_PREFIXES):
            continue
        if kl in TRACKING_PARAM_EXACT:
            continue
        filtered_query.append((k, v))
    filtered_query.sort(key=lambda pair: (pair[0], pair[1]))
    query = urlencode(filtered_query, doseq=True)

    return urlunparse((scheme, netloc, path, "", query, ""))


def compute_url_hash(normalized_url: str) -> str:
    """Return full SHA-256 hex digest of normalized URL."""
    return hashlib.sha256(normalized_url.encode("utf-8")).hexdigest()


_TRAILING_MEDIA_RE = re.compile(r"\s+[-–—|]\s+[^-–—|]{2,45}$")
_BRACKET_PREFIX_RE = re.compile(r"^(?:[\[\(【（][^\]\)】）]{1,20}[\]\)】）]\s*)+")
_NON_WORD_RE = re.compile(r"[^\w가-힣ぁ-んァ-ヶ一-龯]+", re.UNICODE)


def compute_item_id(normalized_url: str) -> str:
    """Return deterministic 12-char ID derived from normalized URL hash."""
    return compute_url_hash(normalized_url)[:12]


def normalize_title(title: str) -> str:
    """Normalize article title for cross-URL duplicate detection (strip media suffix & punctuation)."""
    if not title or not isinstance(title, str):
        return ""
    text = unicodedata.normalize("NFKC", title).strip()
    text = _BRACKET_PREFIX_RE.sub("", text).strip()
    stripped = _TRAILING_MEDIA_RE.sub("", text).strip()
    if len(stripped) >= 12:
        text = stripped
    return _NON_WORD_RE.sub("", text.lower())


def are_titles_duplicate(norm_a: str, norm_b: str, threshold: float = 0.85) -> bool:
    """Return True if two normalized titles represent the same article/press release."""
    if not norm_a or not norm_b:
        return False
    if norm_a == norm_b:
        return True
    shorter, longer = (norm_a, norm_b) if len(norm_a) <= len(norm_b) else (norm_b, norm_a)
    if len(shorter) >= 14 and shorter in longer and (len(shorter) / len(longer)) >= 0.80:
        return True
    if len(shorter) >= 10:
        return difflib.SequenceMatcher(None, norm_a, norm_b).ratio() >= threshold
    return False


def matches_keywords(
    entry: RawEntry,
    source: SourceConfig | None,
    category: CategoryConfig,
    global_exclude_keywords: tuple[str, ...] = (),
) -> bool:
    """Check global/category/source exclude and include keyword rules."""
    haystack = f"{entry.title} {entry.summary}".lower()

    excludes: list[str] = list(global_exclude_keywords)
    excludes.extend(category.default_exclude_keywords)
    if source is not None:
        excludes.extend(source.exclude_keywords)

    for kw in excludes:
        if kw.lower() in haystack:
            return False

    require_filter = source.require_filter if source is not None else False
    if not require_filter:
        return True

    includes = (
        source.include_keywords
        if (source is not None and source.include_keywords)
        else category.default_include_keywords
    )
    if not includes:
        return True

    return any(kw.lower() in haystack for kw in includes)


def _parse_iso_utc(iso_str: str) -> datetime | None:
    try:
        candidate = iso_str[:-1] + "+00:00" if iso_str.endswith("Z") else iso_str
        dt = datetime.fromisoformat(candidate)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except (TypeError, ValueError):
        return None


def is_within_max_age(
    published_at: str,
    max_age_hours: int,
    now_utc: datetime | None = None,
) -> bool:
    """Return True if entry is within max_age_hours of now_utc (0 disables check)."""
    if max_age_hours <= 0:
        return True
    pub_dt = _parse_iso_utc(published_at)
    if pub_dt is None:
        return True
    ref = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    cutoff = ref - timedelta(hours=max_age_hours)
    return pub_dt >= cutoff


def filter_and_dedup(
    entries: list[RawEntry],
    config: SourcesConfig,
    seen_map: dict[str, Any],
    max_age_hours: int | None = None,
    total_limit: int | None = None,
    now_utc: datetime | None = None,
) -> tuple[list[CandidateEntry], dict[str, int]]:
    """Filter, deduplicate, and cap collected entries fairly across categories."""
    effective_age = config.defaults.max_age_hours if max_age_hours is None else max_age_hours
    effective_total_limit = (
        config.defaults.max_total_items_per_run if total_limit is None else total_limit
    )

    stats = {
        "raw_total": len(entries),
        "invalid_url": 0,
        "unknown_category": 0,
        "too_old": 0,
        "keyword_filtered": 0,
        "seen_duplicate": 0,
        "batch_duplicate": 0,
        "title_duplicate": 0,
        "capped": 0,
        "selected": 0,
    }

    seen_ids = {
        str(val.get("id"))
        for val in seen_map.values()
        if isinstance(val, dict) and val.get("id")
    }
    batch_hashes: set[str] = set()
    batch_titles: list[str] = []
    by_category: dict[str, list[CandidateEntry]] = {k: [] for k in config.categories}

    # Prefer direct 1st-party feeds over Google News aggregators (newest-first within each tier)
    ordered_entries = sorted(entries, key=lambda e: e.published_at, reverse=True)
    ordered_entries.sort(
        key=lambda e: 1
        if ((src := config.get_source(e.source_id)) is not None and src.type == "google_news_rss")
        else 0
    )

    for entry in ordered_entries:
        cat_cfg = config.categories.get(entry.category)
        if cat_cfg is None:
            stats["unknown_category"] += 1
            continue

        norm_url = normalize_url(entry.url)
        if not norm_url:
            stats["invalid_url"] += 1
            continue

        if not is_within_max_age(entry.published_at, effective_age, now_utc=now_utc):
            stats["too_old"] += 1
            continue

        src_cfg = config.get_source(entry.source_id)
        if not matches_keywords(
            entry,
            src_cfg,
            cat_cfg,
            global_exclude_keywords=config.defaults.global_exclude_keywords,
        ):
            stats["keyword_filtered"] += 1
            continue

        url_hash = compute_url_hash(norm_url)
        item_id = url_hash[:12]

        if url_hash in seen_map or item_id in seen_map or item_id in seen_ids:
            stats["seen_duplicate"] += 1
            continue

        if url_hash in batch_hashes:
            stats["batch_duplicate"] += 1
            continue

        norm_title = normalize_title(entry.title)
        if norm_title and any(are_titles_duplicate(norm_title, prev) for prev in batch_titles):
            stats["title_duplicate"] += 1
            continue

        batch_hashes.add(url_hash)
        if norm_title:
            batch_titles.append(norm_title)

        by_category[entry.category].append(
            CandidateEntry(
                entry=entry,
                normalized_url=norm_url,
                url_hash=url_hash,
                item_id=item_id,
            )
        )

    # Sort each category newest-first, apply per-source cap, and apply per-category cap
    per_source_limit = config.defaults.per_source_limit
    cat_queues: dict[str, list[CandidateEntry]] = {}
    for cat_key, cat_items in by_category.items():
        cat_items.sort(key=lambda c: c.entry.published_at, reverse=True)
        if per_source_limit > 0:
            source_counts: dict[str, int] = {}
            source_filtered: list[CandidateEntry] = []
            for cand in cat_items:
                cnt = source_counts.get(cand.entry.source_id, 0)
                if cnt >= per_source_limit:
                    stats["capped"] += 1
                    continue
                source_counts[cand.entry.source_id] = cnt + 1
                source_filtered.append(cand)
        else:
            source_filtered = cat_items

        cat_cap = config.categories[cat_key].max_items_per_run
        kept = source_filtered[:cat_cap]
        stats["capped"] += max(0, len(source_filtered) - len(kept))
        cat_queues[cat_key] = kept

    # Balanced round-robin selection up to effective_total_limit
    selected: list[CandidateEntry] = []
    cat_keys = list(config.categories.keys())
    idx = 0
    while effective_total_limit <= 0 or len(selected) < effective_total_limit:
        picked_any = False
        for cat_key in cat_keys:
            queue = cat_queues[cat_key]
            if idx < len(queue):
                selected.append(queue[idx])
                picked_any = True
                if effective_total_limit > 0 and len(selected) >= effective_total_limit:
                    break
        if not picked_any:
            break
        idx += 1

    total_after_cat_cap = sum(len(q) for q in cat_queues.values())
    stats["capped"] += max(0, total_after_cat_cap - len(selected))

    # Final ordering newest-first
    selected.sort(key=lambda c: c.entry.published_at, reverse=True)
    stats["selected"] = len(selected)
    return selected, stats
