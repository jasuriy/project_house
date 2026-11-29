"""Signing in with GitHub (OAuth): the address that sends a person to GitHub, and reading who they
are once GitHub sends them back with a one-time code.

The client secret never leaves the server. The token GitHub gives for the code is used for the
two reads below and then dropped: nothing from GitHub is stored except the account's id, login,
photo and email (accounts spec, step 4).
"""

from dataclasses import dataclass
from functools import lru_cache
from urllib.parse import urlencode

import httpx

from app.config import get_settings

AUTHORIZE_URL = "https://github.com/login/oauth/authorize"
TOKEN_URL = "https://github.com/login/oauth/access_token"
API_URL = "https://api.github.com"
SCOPE = "read:user user:email"


class GitHubSignInFailed(Exception):
    """GitHub did not give us the person (bad or used code, network error, unexpected answer)."""


@dataclass(frozen=True)
class GitHubPerson:
    id: int
    login: str
    name: str | None
    avatar_url: str | None
    email: str | None  # the primary verified email, lowercased; None when there is none


class GitHubOAuth:
    def __init__(
        self, client_id: str, client_secret: str, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self.client_id = client_id
        self.client_secret = client_secret
        self.transport = transport  # tests pass a fake transport; None means the real network

    @property
    def enabled(self) -> bool:
        return bool(self.client_id and self.client_secret)

    def authorize_url(self, state: str, redirect_uri: str) -> str:
        query = {
            "client_id": self.client_id,
            "redirect_uri": redirect_uri,
            "scope": SCOPE,
            "state": state,
            "allow_signup": "true",
        }
        return f"{AUTHORIZE_URL}?{urlencode(query)}"

    async def read_person(self, code: str, redirect_uri: str) -> GitHubPerson:
        """Swaps the code for a token and reads the person and their primary verified email."""
        async with httpx.AsyncClient(transport=self.transport, timeout=10) as client:
            try:
                token = await self._token(client, code, redirect_uri)
                headers = {
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/vnd.github+json",
                }
                user = await client.get(f"{API_URL}/user", headers=headers)
                emails = await client.get(f"{API_URL}/user/emails", headers=headers)
            except httpx.HTTPError as exc:
                raise GitHubSignInFailed(str(exc)) from exc
        if user.status_code != 200 or emails.status_code != 200:
            raise GitHubSignInFailed(f"GitHub answered {user.status_code} / {emails.status_code}")
        try:
            data = user.json()
            primary = next(
                (e for e in emails.json() if e.get("primary") and e.get("verified")), None
            )
            return GitHubPerson(
                id=int(data["id"]),
                login=str(data["login"]),
                name=data.get("name") or None,
                avatar_url=data.get("avatar_url") or None,
                email=primary["email"].strip().lower() if primary else None,
            )
        except (ValueError, KeyError, TypeError, AttributeError) as exc:  # not the JSON we expect
            raise GitHubSignInFailed("GitHub's answer was not what we expected") from exc

    async def _token(self, client: httpx.AsyncClient, code: str, redirect_uri: str) -> str:
        response = await client.post(
            TOKEN_URL,
            headers={"Accept": "application/json"},
            data={
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "code": code,
                "redirect_uri": redirect_uri,
            },
        )
        # A bad or already used code is answered with 200 and {"error": ...}, not an error status.
        try:
            token = response.json().get("access_token") if response.status_code == 200 else None
        except (ValueError, AttributeError) as exc:  # not JSON (an error page)
            raise GitHubSignInFailed("GitHub's token answer was not JSON") from exc
        if not token:
            raise GitHubSignInFailed("GitHub gave no access token for this code")
        return token


@lru_cache
def get_github_oauth() -> GitHubOAuth:
    settings = get_settings()
    return GitHubOAuth(settings.github_client_id, settings.github_client_secret)
