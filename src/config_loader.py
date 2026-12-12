"""Load and validate config/sources.yaml."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import yaml

VALID_SOURCE_TYPES = frozenset({"rss", "atom", "google_news_rss"})
VALID_LANGS = frozenset({"ko", "en", "ja"})


class ConfigError(ValueError):
    """Raised when config/sources.yaml is missing required fields or invalid."""


@dataclass(frozen=True)
class PipelineDefaults:
    max_age_hours: int = 48
    max_total_items_per_run: int = 25
    default_max_items_per_category: int = 6
    per_source_limit: int = 0
    latest_window_days: int = 14
    latest_max_items: int = 200
    feed_timeout_sec: float = 10.0
    user_agent: str = "ai-news-board-bot/0.1 (+https://github.com/ai-news-board)"
    global_exclude_keywords: tuple[str, ...] = ()


@dataclass(frozen=True)
class SourceConfig:
    id: str
    name: str
    url: str
    type: str
    lang: str
    enabled: bool = True
    require_filter: bool = False
    include_keywords: tuple[str, ...] = ()
    exclude_keywords: tuple[str, ...] = ()
    note: str = ""


@dataclass(frozen=True)
class CategoryConfig:
    key: str
    label_ko: str
    short_label: str
    description: str
    max_items_per_run: int
    default_include_keywords: tuple[str, ...] = ()
    default_exclude_keywords: tuple[str, ...] = ()
    sources: tuple[SourceConfig, ...] = ()


@dataclass(frozen=True)
class SourcesConfig:
    version: int
    defaults: PipelineDefaults
    categories: dict[str, CategoryConfig] = field(default_factory=dict)

    def get_source(self, source_id: str) -> SourceConfig | None:
        for cat in self.categories.values():
            for src in cat.sources:
                if src.id == source_id:
                    return src
        return None


def _as_str_tuple(raw: Any, field_name: str) -> tuple[str, ...]:
    if raw is None:
        return ()
    if not isinstance(raw, list):
        raise ConfigError(f"Field '{field_name}' must be a list of strings.")
    result: list[str] = []
    for item in raw:
        if not isinstance(item, str):
            raise ConfigError(f"Field '{field_name}' contains non-string value: {item!r}")
        cleaned = item.strip()
        if cleaned:
            result.append(cleaned)
    return tuple(result)


def _validate_url(url: str, source_id: str) -> str:
    if not isinstance(url, str) or not url.strip():
        raise ConfigError(f"Source '{source_id}' has empty url.")
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ConfigError(f"Source '{source_id}' has invalid http(s) url: {url!r}")
    return url.strip()


def load_sources_config(path: Path | str) -> SourcesConfig:
    """Load and strictly validate sources.yaml."""
    config_path = Path(path)
    if not config_path.is_file():
        raise ConfigError(f"Config file not found: {config_path}")

    try:
        raw = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        raise ConfigError(f"Failed to parse YAML ({config_path}): {exc}") from exc

    if not isinstance(raw, dict):
        raise ConfigError("Root of sources.yaml must be a mapping.")

    version = raw.get("version")
    if version != 1:
        raise ConfigError(f"Unsupported sources.yaml version: {version!r} (expected 1).")

    raw_defaults = raw.get("defaults") or {}
    if not isinstance(raw_defaults, dict):
        raise ConfigError("'defaults' must be a mapping.")

    defaults = PipelineDefaults(
        max_age_hours=int(raw_defaults.get("max_age_hours", 48)),
        max_total_items_per_run=int(raw_defaults.get("max_total_items_per_run", 25)),
        default_max_items_per_category=int(raw_defaults.get("default_max_items_per_category", 6)),
        per_source_limit=max(0, int(raw_defaults.get("per_source_limit", 0))),
        latest_window_days=int(raw_defaults.get("latest_window_days", 14)),
        latest_max_items=int(raw_defaults.get("latest_max_items", 200)),
        feed_timeout_sec=float(raw_defaults.get("feed_timeout_sec", 10.0)),
        user_agent=str(
            raw_defaults.get(
                "user_agent",
                "ai-news-board-bot/0.1 (+https://github.com/ai-news-board)",
            )
        ),
        global_exclude_keywords=_as_str_tuple(
            raw_defaults.get("global_exclude_keywords"), "defaults.global_exclude_keywords"
        ),
    )

    raw_categories = raw.get("categories")
    if not isinstance(raw_categories, dict) or not raw_categories:
        raise ConfigError("'categories' must be a non-empty mapping.")

    categories: dict[str, CategoryConfig] = {}
    seen_source_ids: set[str] = set()

    for cat_key, raw_cat in raw_categories.items():
        if not isinstance(cat_key, str) or not cat_key.strip():
            raise ConfigError(f"Invalid category key: {cat_key!r}")
        if not isinstance(raw_cat, dict):
            raise ConfigError(f"Category '{cat_key}' must be a mapping.")

        label_ko = str(raw_cat.get("label_ko", "")).strip()
        short_label = str(raw_cat.get("short_label", "")).strip() or label_ko
        if not label_ko:
            raise ConfigError(f"Category '{cat_key}' missing required 'label_ko'.")

        max_items = int(raw_cat.get("max_items_per_run", defaults.default_max_items_per_category))
        if max_items <= 0:
            raise ConfigError(f"Category '{cat_key}' max_items_per_run must be > 0.")

        raw_sources = raw_cat.get("sources")
        if not isinstance(raw_sources, list):
            raise ConfigError(f"Category '{cat_key}' must define a 'sources' list.")

        parsed_sources: list[SourceConfig] = []
        for idx, raw_src in enumerate(raw_sources):
            if not isinstance(raw_src, dict):
                raise ConfigError(f"Category '{cat_key}' source[{idx}] must be a mapping.")
            sid = str(raw_src.get("id", "")).strip()
            if not sid:
                raise ConfigError(f"Category '{cat_key}' source[{idx}] missing 'id'.")
            if sid in seen_source_ids:
                raise ConfigError(f"Duplicate source id detected: '{sid}'.")
            seen_source_ids.add(sid)

            name = str(raw_src.get("name", "")).strip()
            if not name:
                raise ConfigError(f"Source '{sid}' missing 'name'.")

            url = _validate_url(str(raw_src.get("url", "")), sid)
            stype = str(raw_src.get("type", "")).strip()
            if stype not in VALID_SOURCE_TYPES:
                raise ConfigError(
                    f"Source '{sid}' has invalid type '{stype}' (valid: {sorted(VALID_SOURCE_TYPES)})."
                )

            lang = str(raw_src.get("lang", "")).strip().lower()
            if lang not in VALID_LANGS:
                raise ConfigError(
                    f"Source '{sid}' has invalid lang '{lang}' (valid: {sorted(VALID_LANGS)})."
                )

            enabled = raw_src.get("enabled", True)
            if not isinstance(enabled, bool):
                raise ConfigError(f"Source '{sid}' field 'enabled' must be boolean.")

            require_filter = raw_src.get("require_filter", False)
            if not isinstance(require_filter, bool):
                raise ConfigError(f"Source '{sid}' field 'require_filter' must be boolean.")

            parsed_sources.append(
                SourceConfig(
                    id=sid,
                    name=name,
                    url=url,
                    type=stype,
                    lang=lang,
                    enabled=enabled,
                    require_filter=require_filter,
                    include_keywords=_as_str_tuple(
                        raw_src.get("include_keywords"), f"sources.{sid}.include_keywords"
                    ),
                    exclude_keywords=_as_str_tuple(
                        raw_src.get("exclude_keywords"), f"sources.{sid}.exclude_keywords"
                    ),
                    note=str(raw_src.get("note", "")).strip(),
                )
            )

        categories[cat_key] = CategoryConfig(
            key=cat_key,
            label_ko=label_ko,
            short_label=short_label,
            description=str(raw_cat.get("description", "")).strip(),
            max_items_per_run=max_items,
            default_include_keywords=_as_str_tuple(
                raw_cat.get("default_include_keywords"), f"{cat_key}.default_include_keywords"
            ),
            default_exclude_keywords=_as_str_tuple(
                raw_cat.get("default_exclude_keywords"), f"{cat_key}.default_exclude_keywords"
            ),
            sources=tuple(parsed_sources),
        )

    return SourcesConfig(version=version, defaults=defaults, categories=categories)
