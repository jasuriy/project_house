from datetime import UTC, date, datetime

import httpx
import pytest
from httpx import AsyncClient

from app.autofill import profile_suggestions, repo_suggestions
from app.github import GitHubUser, RepoFacts, parse_user_login
from tests.fakes import GitHubRoutes, repo_routes, user_routes

PREVIEW = "/api/v1/repos/preview"
USER = "/api/v1/autofill/github-user"


def facts(**changes: object) -> RepoFacts:
    base = {
        "name": "reflex",
        "description": "Web apps in pure Python.",
        "license": "MIT",
        "topics": [],
        "archived": False,
        "created_at": datetime(2024, 3, 14, 10, tzinfo=UTC),
        "languages": {},
    }
    return RepoFacts(**{**base, **changes})


@pytest.mark.parametrize(
    ("text", "login"),
    [
        ("octocat", "octocat"),
        ("@octocat", "octocat"),
        ("github.com/octocat", "octocat"),
        ("https://github.com/octocat", "octocat"),
        ("  https://www.github.com/octo-cat/  ", "octo-cat"),
        ("a" * 39, "a" * 39),
        ("https://github.com/octocat?tab=repositories", "octocat"),
        ("https://github.com/octocat#x", "octocat"),
        ("github.com/owner/repo", None),
        ("https://linkedin.com/in/someone", None),
        ("linkedin.com/in/x", None),
        ("", None),
        ("   ", None),
        ("-octocat", None),
        ("a" * 40, None),
        ("octo cat", None),
    ],
)
def test_parse_user_login(text: str, login: str | None) -> None:
    assert parse_user_login(text) == login


def test_profile_suggestions_cut_clean_and_never_use_the_login() -> None:
    user = GitHubUser(
        login="octocat",
        name="N" * 70,
        bio=" ".join(["word"] * 40),
        company="@acme",
        location="  ",
        email=None,
        avatar_url="https://avatars.githubusercontent.com/u/1",
    )

    out = profile_suggestions(user)

    assert out.display_name == "N" * 60
    assert out.bio is not None
    assert len(out.bio) <= 160
    assert out.bio.endswith("word")  # cut between words, not inside one
    assert out.bio.count("word") == 32
    assert out.company == "acme"
    assert out.location is None
    assert out.public_email is None
    assert out.avatar_url == "https://avatars.githubusercontent.com/u/1"


def test_profile_suggestions_without_a_name_do_not_fall_back_to_the_login() -> None:
    out = profile_suggestions(GitHubUser(login="octocat", email="o@example.com"))

    assert out.display_name is None
    assert out.public_email == "o@example.com"
    assert out.bio is None
    assert out.avatar_url is None


@pytest.mark.parametrize("email", ["a" * 250 + "@x.io", "José@example.com"])
def test_email_that_save_would_refuse_is_dropped(email: str) -> None:
    assert profile_suggestions(GitHubUser(login="x", email=email)).public_email is None


def test_profile_text_with_line_breaks_becomes_one_line() -> None:
    out = profile_suggestions(GitHubUser(login="x", bio="Line one\r\nline  two\n", location="\n"))

    assert out.bio == "Line one line two"
    assert out.location is None


def test_repo_languages_are_catalog_names_by_size_and_capped() -> None:
    sizes = {
        "Python": 10,
        "Jupyter Notebook": 9999,
        "TypeScript": 90,
        "JavaScript": 80,
        "Go": 70,
        "Rust": 60,
        "Java": 50,
        "Kotlin": 40,
        "Swift": 30,
        "C++": 20,
        "Shell": 5,
    }

    out = repo_suggestions(facts(languages=sizes))

    assert out.languages == ["TypeScript", "JavaScript", "Go", "Rust", "Java", "Kotlin", "Swift"]


def test_repo_tools_match_topics_in_catalog_spelling() -> None:
    topics = ["nextjs", "tailwindcss", "github-actions", "react-native", "python", "nonsense"]

    out = repo_suggestions(facts(topics=topics))

    # "python" is a language and "nonsense" is unknown: both dropped
    assert out.tools == ["Next.js", "Tailwind CSS", "GitHub Actions", "React Native"]


def test_repo_tools_have_no_repeats_and_are_capped() -> None:
    topics = ["react", "React", "vite", "docker", "redis", "git", "nginx"]

    out = repo_suggestions(facts(topics=topics))

    assert out.tools == ["React", "Vite", "Docker", "Redis", "Git"]


def test_repo_licence_status_date_and_deliverables() -> None:
    out = repo_suggestions(facts(archived=True))

    assert out.license == "MIT"
    assert out.status == "archived"
    assert out.started_on == date(2024, 3, 14)
    assert out.deliverables == ["source_code"]
    assert out.name == "reflex"
    assert out.short_description == "Web apps in pure Python."


@pytest.mark.parametrize("spdx", ["NOASSERTION", "other", "proprietary", "none", None])
def test_repo_licence_outside_our_list_is_left_empty(spdx: str | None) -> None:
    out = repo_suggestions(facts(license=spdx, archived=False))

    assert out.license is None
    assert out.status is None


def test_repo_text_is_cut_to_the_limits() -> None:
    out = repo_suggestions(facts(name="n" * 100, description=" ".join(["word"] * 50)))

    assert out.name == "n" * 80
    assert out.short_description is not None
    assert len(out.short_description) <= 160
    assert out.short_description.endswith("word")


# --- endpoints ---------------------------------------------------------------------------------


async def test_github_user_suggestions(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes
) -> None:
    github_routes.update(
        user_routes("octocat", name="The Octocat", bio="Cats.", company="@github", email=None)
    )

    response = await client.post(USER, json={"link": "https://github.com/octocat"})

    assert response.status_code == 200, response.text
    assert response.json() == {
        "display_name": "The Octocat",
        "bio": "Cats.",
        "company": "github",
        "location": None,
        "public_email": None,
        "avatar_url": None,
    }


async def test_github_user_errors(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes
) -> None:
    github_routes["/users/down"] = httpx.Response(500)

    bad = await client.post(USER, json={"link": "https://github.com/owner/repo"})
    unknown = await client.post(USER, json={"link": "nobody"})
    down = await client.post(USER, json={"link": "down"})

    assert bad.status_code == 422
    assert bad.json()["error"]["code"] == "github_link_invalid"
    assert unknown.status_code == 422
    assert unknown.json()["error"]["code"] == "github_user_not_found"
    assert "nobody" in unknown.json()["error"]["message"]
    assert down.status_code == 502
    assert down.json()["error"]["code"] == "github_unavailable"


async def test_repo_preview_adds_suggestions_to_the_snapshot(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes, reflex_readme: str
) -> None:
    github_routes.update(repo_routes("reflex-dev", "reflex", reflex_readme))

    response = await client.post(PREVIEW, json={"url": "github.com/reflex-dev/reflex"})

    body = response.json()
    assert response.status_code == 200, response.text
    assert body["html_url"] == "https://github.com/reflex-dev/reflex"
    assert body["entries"][0] == {"name": "docs", "type": "dir"}
    assert body["suggestions"] == {
        "name": "reflex",
        "short_description": "Web apps in pure Python.",
        "license": "MIT",
        "status": None,
        "languages": ["Python", "TypeScript"],
        "tools": ["Next.js"],
        "deliverables": ["source_code"],
        "started_on": "2024-03-14",
    }


@pytest.mark.parametrize(
    "bad_answer",
    [
        httpx.Response(500),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json=["Python"]),
        httpx.Response(200, json={"Python": "many"}),
    ],
)
async def test_bad_languages_answer_does_not_break_the_preview(
    client: AsyncClient,
    author: dict,
    github_routes: GitHubRoutes,
    reflex_readme: str,
    bad_answer: httpx.Response,
) -> None:
    github_routes.update(repo_routes("reflex-dev", "reflex", reflex_readme))
    github_routes["/repos/reflex-dev/reflex/languages"] = bad_answer

    response = await client.post(PREVIEW, json={"url": "github.com/reflex-dev/reflex"})

    assert response.status_code == 200, response.text
    assert response.json()["suggestions"]["languages"] == []
