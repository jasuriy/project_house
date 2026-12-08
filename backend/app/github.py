"""Reads a public GitHub repository once, to store a small preview of it.

The preview (root files and the first README lines) is saved with the project, so showing a
project page never calls GitHub (GitHub allows only 60 anonymous requests per hour).
"""

import re
from datetime import UTC, datetime
from functools import lru_cache

import httpx
from pydantic import BaseModel, TypeAdapter

from app.config import get_settings

REPO_URL = re.compile(
    r"^(?:https?://)?(?:www\.)?github\.com/([A-Za-z0-9-]{1,39})/([A-Za-z0-9._-]{1,100}?)(?:\.git)?/?$"
)
USER_LINK = re.compile(
    r"^(?:@|(?:https?://)?(?:www\.)?github\.com/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})/?(?:[?#].*)?$"
)
LANGUAGE_BYTES = TypeAdapter(dict[str, int])
README_PREVIEW_LINES = 10
MAX_ENTRIES = 100


class RepoEntry(BaseModel):
    name: str
    type: str  # "dir" or "file"


class RepoSnapshot(BaseModel):
    full_name: str
    html_url: str
    description: str | None
    default_branch: str
    entries: list[RepoEntry]
    readme_lines: list[str]
    fetched_at: datetime


class RepoFacts(BaseModel):
    """What the autofill suggestions need from the repo record (not stored with the project)."""

    name: str
    description: str | None
    license: str | None  # SPDX id, e.g. "MIT"
    topics: list[str]
    archived: bool
    created_at: datetime
    languages: dict[str, int]  # name -> bytes
    readme: str | None = None  # the whole README text, for the README reader; None: no README


class GitHubUser(BaseModel):
    login: str
    name: str | None = None
    bio: str | None = None
    company: str | None = None
    location: str | None = None
    email: str | None = None
    avatar_url: str | None = None


class GitHubUnavailable(Exception):
    """GitHub did not answer normally (network error, rate limit, server error)."""


def parse_repo_url(url: str) -> tuple[str, str] | None:
    """'https://github.com/owner/repo' -> ('owner', 'repo'); anything else -> None."""
    match = REPO_URL.match(url.strip())
    return (match.group(1), match.group(2)) if match else None


def parse_user_login(text: str) -> str | None:
    """'octocat', '@octocat' or 'https://github.com/octocat' -> 'octocat'; anything else -> None."""
    match = USER_LINK.match(text.strip())
    return match.group(1) if match else None


def readme_preview(text: str) -> list[str]:
    """First meaningful README lines: skips HTML, badges, images, quotes, rules and code."""
    lines: list[str] = []
    in_code = False
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith("```"):
            in_code = not in_code
            continue
        if in_code or not line or line.startswith(("<", "[![", "![", ">")):
            continue
        if set(line) <= set("-=*_ "):  # horizontal rules such as --- or ***
            continue
        lines.append(line)
        if len(lines) == README_PREVIEW_LINES:
            break
    return lines


class GitHub:
    def __init__(self, token: str = "", transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.headers = {"Accept": "application/vnd.github+json"}
        if token:
            self.headers["Authorization"] = f"Bearer {token}"
        self.transport = transport  # tests pass a fake transport; None means the real network

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url="https://api.github.com",
            headers=self.headers,
            transport=self.transport,
            timeout=10,
            follow_redirects=True,  # a renamed repo answers 301 to its new address
        )

    async def fetch_snapshot(self, owner: str, repo: str) -> RepoSnapshot | None:
        """The repo's preview, or None when it does not exist or is not public."""
        read = await self._read(owner, repo, with_languages=False)
        return read[0] if read else None

    async def fetch_preview(self, owner: str, repo: str) -> tuple[RepoSnapshot, RepoFacts] | None:
        """The same preview plus the facts the suggestions come from (one more request)."""
        return await self._read(owner, repo, with_languages=True)

    async def fetch_facts(self, owner: str, repo: str) -> RepoFacts | None:
        """The facts alone, README included and languages left out (the README reader needs no
        more); None when the repo does not exist or is not public."""
        read = await self._read(owner, repo, with_languages=False)
        return read[1] if read else None

    async def fetch_user(self, login: str) -> GitHubUser | None:
        """The public GitHub account, or None when there is none."""
        async with self._client() as client:
            response = await self._get(client, f"/users/{login}")
        return GitHubUser.model_validate(response.json()) if response is not None else None

    async def _read(
        self, owner: str, repo: str, with_languages: bool
    ) -> tuple[RepoSnapshot, RepoFacts] | None:
        async with self._client() as client:
            info = await self._get(client, f"/repos/{owner}/{repo}")
            if info is None or info.json()["private"]:
                return None
            full_name = info.json()["full_name"]  # current name, also after a rename
            contents = await self._get(client, f"/repos/{full_name}/contents")
            readme = await self._get(
                client,
                f"/repos/{full_name}/readme",
                headers={"Accept": "application/vnd.github.raw"},
            )
            languages: dict[str, int] = {}
            if with_languages:
                try:  # optional: a bad /languages answer must not break a working Link
                    found = await self._get(client, f"/repos/{full_name}/languages")
                    if found is not None:
                        languages = LANGUAGE_BYTES.validate_python(found.json())
                except (GitHubUnavailable, ValueError):  # not JSON, or not {name: bytes}
                    pass

        data = info.json()
        entries = [
            RepoEntry(name=item["name"], type="dir" if item["type"] == "dir" else "file")
            for item in (contents.json() if contents is not None else [])
        ]
        entries.sort(key=lambda e: (e.type != "dir", e.name.lower()))  # folders first, like GitHub
        snapshot = RepoSnapshot(
            full_name=data["full_name"],
            html_url=data["html_url"],
            description=data["description"],
            default_branch=data["default_branch"],
            entries=entries[:MAX_ENTRIES],
            readme_lines=readme_preview(readme.text) if readme is not None else [],
            fetched_at=datetime.now(UTC),
        )
        facts = RepoFacts(
            name=data["name"],
            description=data["description"],
            license=(data.get("license") or {}).get("spdx_id"),
            topics=data.get("topics") or [],
            archived=data["archived"],
            created_at=data["created_at"],
            languages=languages,
            readme=readme.text if readme is not None else None,
        )
        return snapshot, facts

    @staticmethod
    async def _get(
        client: httpx.AsyncClient, path: str, headers: dict[str, str] | None = None
    ) -> httpx.Response | None:
        """The response, None for 404, GitHubUnavailable for anything else that is not 200."""
        try:
            response = await client.get(path, headers=headers)
        except httpx.HTTPError as exc:
            raise GitHubUnavailable(str(exc)) from exc
        if response.status_code == 404:
            return None
        if response.status_code != 200:
            raise GitHubUnavailable(f"GitHub answered {response.status_code} for {path}")
        return response


@lru_cache
def get_github() -> GitHub:
    return GitHub(token=get_settings().github_api_token)
