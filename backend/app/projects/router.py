"""HTTP layer for projects: reads the request, calls the service, returns the response.

No business rules here; they live in service.py.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app import catalog, uploads
from app.accounts.dependencies import current_user, optional_user
from app.accounts.models import User
from app.autofill import RepoPreview
from app.db import get_session
from app.errors import AppError
from app.github import GitHub, get_github
from app.previews import PreviewStarter, get_preview_starter, is_gif_demo, start_quietly
from app.projects import service
from app.projects.schemas import (
    DemoImageOut,
    DemoImageRequest,
    Feed,
    Marks,
    Profile,
    ProjectCreate,
    ProjectOut,
    RepoLink,
    UploadRequest,
    UploadTicket,
    VideoOut,
)
from app.readme_reader import Gemini, RepoStoryOut, get_gemini, reserve_draft, write_story
from app.storage import Storage, get_storage

router = APIRouter(prefix="/api/v1")

Session = Annotated[AsyncSession, Depends(get_session)]
Files = Annotated[Storage, Depends(get_storage)]
Repos = Annotated[GitHub, Depends(get_github)]
Previews = Annotated[PreviewStarter, Depends(get_preview_starter)]
Writer = Annotated[Gemini | None, Depends(get_gemini)]
# Publishing needs an account (accounts step 3); reading stays open to everyone.
Author = Annotated[User, Depends(current_user)]
LOGGED_IN = [Depends(current_user)]
# Reads also work for a visitor; a logged-in reader also learns what they liked and saved.
Viewer = Annotated[User | None, Depends(optional_user)]
MarkKind = Literal["like", "save"]
UploadKind = Literal["video", "image", "poster", "avatar"]
Category = Literal[tuple(catalog.CATEGORIES)]  # type: ignore[valid-type]


# --- used by the upload page before Render; nothing is stored -------------------------------


@router.post("/uploads/{kind}/url", dependencies=LOGGED_IN)
async def create_upload(kind: UploadKind, request: UploadRequest, storage: Files) -> UploadTicket:
    return uploads.create_upload(storage, kind, request)


@router.post("/repos/preview", dependencies=LOGGED_IN)
async def preview_repo(link: RepoLink, github: Repos) -> RepoPreview:
    return await service.preview_repo_with_suggestions(github, link.url)


@router.post("/repos/demo-image", dependencies=LOGGED_IN, response_model=DemoImageOut)
async def demo_image(
    body: DemoImageRequest, storage: Files, github: Repos
) -> DemoImageOut | Response:
    """The first usable README picture of `urls`, put in the temporary folder; 204 when none."""
    found = await service.fetch_demo_image(storage, github, body.urls)
    return found or Response(status_code=204)


@router.post("/autofill/repo-story")
async def repo_story(
    link: RepoLink, session: Session, github: Repos, gemini: Writer, author: Author
) -> RepoStoryOut:
    """The AI's draft of the type, category and story from the repository's README."""
    if gemini is None:  # 503, not 404: a 404 would look like a backend that lacks the route
        raise AppError(503, "ai_off", "AI drafts are not set up on this server.")
    readme, description = await service.read_readme(github, link.url)
    # Counted only once there is a README to send: a missing repo or README costs nothing.
    await reserve_draft(session, author.id)
    return await write_story(gemini, readme, description)


# --- Render, and the project page -------------------------------------------------------------


@router.post("/projects", status_code=201)
async def create_project(
    data: ProjectCreate,
    session: Session,
    storage: Files,
    github: Repos,
    previews: Previews,
    author: Author,
) -> ProjectOut:
    project = await service.create_project(session, storage, github, data, owner_id=author.id)
    if project.video_key or is_gif_demo(project):  # the feed's short copy is made in the background
        await start_quietly(previews, project.id)
    return service.to_out(project, storage, service.NEW_MARKS)


@router.get("/projects")
async def list_projects(
    session: Session,
    storage: Files,
    viewer: Viewer,
    category: Category | None = None,
    q: Annotated[str | None, Query(max_length=80)] = None,
    limit: Annotated[int, Query(ge=1, le=96)] = 48,
) -> Feed:
    """The feed: newest first; optionally one category and a search (name, description, stack)."""
    return await service.list_published(
        session, storage, category, q, limit, viewer_id=viewer.id if viewer else None
    )


@router.get("/projects/by-slug/{slug}")
async def get_published_project(
    slug: str, session: Session, storage: Files, viewer: Viewer
) -> ProjectOut:
    return await service.get_project_out(session, storage, slug, viewer.id if viewer else None)


@router.get("/projects/by-slug/{slug}/video")
async def get_video_links(slug: str, session: Session, storage: Files) -> VideoOut:
    """Fresh signed links, for a project page that stayed open longer than the links last."""
    return await service.get_published_video(session, storage, slug)


# --- profile page ------------------------------------------------------------------------------


@router.get("/users/{username}")
async def get_profile(
    username: Annotated[str, Path(max_length=30)], session: Session, storage: Files, viewer: Viewer
) -> Profile:
    """A person's public profile (/u/<username>) with their projects."""
    return await service.get_profile(session, storage, username, viewer.id if viewer else None)


# --- likes and saves: only with an account ------------------------------------------------------


@router.put("/projects/by-slug/{slug}/{kind}")
async def add_mark(slug: str, kind: MarkKind, session: Session, person: Author) -> Marks:
    return await service.set_mark(session, slug, kind, person.id, on=True)


@router.delete("/projects/by-slug/{slug}/{kind}")
async def remove_mark(slug: str, kind: MarkKind, session: Session, person: Author) -> Marks:
    return await service.set_mark(session, slug, kind, person.id, on=False)


@router.get("/me/likes")
async def my_likes(session: Session, storage: Files, person: Author) -> Feed:
    """What the person liked, for their own profile; no one else can ask for it."""
    return await service.list_marked(session, storage, "like", person.id)


@router.get("/me/saves")
async def my_saves(session: Session, storage: Files, person: Author) -> Feed:
    """What the person saved, for their own profile; no one else can ask for it."""
    return await service.list_marked(session, storage, "save", person.id)
