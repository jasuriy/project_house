"""Business rules for comments on project pages and the notifications they cause
(docs/specs/2026-12-17-comments.md). A function here that changes data commits it itself, except
`retire`, which callers run inside their own transaction."""

import re
import uuid
from collections import defaultdict
from datetime import UTC, datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.accounts.models import User
from app.config import admin_ids
from app.errors import AppError
from app.projects.models import Comment, Notification, Project
from app.projects.schemas import (
    CommentIn,
    CommentList,
    CommentOut,
    NotificationList,
    NotificationOut,
    NotificationProject,
)
from app.projects.service import get_published, owner_out
from app.storage import Storage

MAX_MENTIONS = 10
PREVIEW_LENGTH = 140
NOTIFICATIONS_SHOWN = 20
# @name where the @ is at the start or follows a character that cannot be part of a username (so
# the "@techsphere.com" in an email is no mention). The name follows USERNAME_PATTERN (3-30,
# [a-z0-9-], no hyphen at either end) and may not run into more letters or digits.
MENTION = re.compile(r"(?<![A-Za-z0-9-])@([A-Za-z0-9][A-Za-z0-9-]{1,28}[A-Za-z0-9])(?![A-Za-z0-9])")


def _may_delete(
    viewer_id: uuid.UUID | None, author_id: uuid.UUID | None, owner_id: uuid.UUID
) -> bool:
    """The author, the project owner and the admin may delete a comment."""
    return viewer_id is not None and (
        viewer_id in (author_id, owner_id) or viewer_id in admin_ids()
    )


def _out(
    comment: Comment,
    author: User | None,
    owner_id: uuid.UUID,
    viewer_id: uuid.UUID | None,
    storage: Storage,
) -> CommentOut:
    placeholder = comment.body is None
    return CommentOut(
        id=comment.id,
        parent_id=comment.parent_id,
        author=owner_out(author, storage) if author else None,
        body=comment.body,
        mentions=comment.mentions,
        created_at=comment.created_at,
        can_delete=not placeholder and _may_delete(viewer_id, comment.author_id, owner_id),
    )


async def list_comments(
    session: AsyncSession, storage: Storage, slug: str, viewer_id: uuid.UUID | None
) -> CommentList:
    # shortcut: no paging; add it when a project passes a few hundred comments.
    project = await get_published(session, slug)
    rows = await session.execute(
        select(Comment, User)
        .outerjoin(User, User.id == Comment.author_id)
        .where(Comment.project_id == project.id)
        .order_by(Comment.created_at, Comment.id)
    )
    tops: list[CommentOut] = []
    replies: defaultdict[uuid.UUID, list[CommentOut]] = defaultdict(list)
    for comment, author in rows:
        out = _out(comment, author, project.owner_id, viewer_id, storage)
        (replies[comment.parent_id] if comment.parent_id else tops).append(out)
    return CommentList(items=[c for top in reversed(tops) for c in (top, *replies[top.id])])


async def _mentioned(session: AsyncSession, body: str) -> list[User]:
    """The accounts the body names with @, in the order named, at most MAX_MENTIONS."""
    names = list(dict.fromkeys(name.lower() for name in MENTION.findall(body)))
    found = {
        u.username: u for u in await session.scalars(select(User).where(User.username.in_(names)))
    }
    return [found[name] for name in names if name in found][:MAX_MENTIONS]


async def add_comment(
    session: AsyncSession, storage: Storage, slug: str, data: CommentIn, writer: User
) -> CommentOut:
    """Writes a comment or a reply, and tells the top comment's author and the people named."""
    project = await get_published(session, slug)
    parent = None
    if data.parent_id:
        parent = await session.scalar(
            select(Comment).where(Comment.id == data.parent_id, Comment.project_id == project.id)
        )
        if parent is None:
            raise AppError(404, "comment_not_found", "Comment not found")
        if parent.parent_id is not None:
            raise AppError(422, "reply_to_reply", "Reply to the top comment of the thread")
    mentioned = await _mentioned(session, data.body)
    comment = Comment(
        project_id=project.id,
        parent_id=data.parent_id,
        author_id=writer.id,
        body=data.body,
        mentions=[u.username for u in mentioned],
    )
    session.add(comment)
    await session.flush()
    # Not told: the writer, a top comment's gone author (None), or anyone twice.
    told: set[uuid.UUID | None] = {writer.id, None}
    news = [("reply", parent.author_id)] if parent else []
    news += [("mention", u.id) for u in mentioned]
    for kind, user_id in news:
        if user_id not in told:
            told.add(user_id)
            session.add(
                Notification(user_id=user_id, actor_id=writer.id, comment_id=comment.id, kind=kind)
            )
    await session.commit()
    await session.refresh(comment)  # created_at is set by the database
    return _out(comment, writer, project.owner_id, writer.id, storage)


async def retire(session: AsyncSession, ids: list[uuid.UUID]) -> None:
    """Deletes these comments by rule 5: one without replies goes; a top comment that still has
    replies becomes a placeholder; a placeholder that loses its last reply goes too. Does not
    commit. A placeholder's notifications are removed here: the row stays, so CASCADE does not."""
    if not ids:
        return
    reply = aliased(Comment)
    has_reply = select(reply.id).where(reply.parent_id == Comment.id).exists()
    # Replies first, so a top comment is judged by the replies that are left.
    gone = await session.scalars(
        delete(Comment)
        .where(Comment.id.in_(ids), Comment.parent_id.is_not(None))
        .returning(Comment.parent_id)
    )
    parents = list(gone)
    tops = (Comment.id.in_(ids), Comment.parent_id.is_(None))
    await session.execute(delete(Comment).where(*tops, ~has_reply))
    await session.execute(
        update(Comment).where(*tops).values(body=None, author_id=None, mentions=[])
    )
    await session.execute(delete(Notification).where(Notification.comment_id.in_(ids)))
    await session.execute(
        delete(Comment).where(Comment.id.in_(parents), Comment.body.is_(None), ~has_reply)
    )


async def delete_comment(session: AsyncSession, comment_id: uuid.UUID, person: User) -> None:
    row = (
        await session.execute(
            select(Comment.author_id, Comment.body, Project.owner_id)
            .join(Project, Project.id == Comment.project_id)
            .where(Comment.id == comment_id)
        )
    ).one_or_none()
    if row is None or row.body is None:  # a placeholder is already deleted
        raise AppError(404, "comment_not_found", "Comment not found")
    if not _may_delete(person.id, row.author_id, row.owner_id):
        raise AppError(403, "not_allowed", "Only the author, the project owner or the admin can")
    await retire(session, [comment_id])
    await session.commit()


# --- notifications ------------------------------------------------------------------------------


async def unread(session: AsyncSession, user_id: uuid.UUID) -> tuple[int, datetime | None]:
    """How many notifications the person has not read, and when the newest of them was made."""
    row = await session.execute(
        select(func.count(), func.max(Notification.created_at)).where(
            Notification.user_id == user_id, Notification.read_at.is_(None)
        )
    )
    count, newest = row.one()
    return count, newest


async def list_notifications(
    session: AsyncSession, storage: Storage, person: User
) -> NotificationList:
    actor = aliased(User)
    rows = await session.execute(
        select(Notification, actor, Comment.body, Project.slug, Project.name)
        .join(actor, actor.id == Notification.actor_id)
        .join(Comment, Comment.id == Notification.comment_id)
        .join(Project, Project.id == Comment.project_id)
        .where(Notification.user_id == person.id)
        .order_by(Notification.created_at.desc(), Notification.id)
        .limit(NOTIFICATIONS_SHOWN)
    )
    leading_me = re.compile(rf"^@{re.escape(person.username)}(?![A-Za-z0-9])\s*", re.IGNORECASE)
    items = [
        NotificationOut(
            id=n.id,
            kind=n.kind,
            actor=owner_out(who, storage),
            project=NotificationProject(slug=slug, name=name),
            comment_id=n.comment_id,
            preview=leading_me.sub("", body or "")[:PREVIEW_LENGTH],
            created_at=n.created_at,
            read=n.read_at is not None,
        )
        for n, who, body, slug, name in rows
    ]
    return NotificationList(unread=(await unread(session, person.id))[0], items=items)


async def mark_all_read(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(
        update(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(UTC))
    )
    await session.commit()
