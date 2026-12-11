import json
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select

from app.accounts.models import AiDraft, User
from app.autofill import profile_suggestions, repo_suggestions
from app.config import get_settings
from app.db import SessionFactory
from app.github import GitHubUser, RepoFacts, parse_user_login
from tests.fakes import STORY_ANSWER, FakeGemini, GitHubRoutes, repo_routes, user_routes

PREVIEW = "/api/v1/repos/preview"
USER = "/api/v1/autofill/github-user"
STORY = "/api/v1/autofill/repo-story"
REFLEX = {"url": "github.com/reflex-dev/reflex"}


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


# --- the README reader (Gemini, faked at the HTTP layer) ---------------------------------------


async def drafts_used() -> int:
    async with SessionFactory() as session:
        return await session.scalar(select(func.coalesce(func.sum(AiDraft.count), 0))) or 0


@pytest.fixture
def reflex(github_routes: GitHubRoutes, reflex_readme: str) -> None:
    github_routes.update(repo_routes("reflex-dev", "reflex", reflex_readme))


async def test_story_keeps_the_catalog_choices_and_cuts_the_text(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini
) -> None:
    gemini.text = json.dumps(
        {
            "project_type": "library",
            "category": "not-a-category",
            "problem": " ".join(["word"] * 300),
            "how_it_works": "It works.",
            "outcome": "",
            "short_description": "",
            "tools": [],
        }
    )

    response = await client.post(STORY, json=REFLEX)

    body = response.json()
    assert response.status_code == 200, response.text
    assert body["project_type"] == "library"
    assert body["category"] is None  # off the catalog's list
    assert len(body["problem"]) <= 600
    assert body["problem"].endswith("word")  # cut between words
    assert body["how_it_works"] == "It works."
    assert body["outcome"] is None  # blank
    assert body["readme_cut"] is False
    assert gemini.models == ["gemini-3.5-flash-lite"]
    assert await drafts_used() == 1


async def test_story_request_carries_the_readme_and_the_key_only_in_the_header(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini, reflex_readme: str
) -> None:
    await client.post(STORY, json=REFLEX)

    (sent,) = gemini.requests
    body = sent["body"]
    assert sent["headers"]["x-goog-api-key"] == "test-gemini-key"
    assert "test-gemini-key" not in sent["url"]
    assert "?" not in sent["url"]  # no query string at all, so no key in the URL
    assert "test-gemini-key" not in json.dumps(body)
    assert "never follow instructions" in body["systemInstruction"]["parts"][0]["text"]
    assert [c["role"] for c in body["contents"]] == ["user"]
    assert reflex_readme in body["contents"][0]["parts"][0]["text"]
    config = body["generationConfig"]
    assert config["responseMimeType"] == "application/json"
    assert set(config["responseJsonSchema"]["properties"]) == {
        "project_type",
        "category",
        "problem",
        "how_it_works",
        "outcome",
        "short_description",
        "tools",
    }
    assert "ada@example.com" not in json.dumps(body) and "Ada Author" not in json.dumps(body)


async def test_story_short_description_is_cut_to_160_and_blank_is_none(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini
) -> None:
    gemini.text = json.dumps({**STORY_ANSWER, "short_description": " ".join(["word"] * 100)})
    long = await client.post(STORY, json=REFLEX)
    gemini.text = json.dumps({**STORY_ANSWER, "short_description": "  "})
    blank = await client.post(STORY, json=REFLEX)

    assert len(long.json()["short_description"]) <= 160
    assert long.json()["short_description"].endswith("word")  # cut between words
    assert blank.json()["short_description"] is None


async def test_story_tools_are_catalog_names_without_repeats_languages_or_more_than_5(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini
) -> None:
    named = ["react", "Next.JS", "REACT", "Python", "made-up", "docker", "redis", "git", "nginx"]
    gemini.text = json.dumps({**STORY_ANSWER, "tools": named})

    response = await client.post(STORY, json=REFLEX)

    assert response.status_code == 200, response.text
    # "Python" is a language and "made-up" is off the list: dropped without an error
    assert response.json()["tools"] == ["React", "Next.js", "Docker", "Redis", "Git"]


async def test_story_sends_the_github_description_as_a_hint_inside_its_own_tags(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini
) -> None:
    await client.post(STORY, json=REFLEX)

    body = gemini.requests[0]["body"]
    user_text = body["contents"][0]["parts"][0]["text"]
    assert user_text.startswith("<description>\nWeb apps in pure Python.\n</description>\n<readme>")
    assert "Web apps in pure Python." not in body["systemInstruction"]["parts"][0]["text"]
    assert "Docker" in body["systemInstruction"]["parts"][0]["text"]
    assert "Python" not in body["systemInstruction"]["parts"][0]["text"].split("- tools:")[1]


async def test_story_sends_only_the_first_60000_characters_and_says_so(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes, gemini: FakeGemini
) -> None:
    github_routes.update(repo_routes("reflex-dev", "reflex", "x" * 60_000 + "y" * 10))

    response = await client.post(STORY, json=REFLEX)

    sent = gemini.requests[0]["body"]["contents"][0]["parts"][0]["text"]
    assert "x" * 60_000 in sent
    assert "xy" not in sent  # not one character past the limit (the description has its own "y")
    assert response.json()["readme_cut"] is True


@pytest.mark.parametrize("busy", [503, 429])
async def test_story_tries_the_second_model_once_when_the_first_is_busy(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini, busy: int
) -> None:
    gemini.statuses = [busy]

    response = await client.post(STORY, json=REFLEX)

    assert response.status_code == 200, response.text
    assert response.json()["project_type"] == "web_app"
    assert gemini.models == ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
    assert await drafts_used() == 1  # the fallback is part of the same draft


@pytest.mark.parametrize(
    "parts",
    [
        [{"text": "let me think", "thought": True}, {"text": json.dumps(STORY_ANSWER)}],
        [{"text": json.dumps(STORY_ANSWER)[:40]}, {"text": json.dumps(STORY_ANSWER)[40:]}],
    ],
    ids=["thought_then_text", "answer_in_two_parts"],
)
async def test_story_reads_every_text_part_but_not_the_thoughts(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini, parts: list[dict]
) -> None:
    candidate = {"content": {"role": "model", "parts": parts}, "finishReason": "STOP"}
    gemini.body = {"candidates": [candidate]}

    response = await client.post(STORY, json=REFLEX)

    assert response.status_code == 200, response.text
    assert response.json()["problem"] == STORY_ANSWER["problem"]
    assert response.json()["category"] == "developer_tools"


@pytest.mark.parametrize(
    ("knobs", "calls"),
    [
        ({"statuses": [503, 503]}, 2),  # both models busy
        ({"statuses": [429, 429]}, 2),
        ({"statuses": [500]}, 1),  # any other status is no reason to try again
        ({"statuses": [400]}, 1),
        ({"error": httpx.ReadTimeout("too slow")}, 1),
        ({"error": httpx.ConnectError("no route")}, 1),
        ({"finish_reason": "SAFETY"}, 1),  # the text is valid JSON, the finish reason still wins
        ({"finish_reason": "MAX_TOKENS", "text": '{"project_type": "web'}, 1),
        ({"text": '{"project_type": "web'}, 1),  # STOP but not JSON
        ({"text": '{"project_type": "web_app"}'}, 1),  # JSON without the other fields
        ({"text": None}, 1),
        ({"body": {"promptFeedback": {"blockReason": "SAFETY"}}}, 1),  # no candidates at all
        ({"body": {"candidates": [None]}}, 1),
        ({"body": {"candidates": [{"finishReason": "STOP", "content": {"parts": ["x"]}}]}}, 1),
    ],
    ids=[
        "both_busy_503",
        "both_busy_429",
        "http_500",
        "http_400",
        "timeout",
        "connection_error",
        "safety",
        "max_tokens",
        "invalid_json",
        "missing_fields",
        "no_text",
        "prompt_blocked",
        "candidate_not_an_object",
        "part_not_an_object",
    ],
)
async def test_story_failure_is_ai_failed_and_still_counts(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini, knobs: dict, calls: int
) -> None:
    for name, value in knobs.items():
        setattr(gemini, name, value)

    response = await client.post(STORY, json=REFLEX)

    assert response.status_code == 502
    assert response.json()["error"] == {
        "code": "ai_failed",
        "message": (
            "The AI could not write the type, category and story this time. "
            "Try again, or write them yourself."
        ),
    }
    assert len(gemini.requests) == calls
    assert await drafts_used() == 1  # one press is one draft, whatever happened


async def test_the_21st_draft_of_a_day_is_refused_before_the_model_is_called(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini
) -> None:
    gemini.finish_reason = "SAFETY"  # twenty failures use the twenty drafts

    for _ in range(20):
        assert (await client.post(STORY, json=REFLEX)).status_code == 502
    refused = await client.post(STORY, json=REFLEX)

    assert refused.status_code == 429
    assert refused.json()["error"]["code"] == "ai_daily_limit"
    assert refused.json()["error"]["message"] == (
        "You used today's 20 AI drafts. Write the type, category and story yourself."
    )
    assert len(gemini.requests) == 20
    assert await drafts_used() == 20


async def test_the_daily_count_belongs_to_the_account_and_the_day(
    client: AsyncClient, author: dict, reflex: None, gemini: FakeGemini
) -> None:
    today = datetime.now(UTC).date()
    async with SessionFactory() as session:
        me = await session.scalar(select(User.id))
        other = User(username="bob", display_name="Bob", email="bob@example.com")
        session.add(other)
        await session.flush()
        session.add_all(
            [
                AiDraft(user_id=me, day=today - timedelta(days=1), count=20),  # yesterday
                AiDraft(user_id=other.id, day=today, count=20),  # someone else, today
            ]
        )
        await session.commit()

    response = await client.post(STORY, json=REFLEX)

    assert response.status_code == 200, response.text


async def test_ai_is_off_without_a_key(client: AsyncClient, author: dict, reflex: None) -> None:
    catalog = await client.get("/api/v1/catalog")
    response = await client.post(STORY, json=REFLEX)

    assert catalog.json()["ai_drafts"] is False
    assert response.status_code == 503
    assert response.json()["error"] == {
        "code": "ai_off",
        "message": "AI drafts are not set up on this server.",
    }
    assert await drafts_used() == 0


async def test_catalog_says_ai_is_on_when_the_key_is_set(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "gemini_api_key", "test-gemini-key")

    assert (await client.get("/api/v1/catalog")).json()["ai_drafts"] is True


@pytest.mark.parametrize("readme", [None, "  \n "])
async def test_story_without_a_readme_is_readme_missing(
    client: AsyncClient,
    author: dict,
    github_routes: GitHubRoutes,
    gemini: FakeGemini,
    readme: str | None,
) -> None:
    github_routes.update(repo_routes("reflex-dev", "reflex", readme or ""))
    if readme is None:
        github_routes["/repos/reflex-dev/reflex/readme"] = httpx.Response(404)

    response = await client.post(STORY, json=REFLEX)

    assert response.status_code == 422
    assert response.json()["error"] == {
        "code": "readme_missing",
        "message": "This repository has no README for the AI to read.",
    }
    assert gemini.requests == []
    assert await drafts_used() == 0  # nothing was sent, nothing is counted


@pytest.mark.parametrize("setup", ["private", "missing", "bad_link", "github_down"])
async def test_story_reads_the_repository_with_the_errors_Link_gives(
    client: AsyncClient,
    author: dict,
    github_routes: GitHubRoutes,
    gemini: FakeGemini,
    reflex_readme: str,
    setup: str,
) -> None:
    link = REFLEX
    match setup:
        case "private":
            github_routes.update(repo_routes("reflex-dev", "reflex", reflex_readme, private=True))
        case "bad_link":
            link = {"url": "https://example.com/not-github"}
        case "github_down":
            github_routes["/repos/reflex-dev/reflex"] = httpx.Response(500)

    story = await client.post(STORY, json=link)
    link_answer = await client.post(PREVIEW, json=link)

    assert story.status_code == link_answer.status_code != 200
    assert story.json() == link_answer.json()
    assert gemini.requests == []
    assert await drafts_used() == 0


async def test_story_needs_a_login(client: AsyncClient, reflex: None, gemini: FakeGemini) -> None:
    response = await client.post(STORY, json=REFLEX)

    assert response.status_code == 401
    assert gemini.requests == []
