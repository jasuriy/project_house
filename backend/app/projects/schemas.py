"""The API contract: what each project endpoint accepts and returns."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
)

from app import catalog
from app.github import RepoSnapshot
from app.youtube import VIDEO_ID_PATTERN


def _blank_to_none(value: object) -> object:
    """An emptied text field is stored as "no value", not as an empty string."""
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def _text(limit_key: str) -> object:
    limited = Annotated[str, StringConstraints(max_length=catalog.TEXT_LIMITS[limit_key])]
    return Annotated[limited | None, BeforeValidator(_blank_to_none)]


def _one_of(options: dict[str, str]) -> AfterValidator:
    def check(value: str | None) -> str | None:
        if value is not None and value not in options:
            raise ValueError(f"must be one of: {', '.join(options)}")
        return value

    return AfterValidator(check)


def _unique(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))  # drop repeats, keep the order


def _choices(options: dict[str, str]) -> object:
    item = Annotated[str, _one_of(options)]
    return Annotated[list[item], AfterValidator(_unique)]


TechName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=catalog.MAX_TECH_NAME)
]


def _tech_list(most: int) -> object:
    return Annotated[
        list[TechName], Field(max_length=most), AfterValidator(catalog.canonical_tech_names)
    ]


class VideoUpload(BaseModel):
    """The demo video the browser already uploaded to the temporary folder."""

    key: str = Field(max_length=300)
    file_name: str | None = Field(default=None, max_length=200)
    duration_seconds: float | None = Field(default=None, ge=0)


class ImageUpload(BaseModel):
    """The demo image the browser already uploaded to the temporary folder."""

    key: str = Field(max_length=300)
    file_name: str | None = Field(default=None, max_length=200)


class ProjectCreate(BaseModel):
    """Everything on the upload page, sent once when Render is pressed.

    Required fields may arrive empty here: the service answers with the full list of what is
    missing (project_incomplete) instead of one validation error at a time.
    """

    model_config = ConfigDict(extra="forbid")

    name: _text("name") = None
    short_description: _text("short_description") = None
    project_type: Annotated[str | None, _one_of(catalog.PROJECT_TYPES)] = None
    category: Annotated[str | None, _one_of(catalog.CATEGORIES)] = None
    problem: _text("problem") = None
    outcome: _text("outcome") = None
    languages: _tech_list(catalog.MAX_LANGUAGES) = []
    tools: _tech_list(catalog.MAX_TOOLS) = []
    deliverables: _choices(catalog.DELIVERABLES) = []
    license: Annotated[str | None, _one_of(catalog.LICENSES)] = None
    status: Annotated[str | None, _one_of(catalog.STATUSES)] = None
    how_it_works: _text("how_it_works") = None
    started_on: date | None = None
    finished_on: date | None = None
    ongoing: bool = False
    # One demo: a video, an image or a YouTube video, never two (the service answers 422).
    video: VideoUpload | None = None
    image: ImageUpload | None = None
    youtube_id: str | None = Field(default=None, pattern=VIDEO_ID_PATTERN)
    poster_key: str | None = Field(default=None, max_length=300)
    # Required like the others (an empty box counts as missing); the DB column stays nullable for
    # projects made before the repository became required.
    repo_url: Annotated[
        Annotated[str, StringConstraints(max_length=300)] | None, BeforeValidator(_blank_to_none)
    ] = None


class UploadRequest(BaseModel):
    content_type: str = Field(max_length=100)
    size: int = Field(gt=0)


class UploadTicket(BaseModel):
    """Where and how the browser uploads the file: a PUT to upload_url with these headers."""

    upload_url: str
    key: str
    headers: dict[str, str]


class RepoLink(BaseModel):
    url: str = Field(max_length=300)


class DemoImageRequest(BaseModel):
    """README picture addresses from /repos/preview; the server checks each one again."""

    urls: Annotated[list[Annotated[str, StringConstraints(max_length=500)]], Field(max_length=5)]


class DemoImageOut(BaseModel):
    """A README picture now waiting in the temporary folder, to be sent as `image` on Render."""

    key: str
    url: str
    content_type: str
    size: int
    file_name: str


class VideoOut(BaseModel):
    url: str
    poster_url: str | None
    file_name: str | None
    content_type: str | None
    size: int | None
    duration_seconds: float | None


class Owner(BaseModel):
    """Who published a project, as everyone may see it (no email, no id)."""

    model_config = ConfigDict(from_attributes=True)

    username: str
    display_name: str
    avatar_url: str | None


class Marks(BaseModel):
    """Likes on a project, counted for everyone, and whether the person asking liked or saved it
    (false for a visitor). How many people saved it is never shown."""

    like_count: int
    liked_by_me: bool
    saved_by_me: bool


class ProjectOut(Marks):
    id: uuid.UUID
    slug: str
    published_at: datetime
    name: str | None
    short_description: str | None
    project_type: str | None
    category: str | None
    problem: str | None
    outcome: str | None
    languages: list[str]
    tools: list[str]
    deliverables: list[str]
    license: str | None
    status: str | None
    how_it_works: str | None
    started_on: date | None
    finished_on: date | None
    ongoing: bool
    video: VideoOut | None
    image_url: str | None  # the demo image (signed link); None when the demo is a video or empty
    youtube_id: str | None  # the demo when it is a YouTube video
    repo_url: str | None
    repo: RepoSnapshot | None
    owner: Owner
    comment_count: int  # comments with text, replies included; deleted ones are not counted
    created_at: datetime
    updated_at: datetime


class ProjectCard(Marks):
    """One project in the feed: what its card shows, with fresh signed links to the first frame and
    to the short preview the card plays (None until the preview exists)."""

    slug: str
    name: str | None
    short_description: str | None
    project_type: str | None
    category: str | None
    status: str | None
    languages: list[str]
    tools: list[str]
    # image: no video, the card shows the picture itself; youtube: poster_url is YouTube's thumbnail
    demo_type: Literal["video", "image", "youtube"]
    poster_url: str | None
    preview_url: str | None
    published_at: datetime
    owner: Owner


class Feed(BaseModel):
    items: list[ProjectCard]


class ProfileUser(Owner):
    """The person on a profile page (/u/<username>): public fields only, no email, no id, and only
    the month they joined ("2026-03"), not the moment they signed up."""

    github_login: str | None
    headline: str | None
    bio: str | None
    company: str | None
    location: str | None
    public_email: str | None  # the only email shown; never the login email
    open_to_work: bool
    joined: str


class Profile(BaseModel):
    user: ProfileUser
    projects: list[ProjectCard]


class CommentIn(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    parent_id: uuid.UUID | None = None


class CommentOut(BaseModel):
    """One comment. A placeholder ("Comment deleted") has no author and no body; an author who is
    gone from a comment that still has text is shown without a name."""

    id: uuid.UUID
    parent_id: uuid.UUID | None
    author: Owner | None
    body: str | None
    mentions: list[str]
    created_at: datetime
    can_delete: bool  # for the person asking


class CommentList(BaseModel):
    """Every thread: top comments newest first, each followed by its replies, oldest first."""

    items: list[CommentOut]


class NotificationProject(BaseModel):
    slug: str
    name: str | None


class NotificationOut(BaseModel):
    id: uuid.UUID
    kind: Literal["reply", "mention"]
    actor: Owner
    project: NotificationProject
    comment_id: uuid.UUID
    preview: str
    created_at: datetime
    read: bool


class NotificationList(BaseModel):
    unread: int  # all unread, not only those in `items`
    items: list[NotificationOut]
