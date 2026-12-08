"""The account tables: people, their login sessions, and failed logins (for the login limit)."""

import uuid
from datetime import date, datetime

from sqlalchemy import BigInteger, ForeignKey, Identity, LargeBinary, Text, false, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # The profile address (/u/<username>); always lowercase.
    username: Mapped[str] = mapped_column(Text, unique=True)
    display_name: Mapped[str] = mapped_column(Text)
    # Always stored lowercase, so one address cannot hold two accounts.
    email: Mapped[str] = mapped_column(Text, unique=True)
    # The argon2id hash, never the password. Empty for an account made with GitHub only.
    password_hash: Mapped[str | None] = mapped_column(Text)
    github_id: Mapped[int | None] = mapped_column(BigInteger, unique=True)
    github_login: Mapped[str | None] = mapped_column(Text)
    # avatar_url keeps a GitHub address or a site path; the photo the person uploaded (avatar_key,
    # a key in R2) wins over it when set. Never sent as it is: the API turns the key into a signed
    # link.
    avatar_url: Mapped[str | None] = mapped_column(Text)
    avatar_key: Mapped[str | None] = mapped_column(Text)
    # Profile details the person writes on the Edit profile page; all optional and public.
    headline: Mapped[str | None] = mapped_column(Text)
    bio: Mapped[str | None] = mapped_column(Text)
    company: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str | None] = mapped_column(Text)
    # Shown on the profile as a mailto link; not the login email.
    public_email: Mapped[str | None] = mapped_column(Text)
    open_to_work: Mapped[bool] = mapped_column(server_default=false())
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Username(Base):
    """Every username an account has ever held, the current one included. The primary key makes a
    name belong to one account for good: nobody else can take it after a rename, and two people
    claiming one name at the same moment cannot both get it (the database refuses the second)."""

    __tablename__ = "usernames"

    name: Mapped[str] = mapped_column(Text, primary_key=True)
    # CASCADE is deliberate (Bek, 2026-11-30): when the admin deletes an account, its names are
    # freed and can be taken again. Nobody else can take a name while the account exists.
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Session(Base):
    """One logged-in browser. Only the SHA-256 of the cookie's token is kept."""

    __tablename__ = "sessions"

    token_hash: Mapped[bytes] = mapped_column(LargeBinary, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    expires_at: Mapped[datetime]


class LoginFailure(Base):
    """One wrong password for an email; recent rows decide whether the email is locked."""

    __tablename__ = "login_failures"

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    email: Mapped[str] = mapped_column(Text, index=True)
    failed_at: Mapped[datetime] = mapped_column(server_default=func.now())


class AiDraft(Base):
    """How many AI drafts (README reader calls) an account asked for on one UTC day; the daily
    limit is checked against it before the model is called."""

    __tablename__ = "ai_drafts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    day: Mapped[date] = mapped_column(primary_key=True)
    count: Mapped[int]
