"""The admin routes (/api/v1/admin): every user and project, and deleting either.

Only accounts listed in ADMIN_USER_IDS get in; everyone else gets the 404 of an unknown address
(accounts/dependencies.py: current_admin). The routes are left out of /openapi.json. Their answer
shapes are their own, because they carry the login email, which no other answer may.
"""

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.dependencies import current_admin
from app.accounts.models import User
from app.accounts.service import photo_url
from app.db import get_session
from app.errors import AppError
from app.projects import comments
from app.projects.models import Comment, Project
from app.storage import Storage, get_storage
from app.uploads import delete_quietly

router = APIRouter(
    prefix="/api/v1/admin", include_in_schema=False, dependencies=[Depends(current_admin)]
)

DbSession = Annotated[AsyncSession, Depends(get_session)]
Files = Annotated[Storage, Depends(get_storage)]
Admin = Annotated[User, Depends(current_admin)]

# No pagination for now (a handful of users): a list holds at most this many rows, newest first.
LIST_LIMIT = 1000

PROJECT_FILE_KEYS = (Project.video_key, Project.poster_key, Project.preview_key)


class AdminUser(BaseModel):
    id: uuid.UUID
    username: str
    display_name: str
    email: str  # the login email: only the admin ever sees it
    created_at: datetime
    github_login: str | None
    avatar_url: str | None  # same as the profile: a signed link, else the stored address
    project_count: int


class AdminProject(BaseModel):
    id: uuid.UUID
    slug: str
    name: str | None
    owner_username: str
    published_at: datetime
    status: str | None


def _kept(keys: list[str | None]) -> list[str]:
    return [key for key in keys if key]


@router.get("/users")
async def list_users(session: DbSession, storage: Files) -> list[AdminUser]:
    # One query: the project count comes from a left join, so people without projects show 0. The
    # whole user row is read so the profile's own photo_url() can pick the photo; signing a link is
    # local (no network), so doing it per row is cheap.
    rows = await session.execute(
        select(User, func.count(Project.id))
        .join(Project, Project.owner_id == User.id, isouter=True)
        .group_by(User.id)
        .order_by(User.created_at.desc(), User.id)
        .limit(LIST_LIMIT)
    )
    return [
        AdminUser(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            email=user.email,
            created_at=user.created_at,
            github_login=user.github_login,
            avatar_url=photo_url(user, storage),
            project_count=project_count,
        )
        for user, project_count in rows
    ]


@router.get("/projects")
async def list_projects(session: DbSession) -> list[AdminProject]:
    rows = await session.execute(
        select(
            Project.id,
            Project.slug,
            Project.name,
            User.username.label("owner_username"),
            Project.published_at,
            Project.status,
        )
        .join(User, User.id == Project.owner_id)
        .order_by(Project.published_at.desc(), Project.id)
        .limit(LIST_LIMIT)
    )
    return [AdminProject(**row) for row in rows.mappings()]


@router.delete("/projects/{project_id}", status_code=204)
async def delete_project(project_id: uuid.UUID, session: DbSession, storage: Files) -> None:
    deleted = await session.execute(
        delete(Project).where(Project.id == project_id).returning(*PROJECT_FILE_KEYS)
    )
    keys = deleted.one_or_none()
    if keys is None:
        raise AppError(404, "not_found", "No such project")
    await session.commit()
    # After the commit: a failed file clean-up must not bring the project back.
    await delete_quietly(storage, _kept(list(keys)))


@router.delete("/users/{user_id}", status_code=204)
async def delete_user(user_id: uuid.UUID, admin: Admin, session: DbSession, storage: Files) -> None:
    if user_id == admin.id:
        raise AppError(409, "cannot_delete_self", "The admin cannot delete their own account")
    photo = (await session.execute(select(User.avatar_key).where(User.id == user_id))).one_or_none()
    if photo is None:
        raise AppError(404, "not_found", "No such user")

    # One transaction. Projects go first (they reference their owner with RESTRICT); deleting the
    # user then takes their sessions and usernames along (CASCADE), which frees the usernames. The
    # file keys are plain values read before the rows are gone.
    project_keys = await session.execute(
        delete(Project).where(Project.owner_id == user_id).returning(*PROJECT_FILE_KEYS)
    )
    keys = [key for row in project_keys for key in row] + list(photo)
    # Their comments follow the same rule as a deleted comment, before the row (and the author
    # link) goes.
    await comments.retire(
        session, list(await session.scalars(select(Comment.id).where(Comment.author_id == user_id)))
    )
    await session.execute(delete(User).where(User.id == user_id))
    await session.commit()
    await delete_quietly(storage, _kept(keys))


# Must stay the LAST route. A request that matches no route above (another method on a real path, a
# path that does not exist) lands here and gets the 404 of an unknown address. Without it, Starlette
# would answer 405 for a wrong method, which shows the route exists.
@router.api_route(
    "/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False
)
async def unknown_admin_address() -> None:
    raise AppError(404, "not_found", "Not Found")
