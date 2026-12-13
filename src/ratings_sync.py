"""Aggregate whitelisted Last-Write-Wins article ratings from GitHub Discussions into data/ratings.json."""

from __future__ import annotations

import argparse
import json
import os
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Sequence

from src.publisher import atomic_write_text, load_json_safe

GITHUB_GRAPHQL_URL = "https://api.github.com/graphql"
TITLE_ITEM_RE = re.compile(r"^\[rate:([a-zA-Z0-9_-]{6,32})\]")
RATE_CMD_RE = re.compile(r"(?m)^\s*/rate\s+([1-5])\b")
META_JSON_RE = re.compile(r"```json\s*(\{.*?\})\s*```", re.DOTALL)

DISCUSSIONS_QUERY = """
query($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    discussions(first: 100, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        number
        title
        url
        body
        createdAt
        updatedAt
        author { login }
        category { name }
        comments(first: 100) {
          nodes {
            body
            createdAt
            updatedAt
            author { login }
          }
        }
      }
    }
  }
}
""".strip()


@dataclass(frozen=True)
class WhitelistConfig:
    allowed_authors: tuple[str, ...]
    discussion_category: str = "Ratings"
    fallback_category: str = "General"

    @property
    def allowed_lower(self) -> frozenset[str]:
        return frozenset(a.lower() for a in self.allowed_authors)


def load_whitelist_config(path: Path | str) -> WhitelistConfig:
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError("rating_whitelist.json must be a JSON object.")
    authors = [
        str(a).strip()
        for a in (raw.get("allowed_authors") or [])
        if isinstance(a, str) and a.strip()
    ]
    return WhitelistConfig(
        allowed_authors=tuple(authors),
        discussion_category=str(raw.get("discussion_category") or "Ratings").strip(),
        fallback_category=str(raw.get("fallback_category") or "General").strip(),
    )


def _extract_body_meta(body: str) -> dict[str, str]:
    match = META_JSON_RE.search(body or "")
    if not match:
        return {}
    try:
        parsed = json.loads(match.group(1))
        if isinstance(parsed, dict):
            return {k: str(v) for k, v in parsed.items() if isinstance(v, (str, int, float))}
    except json.JSONDecodeError:
        pass
    return {}


def _parse_last_rate_command(text: str) -> int | None:
    matches = RATE_CMD_RE.findall(text or "")
    if not matches:
        return None
    return int(matches[-1])


def _parse_iso_ts(value: str | None) -> float:
    if not value:
        return 0.0
    candidate = value[:-1] + "+00:00" if value.endswith("Z") else value
    try:
        dt = datetime.fromisoformat(candidate)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return 0.0


def aggregate_discussions(
    discussions: list[dict[str, Any]],
    whitelist: WhitelistConfig,
    latest_items_by_id: dict[str, dict[str, Any]] | None = None,
    updated_at: str | None = None,
) -> dict[str, Any]:
    """Extract Last-Write-Wins ratings from Discussion bodies and comments strictly for allowed_authors."""
    allowed = whitelist.allowed_lower
    latest_map = latest_items_by_id or {}
    # item_id -> (ts, seq, record_dict)
    best: dict[str, tuple[float, int, dict[str, Any]]] = {}
    seq = 0

    for disc in discussions:
        if not isinstance(disc, dict):
            continue
        title = str(disc.get("title") or "").strip()
        m = TITLE_ITEM_RE.match(title)
        if not m:
            continue
        item_id = m.group(1)
        body = str(disc.get("body") or "")
        body_meta = _extract_body_meta(body)
        latest_meta = latest_map.get(item_id, {})

        category = str(body_meta.get("category") or latest_meta.get("category") or "")
        source = str(body_meta.get("source") or latest_meta.get("source") or "")
        disc_number = int(disc.get("number") or 0)
        disc_url = str(disc.get("url") or "")

        # Collect candidate rating events: discussion body first, then comments
        events: list[tuple[str, str, str]] = []
        disc_author = str(((disc.get("author") or {}).get("login")) or "").strip()
        disc_ts = str(disc.get("createdAt") or disc.get("updatedAt") or "")
        events.append((disc_author, disc_ts, body))

        comments_container = disc.get("comments")
        if isinstance(comments_container, dict):
            comment_nodes = comments_container.get("nodes") or []
        elif isinstance(comments_container, list):
            comment_nodes = comments_container
        else:
            comment_nodes = []

        for c in comment_nodes:
            if not isinstance(c, dict):
                continue
            c_author = str(((c.get("author") or {}).get("login")) or "").strip()
            c_ts = str(c.get("updatedAt") or c.get("createdAt") or "")
            c_body = str(c.get("body") or "")
            events.append((c_author, c_ts, c_body))

        for author_login, ts_str, text in events:
            if not author_login or author_login.lower() not in allowed:
                continue
            rating_val = _parse_last_rate_command(text)
            if rating_val is None:
                continue
            seq += 1
            ts_val = _parse_iso_ts(ts_str)
            record = {
                "rating": rating_val,
                "updated_by": author_login,
                "updated_at": ts_str or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "discussion_number": disc_number,
                "discussion_url": disc_url,
                "category": category,
                "source": source,
            }
            prev = best.get(item_id)
            if prev is None or (ts_val, seq) >= (prev[0], prev[1]):
                best[item_id] = (ts_val, seq, record)

    ratings_out = {item_id: best[item_id][2] for item_id in sorted(best.keys())}
    ts_now = updated_at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "schema_version": 1,
        "updated_at": ts_now,
        "discussion_category": whitelist.discussion_category,
        "allowed_authors": list(whitelist.allowed_authors),
        "ratings": ratings_out,
    }


def fetch_github_discussions(
    owner: str,
    name: str,
    token: str,
    timeout_sec: float = 20.0,
) -> list[dict[str, Any]]:
    """Fetch all repository discussions and their comments via GitHub GraphQL API."""
    if not token:
        raise ValueError("GITHUB_TOKEN is required to fetch GitHub Discussions.")

    all_nodes: list[dict[str, Any]] = []
    cursor: str | None = None

    while True:
        payload = {
            "query": DISCUSSIONS_QUERY,
            "variables": {"owner": owner, "name": name, "cursor": cursor},
        }
        req = urllib.request.Request(
            GITHUB_GRAPHQL_URL,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
                "Accept": "application/vnd.github+json",
                "User-Agent": "ai-news-board-ratings-sync/0.1",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            body = json.loads(resp.read().decode("utf-8"))

        if body.get("errors"):
            msgs = "; ".join(str(e.get("message", e)) for e in body["errors"])
            raise RuntimeError(f"GitHub GraphQL error: {msgs}")

        repo_data = (body.get("data") or {}).get("repository") or {}
        disc_conn = repo_data.get("discussions") or {}
        nodes = disc_conn.get("nodes") or []
        all_nodes.extend(n for n in nodes if isinstance(n, dict))

        page_info = disc_conn.get("pageInfo") or {}
        if not page_info.get("hasNextPage") or not page_info.get("endCursor"):
            break
        cursor = str(page_info["endCursor"])

    return all_nodes


def sync_ratings(
    *,
    whitelist_path: Path,
    output_path: Path,
    latest_path: Path | None = None,
    fixture_path: Path | None = None,
    repo: str = "",
    token: str = "",
    dry_run: bool = False,
) -> dict[str, Any]:
    whitelist = load_whitelist_config(whitelist_path)

    latest_by_id: dict[str, dict[str, Any]] = {}
    if latest_path is not None and latest_path.is_file():
        latest_raw = load_json_safe(latest_path, {})
        if isinstance(latest_raw, dict) and isinstance(latest_raw.get("items"), list):
            for it in latest_raw["items"]:
                if isinstance(it, dict) and it.get("id"):
                    latest_by_id[str(it["id"])] = it

    if fixture_path is not None:
        raw_fix = json.loads(fixture_path.read_text(encoding="utf-8"))
        discussions = (
            raw_fix.get("discussions", [])
            if isinstance(raw_fix, dict)
            else raw_fix
        )
    else:
        full_repo = (repo or os.environ.get("GITHUB_REPOSITORY", "")).strip()
        if "/" not in full_repo:
            raise ValueError("Repository must be specified as 'owner/name' via --repo or GITHUB_REPOSITORY.")
        owner, name = full_repo.split("/", 1)
        gh_token = (token or os.environ.get("GITHUB_TOKEN", "")).strip()
        discussions = fetch_github_discussions(owner, name, gh_token)

    result = aggregate_discussions(discussions, whitelist, latest_items_by_id=latest_by_id)
    if not dry_run:
        atomic_write_text(output_path, json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    return result


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m src.ratings_sync",
        description="Sync whitelisted Last-Write-Wins ratings from GitHub Discussions to data/ratings.json",
    )
    parser.add_argument("--whitelist", type=Path, default=Path("config/rating_whitelist.json"))
    parser.add_argument("--output", type=Path, default=Path("data/ratings.json"))
    parser.add_argument("--latest", type=Path, default=Path("data/latest.json"))
    parser.add_argument("--fixture", type=Path, default=None, help="Offline JSON fixture of discussion nodes")
    parser.add_argument("--repo", type=str, default="", help="GitHub repository owner/name")
    parser.add_argument("--dry-run", action="store_true")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    result = sync_ratings(
        whitelist_path=args.whitelist,
        output_path=args.output,
        latest_path=args.latest,
        fixture_path=args.fixture,
        repo=args.repo,
        dry_run=args.dry_run,
    )
    mode = "DRY-RUN" if args.dry_run else "SYNCED"
    print(f"[{mode}] ratings={len(result['ratings'])} allowed={result['allowed_authors']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
