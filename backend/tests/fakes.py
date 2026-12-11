"""Stand-ins for the outside world (R2, GitHub and Gemini), so tests never use the internet."""

import asyncio
import json
from pathlib import Path

import httpx

from app.github import GitHub
from app.readme_reader import Gemini
from app.storage import StoredFile


class FakeStorage:
    """Stands in for R2: remembers "uploaded" files in a dict."""

    def __init__(self) -> None:
        self.files: dict[str, StoredFile] = {}
        self.deleted: list[str] = []
        self.uploaded: dict[str, bytes] = {}  # files the backend itself wrote (upload_file)
        self.fail_deletes = False  # set True to act like R2 being unreachable

    def put(self, key: str, size: int, content_type: str) -> None:
        """What the browser's upload to the signed link would do."""
        self.files[key] = StoredFile(size=size, content_type=content_type)

    def presign_put(self, key: str, content_type: str, size: int) -> str:
        return f"https://r2.test/upload/{key}"

    def presign_get(self, key: str) -> str:
        return f"https://r2.test/download/{key}"

    async def head(self, key: str) -> StoredFile | None:
        return self.files.get(key)

    async def copy(self, source: str, target: str) -> None:
        self.files[target] = self.files[source]

    async def upload_file(self, path: str, key: str, content_type: str) -> None:
        # Read now: the caller deletes its temporary file right after, as with R2.
        data = await asyncio.to_thread(Path(path).read_bytes)
        self.files[key] = StoredFile(size=len(data), content_type=content_type)
        self.uploaded[key] = data

    async def delete(self, key: str) -> None:
        if self.fail_deletes:
            raise ConnectionError("R2 is unreachable")
        self.files.pop(key, None)
        self.deleted.append(key)


GitHubRoutes = dict[str, httpx.Response]


def fake_github(routes: GitHubRoutes, requested: list[str] | None = None) -> GitHub:
    """A real GitHub client whose requests are answered from `routes` (path -> response); every
    requested path is appended to `requested` when given."""

    def answer(request: httpx.Request) -> httpx.Response:
        if requested is not None:
            requested.append(request.url.path)
        return routes.get(request.url.path, httpx.Response(404))

    return GitHub(transport=httpx.MockTransport(answer))


def repo_routes(owner: str, repo: str, readme: str, private: bool = False) -> GitHubRoutes:
    """GitHub's answers for one repository."""
    base = f"/repos/{owner}/{repo}"
    return {
        base: httpx.Response(
            200,
            json={
                "name": repo,
                "full_name": f"{owner}/{repo}",
                "html_url": f"https://github.com/{owner}/{repo}",
                "description": "Web apps in pure Python.",
                "default_branch": "main",
                "private": private,
                "license": {"spdx_id": "MIT"},
                "topics": ["nextjs", "python"],
                "archived": False,
                "created_at": "2024-03-14T10:00:00Z",
            },
        ),
        f"{base}/contents": httpx.Response(
            200,
            json=[
                {"name": "README.md", "type": "file"},
                {"name": "reflex", "type": "dir"},
                {"name": "pyproject.toml", "type": "file"},
                {"name": "docs", "type": "dir"},
            ],
        ),
        f"{base}/readme": httpx.Response(200, text=readme),
        f"{base}/languages": httpx.Response(
            200, json={"Python": 9000, "Jupyter Notebook": 50000, "Shell": 100, "TypeScript": 3000}
        ),
    }


def user_routes(login: str, **fields: str | None) -> GitHubRoutes:
    """GitHub's answer for one account; `fields` are the profile values (name, bio, ...)."""
    return {f"/users/{login}": httpx.Response(200, json={"login": login, **fields})}


STORY_ANSWER = {
    "project_type": "web_app",
    "category": "developer_tools",
    "problem": "Writing web apps needs two languages.",
    "how_it_works": "It compiles Python to a React front end.",
    "outcome": "One Python codebase for the whole app.",
    "short_description": "Reflex builds full web apps in pure Python.",
    "tools": ["React"],
}
GEMINI_KEY = "test-gemini-key"


class FakeGemini:
    """Stands in for Google's generateContent API. Knobs a test sets: `text` (the model's text,
    None for none), `finish_reason`, `statuses` (one HTTP status per call, in order; once the list
    is used up every call answers 200), `error` (raised by the transport, e.g.
    httpx.ReadTimeout) and `body` (a raw 200 body, used instead of the one built from
    `text`). Every request is kept in `requests` (path, url, headers, body)."""

    def __init__(self) -> None:
        self.text: str | None = json.dumps(STORY_ANSWER)
        self.finish_reason = "STOP"
        self.statuses: list[int] = []
        self.error: Exception | None = None
        self.body: dict | None = None
        self.requests: list[dict] = []
        self.gemini = Gemini(GEMINI_KEY, transport=httpx.MockTransport(self._answer))

    @property
    def models(self) -> list[str]:
        """The model each call went to, in order."""
        return [r["path"].rsplit("/", 1)[1].split(":")[0] for r in self.requests]

    def _answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(
            {
                "path": request.url.path,
                "url": str(request.url),
                "headers": dict(request.headers),
                "body": json.loads(request.content),
            }
        )
        if self.error is not None:
            raise self.error
        status = self.statuses.pop(0) if self.statuses else 200
        if status != 200:
            error = {"code": status, "status": "UNAVAILABLE", "message": "high demand"}
            return httpx.Response(status, json={"error": error})
        if self.body is not None:
            return httpx.Response(200, json=self.body)
        parts = [{"text": self.text}] if self.text else []
        candidate = {
            "content": {"role": "model", "parts": parts},
            "finishReason": self.finish_reason,
        }
        return httpx.Response(200, json={"candidates": [candidate], "usageMetadata": {}})
