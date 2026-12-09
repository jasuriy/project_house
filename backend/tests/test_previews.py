"""Feed previews (D34): Render hands the project to the preview job, the job makes a short, light,
silent copy, and the feed links it. ffmpeg runs for real on a generated clip; storage is a fake."""

import json
import shutil
import subprocess
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.accounts.models import User
from app.db import SessionFactory
from app.main import app
from app.previews import (
    PREVIEW_HEIGHT,
    PREVIEW_SECONDS,
    PreviewFailed,
    backfill,
    build_preview,
    get_preview_starter,
)
from app.projects.models import Project
from tests.fakes import FakeStorage, GitHubRoutes, repo_routes
from tests.test_projects import image_payload, reflex_payload, row_count

# Render needs an account: every test here runs logged in (conftest.author).
pytestmark = pytest.mark.usefixtures("author")

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not installed")


@pytest.fixture
def reflex_repo(github_routes: GitHubRoutes, reflex_readme: str) -> None:
    github_routes.update(repo_routes("reflex-dev", "reflex", reflex_readme))


@pytest.fixture
def started() -> Iterator[list[uuid.UUID]]:
    """Records the projects Render hands over, instead of starting a real job."""
    calls: list[uuid.UUID] = []

    async def record(project_id: uuid.UUID) -> None:
        calls.append(project_id)

    app.dependency_overrides[get_preview_starter] = lambda: record
    yield calls
    app.dependency_overrides.pop(get_preview_starter, None)


class LocalVideos(FakeStorage):
    """A fake storage whose download links are local files, so ffmpeg can read them."""

    def __init__(self, videos: dict[str, Path]) -> None:
        super().__init__()
        self.videos = videos

    def presign_get(self, key: str) -> str:
        if key in self.uploaded:  # a file the job stored itself, such as the video made from a GIF
            path = next(iter(self.videos.values())).parent / key.replace("/", "_")
            path.write_bytes(self.uploaded[key])
            return str(path)
        return str(self.videos.get(key, Path("missing.mp4")))


def make_clip(path: Path, seconds: int, size: str = "1280x720") -> Path:
    """A test video with sound: a moving pattern and a tone."""
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y",
         "-f", "lavfi", "-i", f"testsrc=duration={seconds}:size={size}:rate=60",
         "-f", "lavfi", "-i", f"sine=duration={seconds}",
         "-c:v", "libx264", "-c:a", "aac", "-shortest", str(path)],
        check=True,
    )  # fmt: skip
    return path


def probe(data: bytes, folder: Path) -> dict:
    path = folder / "probe.mp4"
    path.write_bytes(data)
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries",
         "stream=codec_type,codec_name,width,height,avg_frame_rate:format=duration",
         "-of", "json", str(path)],
        check=True, capture_output=True, text=True,
    )  # fmt: skip
    return json.loads(out.stdout)


async def add_project(
    video_key: str | None, preview_key: str | None = None, poster_key: str | None = None
) -> uuid.UUID:
    project_id = uuid.uuid4()
    async with SessionFactory() as session:
        owner = await session.scalar(select(User.id).where(User.username == "ada"))
        session.add(
            Project(
                id=project_id,
                slug=f"p-{project_id.hex[:8]}",
                published_at=datetime.now(UTC),
                name="Sample",
                video_key=video_key,
                preview_key=preview_key,
                poster_key=poster_key,
                owner_id=owner,
            )
        )
        await session.commit()
    return project_id


async def stored_preview_key(project_id: uuid.UUID) -> str | None:
    async with SessionFactory() as session:
        return (await session.get(Project, project_id)).preview_key


def make_gif(path: Path, seconds: int, size: str = "641x361") -> Path:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y",
         "-f", "lavfi", "-i", f"testsrc=duration={seconds}:size={size}:rate=10", str(path)],
        check=True,
    )  # fmt: skip
    return path


# --- Render hands over ------------------------------------------------------------------------


async def test_render_hands_the_new_project_to_the_preview_job(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None, started: list[uuid.UUID]
) -> None:
    created = await client.post("/api/v1/projects", json=await reflex_payload(client, storage))

    assert created.status_code == 201, created.text
    assert started == [uuid.UUID(created.json()["id"])]


async def test_render_hands_over_a_gif_but_not_a_still_image(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None, started: list[uuid.UUID]
) -> None:
    jpeg = await client.post(
        "/api/v1/projects", json=await image_payload(client, storage, "image/jpeg")
    )
    gif = await client.post(
        "/api/v1/projects", json=await image_payload(client, storage, "image/gif")
    )

    assert jpeg.status_code == gif.status_code == 201, (jpeg.text, gif.text)
    assert started == [uuid.UUID(gif.json()["id"])]


async def test_render_still_succeeds_when_the_job_cannot_start(
    client: AsyncClient, storage: FakeStorage, reflex_repo: None
) -> None:
    async def broken(project_id: uuid.UUID) -> None:
        raise ConnectionError("Modal is unreachable")

    app.dependency_overrides[get_preview_starter] = lambda: broken
    try:
        created = await client.post("/api/v1/projects", json=await reflex_payload(client, storage))
    finally:
        app.dependency_overrides.pop(get_preview_starter, None)

    # The row is saved before the hand-off; a 500 here would make a retry publish it twice.
    assert created.status_code == 201, created.text
    assert await row_count() == 1


# --- the feed links it ------------------------------------------------------------------------


async def test_feed_card_links_the_preview_once_it_exists(client: AsyncClient) -> None:
    await add_project("videos/a/v.mp4")
    with_preview = await add_project("videos/b/v.mp4", preview_key="previews/b/p.mp4")

    items = (await client.get("/api/v1/projects")).json()["items"]
    links = {item["slug"]: item["preview_url"] for item in items}

    assert links[f"p-{with_preview.hex[:8]}"] == "https://r2.test/download/previews/b/p.mp4"
    assert None in links.values()  # the other one has none yet


# --- the job --------------------------------------------------------------------------------


@needs_ffmpeg
async def test_preview_is_the_first_seconds_small_and_silent(tmp_path: Path) -> None:
    storage = LocalVideos({"videos/x/v.mp4": make_clip(tmp_path / "source.mp4", seconds=10)})
    project_id = await add_project("videos/x/v.mp4")

    async with SessionFactory() as session:
        key = await build_preview(session, storage, project_id)

    assert key is not None and key.startswith(f"previews/{project_id}/") and key.endswith(".mp4")
    assert await stored_preview_key(project_id) == key
    assert storage.files[key].content_type == "video/mp4"
    info = probe(storage.uploaded[key], tmp_path)
    assert [s["codec_type"] for s in info["streams"]] == ["video"]  # no sound
    video = info["streams"][0]
    assert video["codec_name"] == "h264"
    assert (video["width"], video["height"]) == (854, PREVIEW_HEIGHT)  # 16:9 kept, even width
    assert video["avg_frame_rate"] == "30/1"  # 60 fps source capped
    assert abs(float(info["format"]["duration"]) - PREVIEW_SECONDS) < 0.1


@needs_ffmpeg
async def test_short_or_small_video_is_neither_padded_nor_enlarged(tmp_path: Path) -> None:
    clip = make_clip(tmp_path / "source.mp4", seconds=3, size="640x360")
    storage = LocalVideos({"videos/x/v.mp4": clip})
    project_id = await add_project("videos/x/v.mp4")

    async with SessionFactory() as session:
        key = await build_preview(session, storage, project_id)

    info = probe(storage.uploaded[key], tmp_path)
    assert (info["streams"][0]["width"], info["streams"][0]["height"]) == (640, 360)
    assert abs(float(info["format"]["duration"]) - 3) < 0.1


@needs_ffmpeg
async def test_a_new_preview_replaces_the_old_one(tmp_path: Path) -> None:
    storage = LocalVideos({"videos/x/v.mp4": make_clip(tmp_path / "source.mp4", seconds=2)})
    project_id = await add_project("videos/x/v.mp4", preview_key="previews/old.mp4")

    async with SessionFactory() as session:
        key = await build_preview(session, storage, project_id)

    assert await stored_preview_key(project_id) == key
    assert storage.deleted == ["previews/old.mp4"]


@needs_ffmpeg
async def test_unreadable_video_leaves_the_project_as_it_was(tmp_path: Path) -> None:
    storage = LocalVideos({})  # the link points at a file that does not exist
    project_id = await add_project("videos/x/v.mp4")

    async with SessionFactory() as session:
        with pytest.raises(PreviewFailed):
            await build_preview(session, storage, project_id)

    assert await stored_preview_key(project_id) is None
    assert storage.uploaded == {}


async def test_project_without_a_video_gets_no_preview() -> None:
    storage = FakeStorage()
    project_id = await add_project(None)

    async with SessionFactory() as session:
        assert await build_preview(session, storage, project_id) is None
    assert storage.uploaded == {}


# --- a GIF demo ---------------------------------------------------------------------------------


async def test_the_page_shows_a_gif_as_an_image_until_the_job_has_run(client: AsyncClient) -> None:
    await add_project(None, poster_key="posters/g/p.gif")

    page = (await client.get("/api/v1/projects")).json()["items"][0]
    detail = (await client.get(f"/api/v1/projects/by-slug/{page['slug']}")).json()

    assert page["demo_type"] == "image"
    assert detail["video"] is None  # a <video> is never pointed at a GIF
    assert detail["image_url"] == "https://r2.test/download/posters/g/p.gif"


@needs_ffmpeg
async def test_the_job_turns_a_gif_into_a_video_a_first_frame_and_a_preview(
    client: AsyncClient, tmp_path: Path
) -> None:
    gif = make_gif(tmp_path / "demo.gif", seconds=3)
    storage = LocalVideos({"posters/g/p.gif": gif})
    project_id = await add_project(None, poster_key="posters/g/p.gif")

    async with SessionFactory() as session:
        key = await build_preview(session, storage, project_id)

    async with SessionFactory() as session:
        project = await session.get(Project, project_id)
    assert project.video_key.startswith(f"videos/{project_id}/") and project.video_key.endswith(
        ".mp4"
    )
    assert (project.video_content_type, project.video_size) == (
        "video/mp4",
        len(storage.uploaded[project.video_key]),
    )
    assert project.poster_key.startswith(f"posters/{project_id}/")
    assert project.poster_key.endswith(".jpg")
    assert storage.files[project.poster_key].content_type == "image/jpeg"
    assert project.preview_key == key and storage.files[key].content_type == "video/mp4"
    assert storage.deleted == ["posters/g/p.gif"]
    info = probe(storage.uploaded[project.video_key], tmp_path)
    assert info["streams"][0]["codec_name"] == "h264"
    assert (info["streams"][0]["width"], info["streams"][0]["height"]) == (640, 360)  # kept even
    assert abs(float(info["format"]["duration"]) - 3) < 0.2  # the whole GIF
    page = (await client.get(f"/api/v1/projects/by-slug/{project.slug}")).json()
    assert page["video"]["url"].endswith(project.video_key) and page["image_url"] is None


async def test_backfill_picks_up_gif_demos_but_not_finished_ones(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    gif = await add_project(None, poster_key="posters/g/p.gif")
    no_preview = await add_project("videos/a/v.mp4")
    await add_project("videos/b/v.mp4", preview_key="previews/b/p.mp4")
    await add_project(None, poster_key="posters/c/p.png")  # a still image needs no job
    made: list[uuid.UUID] = []

    async def record(project_id: uuid.UUID) -> None:
        made.append(project_id)

    monkeypatch.setattr("app.previews.build_one", record)

    assert await backfill() == {"made": 2, "failed": 0}
    assert sorted(made) == sorted([gif, no_preview])
