"""Business rules for projects: repo preview, creating a project on Render, and reading published
projects, with their likes and saves.

Nothing is stored before Render (Bek, 2026-11-24): the form lives in the browser, files wait in
R2's temporary folder `uploads/` (emptied by a bucket lifecycle rule after a day), and
create_project writes the one row. A function here that changes data commits it itself; routers
never commit.
"""

import tempfile
import uuid
from collections.abc import Awaitable, Callable, Sequence
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import unquote, urlsplit

from slugify import slugify
from sqlalchemy import Select, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.accounts.models import User, Username
from app.accounts.service import photo_url
from app.autofill import RepoPreview, repo_suggestions
from app.catalog import REQUIRED_LISTS, REQUIRED_TEXT
from app.demo_images import download_first, pick_demo_images
from app.errors import AppError
from app.github import GitHub, GitHubUnavailable, RepoSnapshot, parse_repo_url
from app.projects.models import Comment, Like, Project, Save
from app.projects.schemas import (
    DemoImageOut,
    Feed,
    Marks,
    Owner,
    Profile,
    ProfileUser,
    ProjectCard,
    ProjectCreate,
    ProjectOut,
    VideoOut,
)
from app.storage import Storage
from app.uploads import FILE_EXTENSIONS, TEMP_KEYS, checked_upload, delete_quietly
from app.youtube import is_embeddable, pick_youtube

FINAL_FOLDERS = {"video": "videos", "poster": "posters"}
YOUTUBE_THUMBNAIL = "https://i.ytimg.com/vi/{}/hqdefault.jpg"
# A project just published has no likes yet.
NEW_MARKS = Marks(like_count=0, liked_by_me=False, saved_by_me=False)
MARK_TABLES = {"like": Like, "save": Save}
# Apostrophes inside words (O'zbek) are dropped instead of becoming a hyphen.
SLUG_REPLACEMENTS = [[mark, ""] for mark in ("'", "’", "ʻ", "ʼ", "`")]


def video_out(project: Project, storage: Storage) -> VideoOut | None:
    """The video's details with fresh signed links (valid one hour), or None without a video."""
    if not project.video_key:
        return None
    return VideoOut(
        url=storage.presign_get(project.video_key),
        poster_url=storage.presign_get(project.poster_key) if project.poster_key else None,
        file_name=project.video_file_name,
        content_type=project.video_content_type,
        size=project.video_size,
        duration_seconds=project.video_duration_seconds,
    )


def with_owner() -> Select[tuple[Project]]:
    """Every read of projects goes through here, so the owner is always loaded with them (the
    relationship refuses to load on its own: models.py)."""
    return select(Project).options(selectinload(Project.owner))


def owner_out(user: User, storage: Storage) -> Owner:
    """The publisher as everyone sees them: the uploaded photo as a fresh signed link."""
    return Owner(
        username=user.username, display_name=user.display_name, avatar_url=photo_url(user, storage)
    )


def to_out(project: Project, storage: Storage, marks: Marks, comment_count: int = 0) -> ProjectOut:
    """The project as the API returns it, with fresh signed links to its files."""
    computed = {"video", "image_url", "repo", "owner", "comment_count", *Marks.model_fields}
    columns = {f: getattr(project, f) for f in ProjectOut.model_fields if f not in computed}
    return ProjectOut(
        **columns,
        **marks.model_dump(),
        comment_count=comment_count,
        video=video_out(project, storage),
        # An image demo is a poster without a video (spec 2026-12-09-image-demo, section 2).
        image_url=storage.presign_get(project.poster_key)
        if project.poster_key and not project.video_key
        else None,
        repo=project.repo_snapshot,
        owner=owner_out(project.owner, storage),
    )


# --- before Render: nothing is stored ------------------------------------------------------


async def _read_repo[T](fetch: Callable[[str, str], Awaitable[T | None]], url: str) -> T:
    """Parses the link and reads the repository with `fetch`; the errors the person sees."""
    parsed = parse_repo_url(url)
    if parsed is None:
        raise AppError(422, "repo_url_invalid", "Use a link like https://github.com/owner/repo")
    try:
        result = await fetch(*parsed)
    except GitHubUnavailable as exc:
        raise AppError(502, "github_unavailable", "GitHub did not answer, try again") from exc
    if result is None:
        raise AppError(422, "repo_not_found", "Repository not found or not public")
    return result


async def preview_repo(github: GitHub, url: str) -> RepoSnapshot:
    """What the repository looks like on GitHub right now (file list and README start)."""
    return await _read_repo(github.fetch_snapshot, url)


async def preview_repo_with_suggestions(github: GitHub, url: str) -> RepoPreview:
    """The same preview plus the form values GitHub suggests for it (not stored)."""
    snapshot, facts = await _read_repo(github.fetch_preview, url)
    owner, repo = snapshot.full_name.split("/")
    readme = facts.readme or ""
    youtube_id = pick_youtube(readme)
    if youtube_id and not await is_embeddable(youtube_id, github.transport):
        youtube_id = None
    return RepoPreview(
        **snapshot.model_dump(),
        suggestions=repo_suggestions(facts),
        demo_images=pick_demo_images(readme, owner, repo),
        demo_youtube=youtube_id,
    )


async def fetch_demo_image(
    storage: Storage, github: GitHub, urls: list[str]
) -> DemoImageOut | None:
    """The first usable picture of `urls`, put into the temporary folder like an upload from the
    browser; None when no address is usable."""
    found = await download_first(urls, github.transport)
    if found is None:
        return None
    key = f"uploads/{uuid.uuid4().hex}/image.{FILE_EXTENSIONS[found.content_type]}"
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "image"
        path.write_bytes(found.data)
        await storage.upload_file(str(path), key, found.content_type)
    return DemoImageOut(
        key=key,
        url=storage.presign_get(key),
        content_type=found.content_type,
        size=len(found.data),
        file_name=unquote(urlsplit(found.url).path.rsplit("/", 1)[-1])[:200],
    )


async def read_readme(github: GitHub, url: str) -> tuple[str, str | None]:
    """The whole README and the GitHub description of the repository, for the README reader; same
    errors as Link, plus `readme_missing` when there is nothing to read."""
    facts = await _read_repo(github.fetch_facts, url)
    if facts.readme is None or not facts.readme.strip():
        raise AppError(422, "readme_missing", "This repository has no README for the AI to read.")
    return facts.readme, facts.description


# --- Render: the one write ------------------------------------------------------------------


def missing_fields(data: ProjectCreate) -> list[str]:
    """Required fields that are empty, in the catalog's order (REQUIRED_FIELDS)."""
    missing = [f for f in REQUIRED_TEXT if not getattr(data, f)]
    missing += [f for f in REQUIRED_LISTS if not getattr(data, f)]
    if data.repo_url is None:
        missing.append("repo_url")
    if data.video is None and data.image is None and data.youtube_id is None:
        missing.append("video")  # the key stays "video" while the demo is a video or an image
    return missing


def _check_dates(data: ProjectCreate) -> None:
    if data.ongoing and data.finished_on is not None:
        raise AppError(422, "invalid_dates", "An ongoing project has no finish date")
    if data.started_on and data.finished_on and data.finished_on < data.started_on:
        raise AppError(422, "invalid_dates", "The finish date is before the start date")


async def create_project(
    session: AsyncSession,
    storage: Storage,
    github: GitHub,
    data: ProjectCreate,
    owner_id: uuid.UUID,
) -> Project:
    """Checks everything, moves the files out of the temporary folder, writes the row for its
    owner. `owner_id` is a plain value on purpose: a slug clash rolls the session back, which
    expires every object in it, the logged-in user included."""
    missing = missing_fields(data)
    if missing:
        raise AppError(422, "project_incomplete", f"Missing: {', '.join(missing)}")
    _check_dates(data)
    if sum(d is not None for d in (data.video, data.image, data.youtube_id)) > 1:
        raise AppError(422, "demo_conflict", "Give one demo: a video, an image or a YouTube video")
    demo = data.video or data.image  # None for a YouTube demo: it has no file
    assert data.repo_url is not None  # checked by missing_fields
    kind = "video" if data.video else "image"

    if demo:
        if not TEMP_KEYS[kind].fullmatch(demo.key):
            raise AppError(
                422, "upload_key_invalid", f"This {kind} was not uploaded through this page"
            )
        stored = await checked_upload(storage, kind, demo.key)
        if stored is None:
            raise AppError(
                422, "upload_missing", f"The {kind} is missing or not allowed, upload it again"
            )
    # The first frame is a nice-to-have: without a valid one the project is saved without it.
    # An image has none: it is its own poster.
    poster_ok = (
        data.video and data.poster_key and await checked_upload(storage, "poster", data.poster_key)
    )

    # The repository is required; its link is read by the server, not the browser.
    snapshot = await preview_repo(github, data.repo_url)

    project_id = uuid.uuid4()
    poster_key = f"posters/{project_id}/{uuid.uuid4().hex}.jpg" if poster_ok else None
    copies: list[str] = []
    try:
        if demo:
            folder = FINAL_FOLDERS["video" if data.video else "poster"]
            ext = FILE_EXTENSIONS[stored.content_type]
            demo_key = f"{folder}/{project_id}/{uuid.uuid4().hex}.{ext}"
            await storage.copy(demo.key, demo_key)
            copies.append(demo_key)
        if poster_key:
            await storage.copy(data.poster_key, poster_key)
            copies.append(poster_key)
        fields = data.model_dump(exclude={"video", "image", "poster_key", "repo_url"})
        if data.video:
            demo_columns = {
                "video_key": demo_key,
                "video_file_name": data.video.file_name,
                "video_content_type": stored.content_type,
                "video_size": stored.size,
                "video_duration_seconds": data.video.duration_seconds,
                "poster_key": poster_key,
            }
        elif demo:
            demo_columns = {"poster_key": demo_key}  # no video columns: spec section 2
        else:
            demo_columns = {}  # YouTube: youtube_id is already in `fields`
        files = {
            **demo_columns,
            "repo_url": snapshot.html_url,
            "repo_snapshot": snapshot.model_dump(mode="json"),
            "owner_id": owner_id,
        }
        await _insert_with_free_slug(session, project_id, {**fields, **files})
    except Exception:
        await delete_quietly(storage, copies)  # no row, so the copies belong to nothing
        raise

    # Only after the try: once the row is committed its files must never be deleted, even if
    # reading it back fails.
    # Only a poster that passed the check: its key is client input and may name someone's file.
    temporary = ([demo.key] if demo else []) + ([data.poster_key] if poster_ok else [])
    await delete_quietly(storage, temporary)  # the lifecycle rule would remove them anyway
    # Read back fresh, with the owner and the server-set columns (created_at).
    query = with_owner().where(Project.id == project_id).execution_options(populate_existing=True)
    return (await session.scalars(query)).one()


async def _insert_with_free_slug(
    session: AsyncSession, project_id: uuid.UUID, values: dict
) -> Project:
    """Writes the row under a unique address (slug) made from the name: reflex, reflex-2, ..."""
    base = slugify(values["name"], replacements=SLUG_REPLACEMENTS, max_length=60) or "project"
    for attempt in range(1, 100):
        # A new object each time: a rolled-back object is no longer part of the session.
        project = Project(
            id=project_id,
            slug=base if attempt == 1 else f"{base}-{attempt}",
            published_at=datetime.now(UTC),
            **values,
        )
        session.add(project)
        try:
            await session.commit()
        except IntegrityError:
            # The unique constraint on slug is the guard, so two Renders at the same moment
            # cannot get the same address. Take the next number and try again.
            await session.rollback()
            continue
        return project
    raise AppError(409, "slug_unavailable", "Could not find a free address for this name")


# --- project page -------------------------------------------------------------------------------


async def get_published(session: AsyncSession, slug: str) -> Project:
    project = await session.scalar(with_owner().where(Project.slug == slug))
    if project is None:
        raise AppError(404, "project_not_found", "Project not found")
    return project


async def get_project_out(
    session: AsyncSession, storage: Storage, slug: str, viewer_id: uuid.UUID | None
) -> ProjectOut:
    project = await get_published(session, slug)
    marks = await marks_for(session, [project.id], viewer_id)
    texts = select(func.count()).where(Comment.project_id == project.id, Comment.body.is_not(None))
    return to_out(project, storage, marks[project.id], await session.scalar(texts) or 0)


async def get_published_video(session: AsyncSession, storage: Storage, slug: str) -> VideoOut:
    video = video_out(await get_published(session, slug), storage)
    if video is None:
        raise AppError(404, "video_not_found", "This project has no video")
    return video


# --- feed -----------------------------------------------------------------------------------


def _escaped(text: str) -> str:
    """The text for a LIKE pattern: % and _ typed by the person stay literal."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _like(text: str) -> str:
    """A LIKE pattern that matches the text anywhere."""
    return f"%{_escaped(text)}%"


async def list_published(
    session: AsyncSession,
    storage: Storage,
    category: str | None,
    q: str | None,
    limit: int,
    owner_id: uuid.UUID | None = None,
    viewer_id: uuid.UUID | None = None,
) -> Feed:
    """The newest projects first, optionally of one category and matching a search in the name,
    the short description or the technologies (case does not matter), or of one owner."""
    query = with_owner().order_by(Project.published_at.desc()).limit(limit)
    if owner_id:
        query = query.where(Project.owner_id == owner_id)
    if category:
        query = query.where(Project.category == category)
    if q and q.strip():
        pattern = _like(q.strip())
        query = query.where(
            or_(
                Project.name.ilike(pattern, escape="\\"),
                Project.short_description.ilike(pattern, escape="\\"),
                func.array_to_string(Project.languages, " ").ilike(pattern, escape="\\"),
                func.array_to_string(Project.tools, " ").ilike(pattern, escape="\\"),
            )
        )
    projects = (await session.scalars(query)).all()
    return Feed(items=await _cards(session, storage, projects, viewer_id))


def _poster_url(project: Project, storage: Storage) -> str | None:
    if project.youtube_id:  # no file of ours: YouTube's thumbnail, built from the checked ID
        return YOUTUBE_THUMBNAIL.format(project.youtube_id)
    return storage.presign_get(project.poster_key) if project.poster_key else None


async def _cards(
    session: AsyncSession,
    storage: Storage,
    projects: Sequence[Project],
    viewer_id: uuid.UUID | None,
) -> list[ProjectCard]:
    """The feed's cards for these projects, with fresh signed links and the viewer's marks."""
    marks = await marks_for(session, [p.id for p in projects], viewer_id)
    computed = {"demo_type", "poster_url", "preview_url", "owner", *Marks.model_fields}
    return [
        ProjectCard(
            **{f: getattr(p, f) for f in ProjectCard.model_fields if f not in computed},
            **marks[p.id].model_dump(),
            demo_type="video" if p.video_key else "youtube" if p.youtube_id else "image",
            poster_url=_poster_url(p, storage),
            preview_url=storage.presign_get(p.preview_key) if p.preview_key else None,
            owner=owner_out(p.owner, storage),
        )
        for p in projects
    ]


# --- profile ------------------------------------------------------------------------------------

PROFILE_LIMIT = 96  # the feed's own maximum


async def get_profile(
    session: AsyncSession, storage: Storage, username: str, viewer_id: uuid.UUID | None
) -> Profile:
    """A person and their projects, newest first, as the same cards the feed shows. An old
    username of an account answers with that account's profile, which carries its current name."""
    name = username.lower()
    user = await session.scalar(select(User).where(User.username == name))
    if user is None:
        user = await session.scalar(
            select(User).join(Username, Username.user_id == User.id).where(Username.name == name)
        )
    if user is None:
        raise AppError(404, "user_not_found", "No one has this username")
    feed = await list_published(
        session, storage, None, None, PROFILE_LIMIT, owner_id=user.id, viewer_id=viewer_id
    )
    person = ProfileUser(
        username=user.username,
        display_name=user.display_name,
        avatar_url=photo_url(user, storage),
        github_login=user.github_login,
        headline=user.headline,
        bio=user.bio,
        company=user.company,
        location=user.location,
        public_email=user.public_email,
        open_to_work=user.open_to_work,
        joined=user.created_at.strftime("%Y-%m"),
    )
    return Profile(user=person, projects=feed.items)


async def search_users(
    session: AsyncSession, storage: Storage, q: str, asker_id: uuid.UUID
) -> list[Owner]:
    """Up to five people for the @ list: the username, or any word of the display name, starts with
    `q` (case ignored). The asker is left out."""
    start = f"{_escaped(q)}%"
    match = or_(
        User.username.ilike(start, escape="\\"),
        User.display_name.ilike(start, escape="\\"),
        User.display_name.ilike(f"% {start}", escape="\\"),
    )
    users = await session.scalars(
        select(User).where(match, User.id != asker_id).order_by(User.username).limit(5)
    )
    return [owner_out(u, storage) for u in users]


# --- likes and saves ----------------------------------------------------------------------------


async def marks_for(
    session: AsyncSession, project_ids: list[uuid.UUID], viewer_id: uuid.UUID | None
) -> dict[uuid.UUID, Marks]:
    """Like counts, and the viewer's own likes and saves, for these projects: three queries
    whatever their number, one for a visitor."""
    counted = select(Like.project_id, func.count()).where(Like.project_id.in_(project_ids))
    counts = dict((await session.execute(counted.group_by(Like.project_id))).all())
    liked: set[uuid.UUID] = set()
    saved: set[uuid.UUID] = set()
    if viewer_id:
        liked = set(await session.scalars(_marked_by(Like, viewer_id, project_ids)))
        saved = set(await session.scalars(_marked_by(Save, viewer_id, project_ids)))
    return {
        i: Marks(like_count=counts.get(i, 0), liked_by_me=i in liked, saved_by_me=i in saved)
        for i in project_ids
    }


def _marked_by(
    table: type[Like | Save], user_id: uuid.UUID, project_ids: list[uuid.UUID]
) -> Select[tuple[uuid.UUID]]:
    return select(table.project_id).where(
        table.user_id == user_id, table.project_id.in_(project_ids)
    )


async def set_mark(
    session: AsyncSession, slug: str, kind: str, user_id: uuid.UUID, on: bool
) -> Marks:
    """Likes or saves the project for the person (on), or takes it back. Doing either twice
    changes nothing. The author may like their own project (Bek, 2026-12-06)."""
    project_id = (await get_published(session, slug)).id
    table = MARK_TABLES[kind]
    if on:
        row = {"user_id": user_id, "project_id": project_id}
        await session.execute(insert(table).values(row).on_conflict_do_nothing())
    else:
        mine = (table.user_id == user_id) & (table.project_id == project_id)
        await session.execute(delete(table).where(mine))
    await session.commit()
    return (await marks_for(session, [project_id], user_id))[project_id]


async def list_marked(
    session: AsyncSession, storage: Storage, kind: str, user_id: uuid.UUID
) -> Feed:
    """The projects the person liked or saved, the latest mark first. Only that person may ask
    (the router reads them from the login)."""
    table = MARK_TABLES[kind]
    # shortcut: only the newest 96 marks, no paging; add paging when someone has more.
    query = (
        with_owner()
        .join(table, table.project_id == Project.id)
        .where(table.user_id == user_id)
        .order_by(table.created_at.desc())
        .limit(PROFILE_LIMIT)
    )
    projects = (await session.scalars(query)).all()
    return Feed(items=await _cards(session, storage, projects, user_id))
