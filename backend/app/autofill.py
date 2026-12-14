"""Suggestions for the forms, read from GitHub by fixed rules (docs/specs/2026-12-07-autofill.md).

Nothing is stored: the browser puts the suggestions into the form and the person checks them.
A field GitHub has no usable value for stays None or empty, so the form keeps what it has.
"""

import re
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.accounts.dependencies import current_user
from app.accounts.schemas import PUBLIC_EMAIL
from app.catalog import (
    LANGUAGES_GROUP,
    LICENSES,
    MAX_LANGUAGES,
    MAX_TOOLS,
    PROFILE_LIMITS,
    TECH_CATALOG,
    TEXT_LIMITS,
)
from app.errors import AppError
from app.github import (
    GitHub,
    GitHubUnavailable,
    GitHubUser,
    RepoFacts,
    RepoSnapshot,
    get_github,
    parse_user_login,
)

router = APIRouter(prefix="/api/v1")
Repos = Annotated[GitHub, Depends(get_github)]


class ProfileSuggestions(BaseModel):
    display_name: str | None
    bio: str | None
    company: str | None
    location: str | None
    public_email: str | None
    avatar_url: str | None


class RepoSuggestions(BaseModel):
    name: str | None
    short_description: str | None
    license: str | None
    status: str | None
    languages: list[str]
    tools: list[str]
    deliverables: list[str]
    started_on: date | None


class RepoPreview(RepoSnapshot):
    suggestions: RepoSuggestions
    demo_images: list[str]  # README pictures that may become the demo, best first (at most 5)
    demo_youtube: str | None  # ID of a live YouTube video the README links through a picture


class GitHubUserLink(BaseModel):
    link: str = Field(max_length=200)


def _key(text: str) -> str:
    """'Next.js', 'nextjs' and 'NextJS' share one key; '+' and '#' stay (C++, C#)."""
    return re.sub(r"[^a-z0-9+#]", "", text.lower())


LANGUAGES = {_key(n): n for n, group, _ in TECH_CATALOG if group == LANGUAGES_GROUP}
TOOLS = {_key(n): n for n, group, _ in TECH_CATALOG if group != LANGUAGES_GROUP}
SUGGESTED_LICENSES = LICENSES.keys() - {"proprietary", "none"}


def _cut(text: str | None, limit: int) -> str | None:
    """Trimmed text of at most `limit` characters, cut at a word boundary; blank becomes None."""
    text = " ".join((text or "").split())  # a newline counts as a space
    if len(text) > limit:
        head = text[:limit]
        if text[limit] != " " and " " in head:
            head = head.rsplit(" ", 1)[0]
        text = head.strip()
    return text or None


def profile_suggestions(user: GitHubUser) -> ProfileSuggestions:
    email = (user.email or "").strip()
    return ProfileSuggestions(
        display_name=_cut(user.name, PROFILE_LIMITS["display_name"]),
        bio=_cut(user.bio, PROFILE_LIMITS["bio"]),
        company=_cut((user.company or "").strip().removeprefix("@"), PROFILE_LIMITS["company"]),
        location=_cut(user.location, PROFILE_LIMITS["location"]),
        public_email=(
            email
            if len(email) <= PROFILE_LIMITS["public_email"] and PUBLIC_EMAIL.fullmatch(email)
            else None
        ),
        avatar_url=(user.avatar_url or "").strip() or None,
    )


def repo_suggestions(facts: RepoFacts) -> RepoSuggestions:
    by_size = sorted(facts.languages, key=facts.languages.__getitem__, reverse=True)
    languages = dict.fromkeys(LANGUAGES[k] for k in map(_key, by_size) if k in LANGUAGES)
    tools = dict.fromkeys(TOOLS[k] for k in map(_key, facts.topics) if k in TOOLS)
    return RepoSuggestions(
        name=_cut(facts.name, TEXT_LIMITS["name"]),
        short_description=_cut(facts.description, TEXT_LIMITS["short_description"]),
        license=facts.license if facts.license in SUGGESTED_LICENSES else None,
        status="archived" if facts.archived else None,
        languages=list(languages)[:MAX_LANGUAGES],
        tools=list(tools)[:MAX_TOOLS],
        deliverables=["source_code"],
        started_on=facts.created_at.date(),
    )


@router.post("/autofill/github-user", dependencies=[Depends(current_user)])
async def github_user(body: GitHubUserLink, github: Repos) -> ProfileSuggestions:
    login = parse_user_login(body.link)
    if login is None:
        raise AppError(422, "github_link_invalid", "Use a link like https://github.com/username")
    try:
        user = await github.fetch_user(login)
    except GitHubUnavailable as exc:
        raise AppError(502, "github_unavailable", "GitHub did not answer, try again") from exc
    if user is None:
        raise AppError(
            422,
            "github_user_not_found",
            f"GitHub has no account named {login}. Check the spelling.",
        )
    return profile_suggestions(user)
