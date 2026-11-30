"""Request and response shapes for accounts. Values are cleaned here (trimmed, lowercased) and
checked against the rules in the accounts spec (docs/specs/2026-11-27-accounts.md)."""

import re
import unicodedata
import uuid
from datetime import datetime
from typing import Annotated

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    Field,
    ValidationInfo,
    field_validator,
)

from app.catalog import PROFILE_LIMITS, RESERVED_USERNAMES, USERNAME_PATTERN

USERNAME = re.compile(USERNAME_PATTERN)
# Only the shape: something@domain.tld. Whether the address is real is checked later (A2).
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# The public email becomes a mailto: link, so it gets a stricter shape than the login email, which
# lets "?", "&", "#", "," and "%" through (me@x.io?bcc=... would add recipients and text to a
# visitor's mail). Before the @: letters, digits and . _ + - , with no dot at the start or end and
# none twice in a row; after it: at least two dot-separated labels of letters, digits and hyphens,
# each starting and ending with a letter or digit. ASCII only. (Written so that no part can match
# the same text two ways, which keeps a long refused input fast.)
_LABEL = r"[A-Za-z0-9]+(?:-+[A-Za-z0-9]+)*"
PUBLIC_EMAIL = re.compile(rf"[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*@{_LABEL}(?:\.{_LABEL})+")


def _trim_lower(value: object) -> object:
    return value.strip().lower() if isinstance(value, str) else value


def _trim(value: object) -> object:
    return value.strip() if isinstance(value, str) else value


def _check_username(value: str) -> str:
    if not USERNAME.match(value):
        raise ValueError(
            "use 3-30 lowercase letters, digits or hyphens, starting and ending with a letter "
            "or digit"
        )
    if value in RESERVED_USERNAMES:
        raise ValueError("this username is reserved")
    return value


def _check_email(value: str) -> str:
    if not EMAIL.match(value):
        raise ValueError("enter an email address like name@example.com")
    return value


def _check_public_email(value: str | None) -> str | None:
    if value is not None and not PUBLIC_EMAIL.fullmatch(value):
        raise ValueError("enter an email address like name@example.com")
    return value


def _clean_text(value: object) -> object:
    """One line of plain text: control characters removed, every run of whitespace (new lines
    included) becomes one space, trimmed. Nothing left means no value (None)."""
    if not isinstance(value, str):
        return value
    kept = "".join(c for c in value if c.isspace() or unicodedata.category(c) != "Cc")
    return " ".join(kept.split()) or None


def _trim_or_none(value: object) -> object:
    return (value.strip() or None) if isinstance(value, str) else value


def _longest(field: str) -> AfterValidator:
    """Checks a field against its limit in the catalog; runs after the value is cleaned."""
    limit = PROFILE_LIMITS[field]

    def check(value: str | None) -> str | None:
        if value is not None and len(value) > limit:
            raise ValueError(f"use at most {limit} characters")
        return value

    return AfterValidator(check)


Username = Annotated[str, BeforeValidator(_trim_lower), AfterValidator(_check_username)]
Email = Annotated[
    str, BeforeValidator(_trim_lower), Field(max_length=254), AfterValidator(_check_email)
]
DisplayName = Annotated[
    str, BeforeValidator(_trim), Field(min_length=1, max_length=PROFILE_LIMITS["display_name"])
]
ProfileText = Annotated[str | None, BeforeValidator(_clean_text)]
# Not trimmed: spaces are part of a password.
Password = Annotated[str, Field(min_length=8, max_length=128)]


class SignUp(BaseModel):
    display_name: DisplayName
    username: Username
    email: Email
    password: Password


class ProfileEdit(BaseModel):
    """The whole Edit profile form; every field is sent every time (null or "" clears a text)."""

    display_name: DisplayName
    # Optional: null or absent keeps the current username. A form opened before a rename in another
    # tab must not move the address back, and a page from before Part C does not send it at all.
    username: Username | None = None
    headline: Annotated[ProfileText, _longest("headline")]
    bio: Annotated[ProfileText, _longest("bio")]
    company: Annotated[ProfileText, _longest("company")]
    location: Annotated[ProfileText, _longest("location")]
    # Trimmed and kept as typed (not lowercased).
    public_email: Annotated[
        str | None,
        BeforeValidator(_trim_or_none),
        _longest("public_email"),
        AfterValidator(_check_public_email),
    ]
    open_to_work: bool
    # The photo and banner, all optional: absent keeps the current image, so a stale tab or an
    # older page never drops one. An upload is the temporary key from an upload link; remove
    # clears the image. The *_remove flags come first so the upload checks can read them.
    photo_remove: bool = False
    photo_upload: str | None = Field(default=None, max_length=300)
    banner_remove: bool = False
    banner_upload: str | None = Field(default=None, max_length=300)

    @field_validator("photo_upload", "banner_upload")
    @classmethod
    def _not_with_remove(cls, value: str | None, info: ValidationInfo) -> str | None:
        remove = info.data.get(info.field_name.replace("_upload", "_remove"))
        if value is not None and remove:
            raise ValueError("send a new image or remove it, not both")
        return value


class LogIn(BaseModel):
    # Not checked against the sign-up rules: a wrong value is just a failed login.
    email: Annotated[str, BeforeValidator(_trim_lower), Field(max_length=254)]
    password: Annotated[str, Field(max_length=128)]


class Me(BaseModel):
    """The logged-in person, as their own browser sees them."""

    id: uuid.UUID
    username: str
    display_name: str
    email: str
    github_login: str | None
    avatar_url: str | None  # the uploaded photo as a signed link, else the stored address
    banner_url: str | None  # signed link, or None without a banner
    headline: str | None
    bio: str | None
    company: str | None
    location: str | None
    public_email: str | None
    open_to_work: bool
    created_at: datetime
