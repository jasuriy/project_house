"""Project endpoints: temporary uploads, repo preview, creating a project on Render, and the
project page."""

import uuid
from datetime import UTC, datetime

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select

from app.accounts.models import User
from app.db import SessionFactory
from app.github import RepoSnapshot, get_github
from app.main import app
from app.projects.models import Project
from tests.fakes import FakeStorage, GitHubRoutes, fake_github, repo_routes

# Publishing needs an account: every test here runs logged in (conftest.author).
pytestmark = pytest.mark.usefixtures("author")

MB = 1024 * 1024
# The logged-in author as every reader sees them (conftest.AUTHOR without email and password).
ADA = {"username": "ada", "display_name": "Ada Author", "avatar_url": None}
VIDEO_SIZE = 33_372_331

# The reflex sample (spec section 10), as the upload page sends it on Render (files added below).
REFLEX = {
    "name": "Reflex",
    "short_description": "Web apps in pure Python.",
    "project_type": "library",
    "category": "developer_tools",
    "problem": "Python developers have to learn JavaScript to build a web frontend.",
    "outcome": "Frontend and backend written in Python.",
    "languages": ["Python", "TypeScript", "JavaScript"],
    "tools": ["Starlette", "Granian", "Socket.IO", "Redis", "Radix UI"],
    "deliverables": ["source_code", "package"],
    "license": "Apache-2.0",
    "status": "beta",
    "started_on": "2022-10-25",
    "ongoing": True,
    "repo_url": "https://github.com/reflex-dev/reflex",
}


async def upload(
    client: AsyncClient, storage: FakeStorage, kind: str, content_type: str, size: int
) -> str:
    """The browser's part: ask for a link, then upload to it. Returns the temporary key."""
    ticket = await client.post(
        f"/api/v1/uploads/{kind}/url", json={"content_type": content_type, "size": size}
    )
    assert ticket.status_code == 200, ticket.text
    key = ticket.json()["key"]
    storage.put(key, size, content_type)
    return key


@pytest.fixture
def reflex_repo(github_routes: GitHubRoutes, reflex_readme: str) -> None:
    github_routes.update(repo_routes("reflex-dev", "reflex", reflex_readme))


async def reflex_payload(client: AsyncClient, storage: FakeStorage, poster: bool = True) -> dict:
    video_key = await upload(client, storage, "video", "video/mp4", VIDEO_SIZE)
    payload = {
        **REFLEX,
        "video": {"key": video_key, "file_name": "reflex-demo.mp4", "duration_seconds": 58.56},
    }
    if poster:
        payload["poster_key"] = await upload(client, storage, "poster", "image/jpeg", 500)
    return payload


async def image_payload(
    client: AsyncClient, storage: FakeStorage, content_type: str = "image/png"
) -> dict:
    key = await upload(client, storage, "image", content_type, 1000)
    return {**REFLEX, "image": {"key": key, "file_name": "shot"}}


async def row_count() -> int:
    async with SessionFactory() as session:
        return await session.scalar(select(func.count()).select_from(Project))


def final_keys(storage: FakeStorage) -> list[str]:
    return [k for k in storage.files if not k.startswith("uploads/")]


# --- before Render: temporary uploads and repo preview ----------------------------------------


async def test_upload_link_is_given_only_for_allowed_files(client: AsyncClient) -> None:
    url = "/api/v1/uploads/video/url"

    wrong_type = await client.post(url, json={"content_type": "video/quicktime", "size": 10})
    too_big = await client.post(url, json={"content_type": "video/mp4", "size": 300 * MB + 1})
    allowed = await client.post(url, json={"content_type": "video/mp4", "size": 300 * MB})

    assert wrong_type.json()["error"]["code"] == "upload_type_not_allowed"
    assert too_big.json()["error"]["code"] == "upload_too_large"
    ticket = allowed.json()
    assert ticket["key"].startswith("uploads/")
    assert ticket["key"].endswith("/video.mp4")
    assert ticket["headers"] == {"Content-Type": "video/mp4"}


async def test_image_link_is_given_for_pictures_up_to_10_mb(client: AsyncClient) -> None:
    url = "/api/v1/uploads/image/url"

    gif = await client.post(url, json={"content_type": "image/gif", "size": 10 * MB})
    too_big = await client.post(url, json={"content_type": "image/png", "size": 10 * MB + 1})
    svg = await client.post(url, json={"content_type": "image/svg+xml", "size": 10})

    assert gif.json()["key"].endswith("/image.gif")
    assert too_big.json()["error"]["code"] == "upload_too_large"
    assert svg.json()["error"]["code"] == "upload_type_not_allowed"


async def test_repo_preview_reads_github_and_stores_nothing(
    client: AsyncClient, reflex_repo: None
) -> None:
    response = await client.post(
        "/api/v1/repos/preview", json={"url": "github.com/reflex-dev/reflex.git"}
    )

    body = response.json()
    assert body["html_url"] == "https://github.com/reflex-dev/reflex"
    assert body["entries"][0] == {"name": "docs", "type": "dir"}
    assert body["readme_lines"][1] == "# Introduction"
    assert await row_count() == 0


async def test_repo_preview_errors(client: AsyncClient, github_routes: GitHubRoutes) -> None:
    url = "/api/v1/repos/preview"
    github_routes["/repos/down/repo"] = httpx.Response(500)

    bad_url = await client.post(url, json={"url": "https://gitlab.com/a/b"})
    not_found = await client.post(url, json={"url": "https://github.com/nobody/nothing"})
    github_down = await client.post(url, json={"url": "https://github.com/down/repo"})

    assert bad_url.json()["error"]["code"] == "repo_url_invalid"
    assert not_found.json()["error"]["code"] == "repo_not_found"
    assert github_down.status_code == 502


# --- Render ------------------------------------------------------------------------------------


async def test_render_moves_the_files_and_writes_one_row(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    payload = await reflex_payload(client, storage)

    response = await client.post("/api/v1/projects", json=payload)

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["slug"] == "reflex"
    assert body["published_at"] is not None
    assert body["video"]["size"] == VIDEO_SIZE
    assert body["video"]["duration_seconds"] == 58.56
    assert body["repo"]["full_name"] == "reflex-dev/reflex"
    assert await row_count() == 1
    # Copied out of the temporary folder under the project's id; the originals are gone.
    assert sorted(k.split("/")[0] for k in final_keys(storage)) == ["posters", "videos"]
    assert all(f"/{body['id']}/" in k for k in final_keys(storage))
    assert payload["video"]["key"] in storage.deleted
    assert payload["poster_key"] in storage.deleted


@pytest.mark.parametrize(
    ("content_type", "extension"),
    [("image/jpeg", "jpg"), ("image/png", "png"), ("image/webp", "webp"), ("image/gif", "gif")],
)
async def test_render_with_an_image_keeps_it_as_the_poster_and_no_video(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None, content_type: str, extension: str
) -> None:
    payload = await image_payload(client, storage, content_type)

    response = await client.post("/api/v1/projects", json=payload)

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["video"] is None
    assert body["image_url"].startswith(f"https://r2.test/download/posters/{body['id']}/")
    assert body["image_url"].endswith(f".{extension}")
    async with SessionFactory() as session:
        project = (await session.scalars(select(Project))).one()
    assert (project.video_key, project.video_content_type, project.video_size) == (None,) * 3
    assert project.poster_key == body["image_url"].removeprefix("https://r2.test/download/")
    assert final_keys(storage) == [project.poster_key]
    assert payload["image"]["key"] in storage.deleted
    page = (await client.get("/api/v1/projects/by-slug/reflex")).json()
    assert page["video"] is None and page["image_url"] == body["image_url"]


async def test_a_video_project_has_no_image_url(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    created = await client.post("/api/v1/projects", json=await reflex_payload(client, storage))

    assert created.json()["image_url"] is None


async def test_render_refuses_a_video_and_an_image_together(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    payload = {**await reflex_payload(client, storage), **await image_payload(client, storage)}

    response = await client.post("/api/v1/projects", json=payload)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "demo_conflict"
    assert await row_count() == 0
    assert final_keys(storage) == []


async def test_render_with_a_youtube_demo_stores_the_id_and_no_files(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    response = await client.post("/api/v1/projects", json={**REFLEX, "youtube_id": "qgG5Jhi_Els"})

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["youtube_id"] == "qgG5Jhi_Els"
    assert body["video"] is None and body["image_url"] is None
    assert final_keys(storage) == [] and storage.deleted == []
    async with SessionFactory() as session:
        project = (await session.scalars(select(Project))).one()
    assert (project.youtube_id, project.video_key, project.poster_key) == (
        "qgG5Jhi_Els",
        None,
        None,
    )
    page = (await client.get("/api/v1/projects/by-slug/reflex")).json()
    assert page["youtube_id"] == "qgG5Jhi_Els"
    # A feed card and a profile card both read the thumbnail from poster_url.
    card = (await client.get("/api/v1/projects")).json()["items"][0]
    assert card["demo_type"] == "youtube"
    assert card["poster_url"] == "https://i.ytimg.com/vi/qgG5Jhi_Els/hqdefault.jpg"
    assert card["preview_url"] is None
    profile = (await client.get("/api/v1/users/ada")).json()
    assert profile["projects"][0]["demo_type"] == "youtube"


async def test_render_refuses_a_youtube_demo_with_a_video_or_an_image(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    with_video = {**await reflex_payload(client, storage), "youtube_id": "qgG5Jhi_Els"}
    with_image = {**await image_payload(client, storage), "youtube_id": "qgG5Jhi_Els"}

    for payload in (with_video, with_image):
        response = await client.post("/api/v1/projects", json=payload)

        assert response.status_code == 422
        assert response.json()["error"]["code"] == "demo_conflict"
    assert await row_count() == 0
    assert final_keys(storage) == []


@pytest.mark.parametrize(
    "youtube_id",
    ["short", "qgG5Jhi_Elsx", "qgG5Jhi_Els\n", "qgG5Jhi Els", "https://youtu.be/x", ""],
)
async def test_render_refuses_a_bad_youtube_id(
    client: AsyncClient, reflex_repo: None, youtube_id: str
) -> None:
    response = await client.post("/api/v1/projects", json={**REFLEX, "youtube_id": youtube_id})

    assert response.status_code == 422
    assert await row_count() == 0


async def test_render_without_a_video_or_an_image_names_video_as_missing(
    client: AsyncClient,
) -> None:
    response = await client.post("/api/v1/projects", json=REFLEX)

    assert response.status_code == 422
    assert response.json()["error"]["message"] == "Missing: video"


async def test_an_image_key_of_the_wrong_kind_is_refused(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    # A temporary key handed out for a video is no image, and an image never reached R2.
    video_key = await upload(client, storage, "video", "video/mp4", 10)
    never_uploaded = "uploads/" + "c" * 32 + "/image.png"

    wrong_kind = await client.post("/api/v1/projects", json={**REFLEX, "image": {"key": video_key}})
    missing = await client.post(
        "/api/v1/projects", json={**REFLEX, "image": {"key": never_uploaded}}
    )

    assert wrong_kind.json()["error"]["code"] == "upload_key_invalid"
    assert missing.json()["error"]["code"] == "upload_missing"
    assert await row_count() == 0


async def test_render_reads_no_languages_and_stores_the_plain_snapshot(
    client: AsyncClient, storage: FakeStorage, github_routes: GitHubRoutes, reflex_repo: None
) -> None:
    requested: list[str] = []
    app.dependency_overrides[get_github] = lambda: fake_github(github_routes, requested)
    payload = await reflex_payload(client, storage)

    response = await client.post("/api/v1/projects", json=payload)

    assert response.status_code == 201, response.text
    assert requested  # the recorder saw the repository being read
    assert not any(path.endswith("/languages") for path in requested)
    async with SessionFactory() as session:
        stored = await session.scalar(select(Project.repo_snapshot))
    assert set(stored) == set(RepoSnapshot.model_fields)  # no suggestions in the stored column


async def test_incomplete_project_is_refused_with_everything_missing(
    client: AsyncClient, storage: FakeStorage
) -> None:
    response = await client.post("/api/v1/projects", json={"name": "Reflex", "problem": "   "})

    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "project_incomplete"
    assert error["message"] == (
        "Missing: short_description, project_type, category, problem, outcome, "
        "license, status, languages, tools, deliverables, repo_url, video"
    )
    assert await row_count() == 0
    assert final_keys(storage) == []


async def test_bad_values_are_refused(client: AsyncClient) -> None:
    for bad in (
        {"category": "cooking"},
        # removed fields (D29): the form no longer has them
        {"post_languages": ["en"]},
        {"getting_started": "uv run reflex run"},
        {"requirements": "Python 3.11+"},
        {"limitations": "none"},
        {"name": "x" * 81},
        {"tools": ["x" * 41]},
        {"languages": [f"lang{i}" for i in range(8)]},  # at most 7 (D26)
        {"tools": [f"tool{i}" for i in range(6)]},  # at most 5 (D26)
        {"video_key": "videos/someone-else.mp4"},  # not a field of the form
    ):
        response = await client.post("/api/v1/projects", json={**REFLEX, **bad})
        assert response.status_code == 422, bad
        assert response.json()["error"]["code"] == "validation_error"


async def test_dates_must_make_sense(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    payload = await reflex_payload(client, storage)

    before_start = await client.post(
        "/api/v1/projects",
        json={**payload, "ongoing": False, "started_on": "2024-01-01", "finished_on": "2023-01-01"},
    )
    ongoing_with_end = await client.post(
        "/api/v1/projects", json={**payload, "finished_on": "2024-01-01"}
    )

    assert before_start.json()["error"]["code"] == "invalid_dates"
    assert ongoing_with_end.json()["error"]["code"] == "invalid_dates"
    assert await row_count() == 0


async def test_video_key_not_handed_out_by_this_api_is_refused(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    storage.put("videos/other-project/x.mp4", 10, "video/mp4")  # someone's published video

    response = await client.post(
        "/api/v1/projects", json={**REFLEX, "video": {"key": "videos/other-project/x.mp4"}}
    )

    assert response.json()["error"]["code"] == "upload_key_invalid"
    assert await row_count() == 0


async def test_video_that_never_reached_r2_is_refused(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    key = "uploads/" + "a" * 32 + "/video.mp4"

    response = await client.post("/api/v1/projects", json={**REFLEX, "video": {"key": key}})

    assert response.json()["error"]["code"] == "upload_missing"
    assert await row_count() == 0


async def test_project_without_a_valid_first_frame_is_saved_without_it(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    payload = await reflex_payload(client, storage, poster=False)
    payload["poster_key"] = "uploads/" + "b" * 32 + "/poster.jpg"  # never uploaded

    response = await client.post("/api/v1/projects", json=payload)

    assert response.status_code == 201
    assert response.json()["video"]["poster_url"] is None


async def test_a_poster_key_naming_a_published_file_is_not_deleted(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    storage.put("videos/other-project/x.mp4", 10, "video/mp4")  # someone's published video
    payload = await reflex_payload(client, storage, poster=False)
    payload["poster_key"] = "videos/other-project/x.mp4"

    response = await client.post("/api/v1/projects", json=payload)

    assert response.status_code == 201, response.text
    assert "videos/other-project/x.mp4" in storage.files
    assert "videos/other-project/x.mp4" not in storage.deleted


async def test_project_without_a_repository_is_refused(
    client: AsyncClient, storage: FakeStorage
) -> None:
    # The repository is required: a missing, null or blank link is named in the answer. No GitHub
    # routes are set, so a request that got as far as GitHub would fail with another error.
    payload = await reflex_payload(client, storage)
    absent = {k: v for k, v in payload.items() if k != "repo_url"}

    for body in (absent, {**payload, "repo_url": None}, {**payload, "repo_url": "   "}):
        response = await client.post("/api/v1/projects", json=body)

        assert response.status_code == 422, body
        error = response.json()["error"]
        assert error["code"] == "project_incomplete"
        assert error["message"] == "Missing: repo_url"
    assert await row_count() == 0
    assert final_keys(storage) == []
    assert payload["video"]["key"] in storage.files  # kept, so Render can be pressed again


async def test_github_down_at_render_leaves_nothing_behind(
    client: AsyncClient, storage: FakeStorage, github_routes: GitHubRoutes
) -> None:
    payload = await reflex_payload(client, storage)
    github_routes["/repos/reflex-dev/reflex"] = httpx.Response(500)

    response = await client.post("/api/v1/projects", json=payload)

    assert response.status_code == 502
    assert await row_count() == 0
    assert final_keys(storage) == []
    assert payload["video"]["key"] in storage.files  # kept, so Render can be pressed again


async def test_same_name_gets_the_next_free_address(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    first = await client.post("/api/v1/projects", json=await reflex_payload(client, storage))

    second = await client.post("/api/v1/projects", json=await reflex_payload(client, storage))

    assert first.json()["slug"] == "reflex"
    assert second.json()["slug"] == "reflex-2"
    assert await row_count() == 2
    # The clash rolled the session back; the answer still names the owner (read back fresh).
    assert second.json()["owner"] == ADA


async def test_uzbek_name_gets_a_clean_address(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    payload = {**await reflex_payload(client, storage), "name": "O'zbek tili yordamchisi"}

    response = await client.post("/api/v1/projects", json=payload)

    assert response.json()["slug"] == "ozbek-tili-yordamchisi"


async def test_tech_names_take_the_catalog_spelling(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    payload = {
        **await reflex_payload(client, storage),
        "languages": ["python", "Python", "TYPESCRIPT"],
        "tools": ["REDIS", "mytool", "MyTool"],
    }

    body = (await client.post("/api/v1/projects", json=payload)).json()

    assert body["languages"] == ["Python", "TypeScript"]
    assert body["tools"] == ["Redis", "mytool"]  # unknown names keep the first spelling


# --- project page -------------------------------------------------------------------------------


async def test_project_is_found_by_its_address_with_fresh_links(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    await client.post("/api/v1/projects", json=await reflex_payload(client, storage))

    page = await client.get("/api/v1/projects/by-slug/reflex")
    links = await client.get("/api/v1/projects/by-slug/reflex/video")

    assert page.status_code == 200
    assert page.json()["name"] == "Reflex"
    assert page.json()["owner"] == ADA
    assert page.json()["video"]["url"].startswith("https://r2.test/download/videos/")
    assert links.json()["url"].startswith("https://r2.test/download/videos/")


async def test_feed_card_says_whether_its_demo_is_a_video_or_an_image(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    await client.post("/api/v1/projects", json=await reflex_payload(client, storage))
    await client.post(
        "/api/v1/projects", json={**await image_payload(client, storage), "name": "Pic"}
    )

    items = (await client.get("/api/v1/projects")).json()["items"]

    assert {item["name"]: item["demo_type"] for item in items} == {
        "Reflex": "video",
        "Pic": "image",
    }
    pic = next(item for item in items if item["name"] == "Pic")
    assert pic["poster_url"].endswith(".png") and pic["preview_url"] is None


async def test_unknown_address_is_not_found(client: AsyncClient) -> None:
    response = await client.get("/api/v1/projects/by-slug/nothing-here")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "project_not_found"


async def test_api_answers_are_never_cached(client: AsyncClient) -> None:
    response = await client.get("/api/v1/projects/by-slug/nothing-here")

    assert response.headers["cache-control"] == "no-store"


# --- feed --------------------------------------------------------------------------------------


async def test_feed_lists_newest_first_with_filters_and_search(
    client: AsyncClient,
    storage: FakeStorage,
    github_routes: GitHubRoutes,
    reflex_repo: None,
    reflex_readme: str,
) -> None:
    github_routes.update(repo_routes("speech", "notes", reflex_readme))
    first = await client.post("/api/v1/projects", json=await reflex_payload(client, storage))
    second_payload = {
        **await reflex_payload(client, storage, poster=False),
        "name": "Speech 100% notes",
        "short_description": "Transcripts for Uzbek audio.",
        "category": "ai_ml",
        "repo_url": "https://github.com/speech/notes",
    }
    second = await client.post("/api/v1/projects", json=second_payload)
    assert first.status_code == second.status_code == 201

    feed = (await client.get("/api/v1/projects")).json()["items"]
    assert [p["slug"] for p in feed] == ["speech-100-notes", "reflex"]  # newest first
    assert feed[1]["poster_url"].startswith("https://r2.test/download/posters/")
    assert feed[0]["poster_url"] is None
    assert feed[0]["preview_url"] is None  # made after Render, by the preview job
    assert [p["demo_type"] for p in feed] == ["video", "video"]
    assert set(feed[1]) == {
        "slug",
        "name",
        "short_description",
        "project_type",
        "category",
        "status",
        "languages",
        "tools",
        "demo_type",
        "poster_url",
        "preview_url",
        "published_at",
        "owner",
        "like_count",
        "liked_by_me",
        "saved_by_me",
    }
    assert feed[1]["owner"] == ADA  # public fields only: no email, no id

    by_category = (await client.get("/api/v1/projects", params={"category": "ai_ml"})).json()
    assert [p["slug"] for p in by_category["items"]] == ["speech-100-notes"]
    by_text = (await client.get("/api/v1/projects", params={"q": "PURE python"})).json()
    assert [p["slug"] for p in by_text["items"]] == ["reflex"]
    by_tech = (await client.get("/api/v1/projects", params={"q": "redis"})).json()
    assert [p["slug"] for p in by_tech["items"]] == ["speech-100-notes", "reflex"]  # both use Redis
    literal = (await client.get("/api/v1/projects", params={"q": "100%"})).json()
    assert [p["slug"] for p in literal["items"]] == ["speech-100-notes"]
    none = (await client.get("/api/v1/projects", params={"q": "1%0"})).json()
    assert none["items"] == []  # % typed by the person is not a wildcard

    bad = await client.get("/api/v1/projects", params={"category": "cooking"})
    assert bad.status_code == 422


# --- ownership (accounts step 3) ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/v1/uploads/video/url", {"content_type": "video/mp4", "size": 10}),
        ("/api/v1/repos/preview", {"url": "https://github.com/reflex-dev/reflex"}),
        ("/api/v1/autofill/github-user", {"link": "github.com/octocat"}),
        ("/api/v1/projects", REFLEX),
    ],
)
async def test_publishing_needs_an_account(client: AsyncClient, path: str, body: dict) -> None:
    client.cookies.clear()  # a visitor

    response = await client.post(path, json=body)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "not_logged_in"
    assert await row_count() == 0


async def test_render_stores_the_logged_in_owner(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    response = await client.post("/api/v1/projects", json=await reflex_payload(client, storage))

    assert response.status_code == 201
    assert response.json()["owner"] == ADA
    async with SessionFactory() as session:
        owner = await session.scalar(
            select(User.username).join(Project, Project.owner_id == User.id)
        )
    assert owner == "ada"


async def test_the_owner_cannot_be_chosen_in_the_request(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    payload = {**await reflex_payload(client, storage), "owner_id": str(uuid.uuid4())}

    response = await client.post("/api/v1/projects", json=payload)

    assert response.status_code == 422  # unknown fields are refused; the owner is the session's
    assert await row_count() == 0


# --- profile page -------------------------------------------------------------------------------


async def test_profile_shows_the_person_and_only_their_projects(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    await client.post("/api/v1/projects", json=await reflex_payload(client, storage))
    second = {**await reflex_payload(client, storage), "name": "Second one"}
    await client.post("/api/v1/projects", json=second)
    async with SessionFactory() as session:  # someone else's project must not show
        other = User(username="bob", display_name="Bob", email="bob@example.com")
        session.add(other)
        await session.flush()
        session.add(
            Project(id=uuid.uuid4(), slug="bobs", published_at=datetime.now(UTC), owner_id=other.id)
        )
        await session.commit()

    response = await client.get("/api/v1/users/ADA")  # the address is not case-sensitive

    assert response.status_code == 200
    body = response.json()
    assert set(body["user"]) == {
        "username",
        "display_name",
        "avatar_url",
        "github_login",
        "headline",
        "bio",
        "company",
        "location",
        "public_email",
        "open_to_work",
        "joined",
    }
    assert len(body["user"]["joined"]) == 7  # "YYYY-MM": the month only, not the sign-up moment
    assert {k: body["user"][k] for k in ADA} == ADA
    assert body["user"]["github_login"] is None
    assert [p["slug"] for p in body["projects"]] == ["second-one", "reflex"]  # newest first
    assert all(p["owner"] == ADA for p in body["projects"])
    assert "ada@example.com" not in response.text


async def test_unknown_profile_is_not_found(client: AsyncClient) -> None:
    response = await client.get("/api/v1/users/nobody-here")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "user_not_found"


async def test_profile_of_someone_without_projects(client: AsyncClient) -> None:
    body = (await client.get("/api/v1/users/ada")).json()

    assert body["user"]["username"] == "ada"
    assert body["projects"] == []
