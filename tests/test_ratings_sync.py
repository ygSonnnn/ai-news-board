"""Unit tests for whitelisted Last-Write-Wins GitHub Discussions rating sync."""

from __future__ import annotations

import json
from pathlib import Path

from src.ratings_sync import (
    WhitelistConfig,
    aggregate_discussions,
    load_whitelist_config,
    main as ratings_main,
    sync_ratings,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
WHITELIST_PATH = PROJECT_ROOT / "config" / "rating_whitelist.json"


def _sample_discussions() -> list[dict]:
    return [
        {
            "number": 11,
            "title": "[rate:abc123def456] Test Article One",
            "url": "https://github.com/ygSonnnn/ai-news-board/discussions/11",
            "body": (
                "/rate 5\n\n"
                "```json\n"
                '{"item_id":"abc123def456","category":"web-ai","source":"GeekNews"}\n'
                "```"
            ),
            "createdAt": "2026-12-13T10:00:00Z",
            "updatedAt": "2026-12-13T10:00:00Z",
            "author": {"login": "ygSonnnn"},
            "category": {"name": "Ratings"},
            "comments": {
                "nodes": [
                    {
                        # Unauthorized user later posts /rate 1 -> MUST be 100% ignored
                        "body": "/rate 1",
                        "createdAt": "2026-12-13T12:00:00Z",
                        "updatedAt": "2026-12-13T12:00:00Z",
                        "author": {"login": "random_stranger"},
                    },
                    {
                        # Whitelisted author (different casing) updates 5 -> 3 -> Last-Write-Wins
                        "body": "/rate 3\n재평가 완료",
                        "createdAt": "2026-12-13T11:00:00Z",
                        "updatedAt": "2026-12-13T11:00:00Z",
                        "author": {"login": "ygsonnnn"},
                    },
                ]
            },
        },
        {
            # Discussion created by unauthorized user with NO whitelisted comments -> completely excluded
            "number": 12,
            "title": "[rate:deadbeef0001] Unauthorized Attempt",
            "url": "https://github.com/ygSonnnn/ai-news-board/discussions/12",
            "body": "/rate 5",
            "createdAt": "2026-12-13T10:05:00Z",
            "updatedAt": "2026-12-13T10:05:00Z",
            "author": {"login": "attacker"},
            "category": {"name": "Ratings"},
            "comments": {"nodes": []},
        },
        {
            # Discussion opened by someone else, then rated by whitelisted author -> metadata falls back to latest.json
            "number": 13,
            "title": "[rate:feed12345678] Enriched From Latest",
            "url": "https://github.com/ygSonnnn/ai-news-board/discussions/13",
            "body": "Initial thread without rating",
            "createdAt": "2026-12-13T09:00:00Z",
            "updatedAt": "2026-12-13T09:00:00Z",
            "author": {"login": "guest"},
            "category": {"name": "Ratings"},
            "comments": {
                "nodes": [
                    {
                        "body": "/rate 4",
                        "createdAt": "2026-12-13T09:30:00Z",
                        "updatedAt": "2026-12-13T09:30:00Z",
                        "author": {"login": "ygSonnnn"},
                    }
                ]
            },
        },
        {
            # Non-rating general discussion -> ignored
            "number": 14,
            "title": "Welcome to Discussions",
            "url": "https://github.com/ygSonnnn/ai-news-board/discussions/14",
            "body": "/rate 5",
            "createdAt": "2026-12-13T08:00:00Z",
            "updatedAt": "2026-12-13T08:00:00Z",
            "author": {"login": "ygSonnnn"},
            "category": {"name": "General"},
            "comments": {"nodes": []},
        },
    ]


def test_default_whitelist_config_valid() -> None:
    wl = load_whitelist_config(WHITELIST_PATH)
    assert "ygsonnnn" in wl.allowed_lower
    assert wl.discussion_category == "Ratings"


def test_aggregate_discussions_enforces_whitelist_and_lww() -> None:
    wl = WhitelistConfig(allowed_authors=("ygSonnnn",))
    latest_by_id = {
        "feed12345678": {"id": "feed12345678", "category": "ai-bigtech", "source": "DeepMind"}
    }

    result = aggregate_discussions(
        _sample_discussions(),
        wl,
        latest_items_by_id=latest_by_id,
        updated_at="2026-12-13T14:00:00Z",
    )

    assert result["schema_version"] == 1
    assert result["allowed_authors"] == ["ygSonnnn"]
    ratings = result["ratings"]

    # Unauthorized item and general discussion are strictly excluded
    assert "deadbeef0001" not in ratings
    assert set(ratings.keys()) == {"abc123def456", "feed12345678"}

    # Last-Write-Wins (5 -> 3), stranger's later /rate 1 ignored
    r1 = ratings["abc123def456"]
    assert r1["rating"] == 3
    assert r1["updated_at"] == "2026-12-13T11:00:00Z"
    assert r1["category"] == "web-ai"
    assert r1["source"] == "GeekNews"
    assert r1["discussion_number"] == 11

    # Enriched from latest.json when discussion body has no JSON block
    r2 = ratings["feed12345678"]
    assert r2["rating"] == 4
    assert r2["category"] == "ai-bigtech"
    assert r2["source"] == "DeepMind"


def test_sync_ratings_fixture_and_cli(tmp_path: Path) -> None:
    fixture_path = tmp_path / "discussions.json"
    fixture_path.write_text(
        json.dumps({"discussions": _sample_discussions()}, ensure_ascii=False),
        encoding="utf-8",
    )
    latest_path = tmp_path / "latest.json"
    latest_path.write_text(
        json.dumps(
            {
                "items": [
                    {"id": "feed12345678", "category": "kr-tech", "source": "Toss Tech"}
                ]
            }
        ),
        encoding="utf-8",
    )
    out_path = tmp_path / "ratings.json"

    res = sync_ratings(
        whitelist_path=WHITELIST_PATH,
        output_path=out_path,
        latest_path=latest_path,
        fixture_path=fixture_path,
    )
    assert out_path.is_file()
    persisted = json.loads(out_path.read_text(encoding="utf-8"))
    assert persisted["ratings"]["abc123def456"]["rating"] == 3
    assert persisted["ratings"]["feed12345678"]["category"] == "kr-tech"
    assert res["ratings"]["feed12345678"]["rating"] == 4

    rc = ratings_main(
        [
            "--whitelist",
            str(WHITELIST_PATH),
            "--fixture",
            str(fixture_path),
            "--latest",
            str(latest_path),
            "--output",
            str(out_path),
            "--dry-run",
        ]
    )
    assert rc == 0
