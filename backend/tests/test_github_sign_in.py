"""Continue with GitHub and Connect GitHub (accounts step 4), against a fake GitHub."""

from collections.abc import Iterator
from dataclasses import dataclass, field
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from sqlalchemy import select

from app.accounts.github_oauth import GitHubOAuth, get_github_oauth
from app.accounts.models import User
from app.accounts.paths import safe_next
from app.accounts.router import _with_message
from app.accounts.service import _username_candidates
from app.db import SessionFactory
from app.main import app
from tests.conftest import AUTHOR

TOKEN = "gho_secret_token_value"


@dataclass
class FakeGitHub:
    """What the fake GitHub answers; change the fields in a test."""

    id: int = 4242
    login: str = "octo-cat"
    name: str | None = "Octo Cat"
    avatar_url: str | None = "https://avatars.githubusercontent.com/u/4242"
    emails: list[dict] = field(
        default_factory=lambda: [{"email": "Octo@Example.com", "primary": True, "verified": True}]
    )
    token_ok: bool = True
    seen: list[str] = field(default_factory=list)

    def answer(self, request: httpx.Request) -> httpx.Response:
        where = f"{request.url.host}{request.url.path}"
        self.seen.append(where)
        if where == "github.com/login/oauth/access_token":
            # GitHub answers 200 even for a bad or used code, with an "error" field.
            body = {"access_token": TOKEN} if self.token_ok else {"error": "bad_verification_code"}
            return httpx.Response(200, json=body)
        if request.headers.get("authorization") != f"Bearer {TOKEN}":
            return httpx.Response(401)
        if where == "api.github.com/user":
            return httpx.Response(
                200,
                json={
                    "id": self.id,
                    "login": self.login,
                    "name": self.name,
                    "avatar_url": self.avatar_url,
                },
            )
        if where == "api.github.com/user/emails":
            return httpx.Response(200, json=self.emails)
        return httpx.Response(404)


@pytest.fixture
def github() -> Iterator[FakeGitHub]:
    fake = FakeGitHub()
    client = GitHubOAuth("test-client-id", "test-client-secret", httpx.MockTransport(fake.answer))
    app.dependency_overrides[get_github_oauth] = lambda: client
    yield fake
    app.dependency_overrides.pop(get_github_oauth, None)


async def start(client: httpx.AsyncClient, next_path: str = "/", mode: str = "login") -> str:
    """Starts the flow like the button does; returns the state GitHub would send back."""
    response = await client.get(
        "/api/v1/auth/github/start", params={"next": next_path, "mode": mode}
    )
    assert response.status_code == 302, response.text
    query = parse_qs(urlsplit(response.headers["location"]).query)
    return query["state"][0]


async def come_back(client: httpx.AsyncClient, state: str, **extra: str) -> httpx.Response:
    params = {"code": "one-time-code", "state": state, **extra}
    return await client.get("/api/v1/auth/github/callback", params=params)


async def user_named(username: str) -> User | None:
    async with SessionFactory() as session:
        return await session.scalar(select(User).where(User.username == username))


# --- start ----------------------------------------------------------------------------------------


async def test_start_sends_the_browser_to_github_and_remembers_the_flow(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    response = await client.get("/api/v1/auth/github/start", params={"next": "/new"})

    assert response.status_code == 302
    url = urlsplit(response.headers["location"])
    assert (url.scheme, url.netloc, url.path) == ("https", "github.com", "/login/oauth/authorize")
    query = parse_qs(url.query)
    assert query["client_id"] == ["test-client-id"]
    assert query["redirect_uri"] == ["http://test/api/v1/auth/github/callback"]
    assert query["scope"] == ["read:user user:email"]
    assert "test-client-secret" not in str(response.headers)
    cookie = response.headers["set-cookie"]
    assert cookie.startswith("ph_github=") and "Path=/api/v1/auth/github" in cookie
    assert "HttpOnly" in cookie and "Max-Age=600" in cookie
    assert '"' not in cookie.split(";")[0]  # a plain value, no quoting needed


async def test_github_sign_in_is_off_without_settings(client: httpx.AsyncClient) -> None:
    app.dependency_overrides[get_github_oauth] = lambda: GitHubOAuth("", "")
    try:
        response = await client.get("/api/v1/auth/github/start")
    finally:
        app.dependency_overrides.pop(get_github_oauth, None)

    assert response.status_code == 404


# --- callback: login ------------------------------------------------------------------------------


async def test_a_new_github_person_gets_an_account_and_is_logged_in(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    response = await come_back(client, await start(client, "/new"))

    assert response.status_code == 302
    assert response.headers["location"] == "/new"  # a path on the site, never another address
    cookies = response.headers.get_list("set-cookie")
    assert any(c.startswith("ph_session=") for c in cookies)
    assert any(c.startswith('ph_github=""') and "Path=/api/v1/auth/github" in c for c in cookies)
    user = await user_named("octo-cat")
    assert user is not None
    assert (user.display_name, user.email, user.github_id) == ("Octo Cat", "octo@example.com", 4242)
    assert user.avatar_url == "https://avatars.githubusercontent.com/u/4242"
    assert user.password_hash is None
    me = await client.get("/api/v1/auth/me")
    assert me.json()["username"] == "octo-cat"


async def test_a_linked_github_person_is_logged_in_and_their_login_refreshed(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    await come_back(client, await start(client))
    client.cookies.clear()
    github.login = "octo-renamed"

    response = await come_back(client, await start(client, "/u/octo-cat"))

    assert response.headers["location"] == "/u/octo-cat"
    user = await user_named("octo-cat")
    assert user is not None and user.github_login == "octo-renamed"
    async with SessionFactory() as session:
        assert len((await session.scalars(select(User))).all()) == 1  # no second account


async def test_signup_mode_tells_an_existing_account_it_is_logged_in(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    await come_back(client, await start(client))  # the account is made
    client.cookies.clear()

    response = await come_back(client, await start(client, "/new", mode="signup"))

    assert response.headers["location"] == "/new?github=existing"
    assert any(c.startswith("ph_session=") for c in response.headers.get_list("set-cookie"))
    assert (await client.get("/api/v1/auth/me")).json()["username"] == "octo-cat"


async def test_signup_mode_with_a_new_github_person_says_nothing_extra(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    response = await come_back(client, await start(client, "/new", mode="signup"))

    assert response.headers["location"] == "/new"
    assert await user_named("octo-cat") is not None


async def test_login_mode_with_an_existing_account_says_nothing_extra(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    await come_back(client, await start(client))
    client.cookies.clear()

    response = await come_back(client, await start(client, "/new"))

    assert response.headers["location"] == "/new"


async def test_signup_mode_errors_go_to_the_login_page(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    github.emails = []

    response = await come_back(client, await start(client, "/new", mode="signup"))

    assert response.headers["location"] == "/login?github=no_email&next=%2Fnew"


def test_a_message_joins_the_query_the_path_already_has() -> None:
    # Targets are checked by safe_next (no query today); the helper must still not break one.
    assert _with_message("/new", "existing") == "/new?github=existing"
    assert _with_message("/new?x=1", "existing") == "/new?x=1&github=existing"
    # The message goes before a #comment-<id>, or it would become part of the fragment.
    with_message = _with_message("/projects/p#comment-1", "existing")
    assert with_message == "/projects/p?github=existing#comment-1"


async def test_an_email_of_a_password_account_is_never_linked(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    await client.post("/api/v1/auth/signup", json={**AUTHOR, "email": "octo@example.com"})
    client.cookies.clear()

    response = await come_back(client, await start(client, "/new"))

    assert response.headers["location"] == "/login?github=email_taken&next=%2Fnew"
    assert not any(c.startswith("ph_session=") for c in response.headers.get_list("set-cookie"))
    ada = await user_named("ada")
    assert ada is not None and ada.github_id is None
    assert await user_named("octo-cat") is None


async def test_github_without_a_verified_email_cannot_sign_up(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    github.emails = [{"email": "octo@example.com", "primary": True, "verified": False}]

    response = await come_back(client, await start(client))

    assert response.headers["location"] == "/login?github=no_email"
    assert await user_named("octo-cat") is None


async def test_cancel_at_github(client: httpx.AsyncClient, github: FakeGitHub) -> None:
    state = await start(client)

    response = await client.get(
        "/api/v1/auth/github/callback", params={"error": "access_denied", "state": state}
    )

    assert response.headers["location"] == "/login?github=cancelled"


async def test_a_code_github_refuses_is_a_failure(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    github.token_ok = False

    response = await come_back(client, await start(client))

    assert response.headers["location"] == "/login?github=failed"
    assert "api.github.com/user" not in github.seen


@pytest.mark.parametrize("case", ["no cookie", "other state"])
async def test_a_return_this_browser_did_not_start_is_refused(
    client: httpx.AsyncClient, github: FakeGitHub, case: str
) -> None:
    state = await start(client)
    if case == "no cookie":
        client.cookies.clear()
    else:
        state = "someone-elses-state"

    response = await come_back(client, state)

    assert response.headers["location"] == "/login?github=failed"
    assert github.seen == []  # the code was not even used
    assert await user_named("octo-cat") is None


@pytest.mark.parametrize("bad", ["//evil.com", "https://evil.com", "/x/..//evil.com", "/u/../new"])
async def test_next_can_only_be_a_page_of_this_site(
    client: httpx.AsyncClient, github: FakeGitHub, bad: str
) -> None:
    response = await come_back(client, await start(client, bad))

    assert response.headers["location"] == "/"


COMMENT_PAGE = "/projects/gitui#comment-c5cee5bb-1111-2222-3333-444455556666"


async def test_a_comment_link_survives_the_whole_github_flow(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    # A visitor's Reply sends the person through login to this address: the fragment must come out.
    response = await come_back(client, await start(client, COMMENT_PAGE))
    assert response.headers["location"] == COMMENT_PAGE

    client.cookies.clear()  # the same person signing up again: the message goes before the fragment
    response = await come_back(client, await start(client, COMMENT_PAGE, mode="signup"))
    assert response.headers["location"] == COMMENT_PAGE.replace("#", "?github=existing#")


async def test_a_comment_link_stays_in_the_login_pages_next_when_github_fails(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    github.emails = []

    response = await come_back(client, await start(client, COMMENT_PAGE, mode="signup"))

    assert response.headers["location"] == (
        "/login?github=no_email&next=%2Fprojects%2Fgitui%23comment-c5cee5bb-1111-2222-3333-444455556666"
    )


# --- callback: connect ----------------------------------------------------------------------------


async def test_connect_links_github_to_the_logged_in_account(
    client: httpx.AsyncClient, github: FakeGitHub, author: dict[str, str]
) -> None:
    response = await come_back(client, await start(client, "/u/ada", mode="connect"))

    assert response.headers["location"] == "/u/ada?github=connected"
    ada = await user_named("ada")
    assert ada is not None
    assert (ada.github_id, ada.github_login) == (4242, "octo-cat")
    assert ada.avatar_url == "https://avatars.githubusercontent.com/u/4242"  # had none
    assert ada.email == "ada@example.com"  # the login email does not change
    # From now on GitHub logs into this account.
    client.cookies.clear()
    await come_back(client, await start(client))
    assert (await client.get("/api/v1/auth/me")).json()["username"] == "ada"


async def test_connect_needs_a_session(client: httpx.AsyncClient, github: FakeGitHub) -> None:
    response = await client.get(
        "/api/v1/auth/github/start", params={"next": "/u/ada", "mode": "connect"}
    )

    assert response.headers["location"] == "/login?next=%2Fu%2Fada"


async def test_connect_finishes_only_for_the_person_who_started_it(
    client: httpx.AsyncClient, github: FakeGitHub, author: dict[str, str]
) -> None:
    state = await start(client, "/u/ada", mode="connect")
    await client.post("/api/v1/auth/logout")

    response = await come_back(client, state)

    # Not on the profile: a logged-out person would not see the message there.
    assert response.headers["location"] == "/login?github=session_changed&next=%2Fu%2Fada"
    ada = await user_named("ada")
    assert ada is not None and ada.github_id is None


async def test_a_github_account_connects_to_one_account_only(
    client: httpx.AsyncClient, github: FakeGitHub, author: dict[str, str]
) -> None:
    async with SessionFactory() as session:
        session.add(User(username="bob", display_name="Bob", email="bob@x.com", github_id=4242))
        await session.commit()

    response = await come_back(client, await start(client, "/u/ada", mode="connect"))

    assert response.headers["location"] == "/u/ada?github=in_use"


# --- usernames and the next rule ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("login", "first"),
    [
        ("Octo-Cat", "octo-cat"),
        ("ab", "ab0"),  # GitHub allows 1-2 characters; ours start at 3
        ("x", "x00"),
        ("a" * 39, "a" * 30),
        ("admin", "admin-2"),  # reserved words are skipped
    ],
)
def test_username_from_a_github_login(login: str, first: str) -> None:
    candidates = _username_candidates(login)

    assert candidates[0] == first
    assert all(3 <= len(c) <= 30 and not c.endswith("-") for c in candidates)


async def test_a_taken_username_gets_the_next_number(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    async with SessionFactory() as session:
        session.add(User(username="octo-cat", display_name="Other", email="other@x.com"))
        await session.commit()

    await come_back(client, await start(client))

    assert await user_named("octo-cat-2") is not None


def test_server_next_rule() -> None:
    fragment = "comment-c5cee5bb-1111-2222-3333-444455556666"
    comment = "/projects/gitui#" + fragment
    allowed = ["/", "/new", "/settings/profile", "/projects/reflex", "/u/jasuriy", comment]
    refused = [
        "//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "/\t/evil.com",
        "/.//evil.com", "/x/..//evil.com", "/%2e%2e//evil.com", "/u/../new", "/settings",
        "/settings/profile/", "/settings/other", "/new?x=1", "/projects/Reflex", "", None,
        "/projects/gitui#comment-x", "/projects/gitui#evil", "/u/jasuriy#" + fragment,
        comment + "#x", "/new#" + fragment,
    ]  # fmt: skip
    for path in allowed:
        assert safe_next(path) == path
    for path in refused:
        assert safe_next(path) == "/", path


# --- edge inputs (advisor review, 2026-11-27) ----------------------------------------------------


async def test_a_non_ascii_state_is_refused_not_a_crash(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    await start(client)

    response = await come_back(client, "é")

    assert response.status_code == 302
    assert response.headers["location"] == "/login?github=failed"


async def test_an_odd_github_answer_is_a_failure_not_a_crash(
    client: httpx.AsyncClient, github: FakeGitHub
) -> None:
    def html(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="<html>GitHub is down</html>")

    odd = GitHubOAuth("test-client-id", "test-client-secret", httpx.MockTransport(html))
    app.dependency_overrides[get_github_oauth] = lambda: odd

    response = await come_back(client, await start(client))

    assert response.status_code == 302
    assert response.headers["location"] == "/login?github=failed"
