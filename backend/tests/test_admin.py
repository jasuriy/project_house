"""The admin routes (/api/v1/admin): who gets in, the two lists, deleting a project or a user, and
the ADMIN_USER_IDS setting. R2 is the fake storage of tests/fakes.py: it is never touched."""

import logging
import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import func, select

from app.accounts.models import Session, User, Username
from app.config import get_settings, parse_admin_ids
from app.db import SessionFactory
from app.main import app
from app.projects.models import Project
from tests.fakes import FakeStorage
from tests.test_username_change import make_account

# The logged-in client is ada (conftest.author); `admin` makes her the admin.
pytestmark = pytest.mark.usefixtures("author")

ADMIN = "/api/v1/admin"
NOW = datetime.now(UTC)


@pytest.fixture
def set_admins(monkeypatch: pytest.MonkeyPatch) -> Iterator[Callable[[str], None]]:
    """Sets ADMIN_USER_IDS the way the server reads it: from the environment, through the cached
    settings."""

    def setter(value: str) -> None:
        monkeypatch.setenv("ADMIN_USER_IDS", value)
        get_settings.cache_clear()

    yield setter
    get_settings.cache_clear()  # monkeypatch restores the environment after this


async def account_id(client: httpx.AsyncClient) -> str:
    return (await client.get("/api/v1/auth/me")).json()["id"]


@pytest.fixture
async def admin(client: httpx.AsyncClient, set_admins: Callable[[str], None]) -> str:
    """Makes the logged-in client (ada) the admin. Returns her id."""
    admin_id = await account_id(client)
    set_admins(admin_id)
    return admin_id


async def add_project(
    owner_id: str,
    slug: str,
    published_at: datetime = NOW,
    **columns: str | None,
) -> uuid.UUID:
    project_id = uuid.uuid4()
    async with SessionFactory() as db:
        db.add(
            Project(
                id=project_id,
                slug=slug,
                name=slug.title(),
                status="beta",
                published_at=published_at,
                owner_id=uuid.UUID(owner_id),
                **columns,
            )
        )
        await db.commit()
    return project_id


async def count(model: type) -> int:
    async with SessionFactory() as db:
        return await db.scalar(select(func.count()).select_from(model))


def store(storage: FakeStorage, *keys: str) -> None:
    for key in keys:
        storage.put(key, 10, "image/png")


# --- who gets in --------------------------------------------------------------------------------

ADMIN_CALLS = [
    ("GET", f"{ADMIN}/users"),
    ("GET", f"{ADMIN}/projects"),
    ("DELETE", f"{ADMIN}/projects/{uuid.uuid4()}"),
    ("DELETE", f"{ADMIN}/users/{uuid.uuid4()}"),
    ("DELETE", f"{ADMIN}/users/not-an-id"),  # a bad id must not give a 422 that shows the route
]


async def unknown_address(client: httpx.AsyncClient) -> httpx.Response:
    return await client.get("/api/v1/no-such-thing")


@pytest.mark.parametrize(("method", "path"), ADMIN_CALLS)
async def test_a_visitor_gets_the_answer_of_an_unknown_address(
    client: httpx.AsyncClient, set_admins: Callable[[str], None], method: str, path: str
) -> None:
    set_admins(await account_id(client))
    client.cookies.clear()

    response = await client.request(method, path)

    expected = await unknown_address(client)
    assert response.status_code == expected.status_code == 404
    assert response.json() == expected.json()
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize(("method", "path"), ADMIN_CALLS)
async def test_a_normal_user_gets_the_answer_of_an_unknown_address(
    client: httpx.AsyncClient, set_admins: Callable[[str], None], method: str, path: str
) -> None:
    other = await make_account("bob")
    set_admins(await account_id(client))  # ada is the admin, bob is not

    response = await other.request(method, path)
    await other.aclose()

    expected = await unknown_address(client)
    assert response.status_code == 404
    assert response.json() == expected.json()


@pytest.mark.parametrize("setting", ["", "   ", "not-an-id", ","])
async def test_nobody_is_admin_while_the_setting_has_no_valid_id(
    client: httpx.AsyncClient, set_admins: Callable[[str], None], setting: str
) -> None:
    set_admins(setting)

    for path in (f"{ADMIN}/users", f"{ADMIN}/projects"):
        response = await client.get(path)
        assert response.status_code == 404
        assert response.json() == (await unknown_address(client)).json()


async def test_the_default_setting_is_empty() -> None:
    assert get_settings().admin_user_ids == ""
    assert parse_admin_ids("") == frozenset()


LEAKY_CALLS = [
    ("POST", f"{ADMIN}/users"),  # a real path, wrong method: Starlette alone would say 405
    ("GET", f"{ADMIN}/projects/x"),
    ("PUT", f"{ADMIN}/users/x"),
    ("PATCH", f"{ADMIN}/projects"),
    ("GET", f"{ADMIN}/anything"),
    ("GET", f"{ADMIN}/users/x/y"),
]


@pytest.mark.parametrize(("method", "path"), LEAKY_CALLS)
async def test_wrong_methods_and_unknown_admin_paths_look_like_an_unknown_address(
    client: httpx.AsyncClient, set_admins: Callable[[str], None], method: str, path: str
) -> None:
    other = await make_account("bob")
    set_admins(await account_id(client))
    expected = await client.request(method, "/api/v1/nope" + path.removeprefix(ADMIN))
    assert expected.status_code == 404

    visitor = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers={"Origin": "http://test"},
    )
    answers = [await visitor.request(method, path), await other.request(method, path)]
    answers.append(await client.request(method, path))  # the admin too: nothing is hidden-but-open
    await visitor.aclose()
    await other.aclose()

    for response in answers:
        assert response.status_code == 404
        assert response.json() == expected.json()


async def test_the_real_admin_routes_still_work_with_the_catch_all(
    client: httpx.AsyncClient, admin: str
) -> None:
    project = await add_project(admin, "real")

    assert (await client.get(f"{ADMIN}/users")).status_code == 200
    assert (await client.get(f"{ADMIN}/projects")).status_code == 200
    assert (await client.delete(f"{ADMIN}/projects/{project}")).status_code == 204


# --- the setting --------------------------------------------------------------------------------

ID_A = "11111111-1111-1111-1111-111111111111"
ID_B = "22222222-2222-2222-2222-222222222222"
ID_C = "33333333-3333-3333-3333-333333333333"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (ID_A, {ID_A}),
        (f"{ID_A},{ID_B}", {ID_A, ID_B}),
        (f"  {ID_A} ,\n {ID_B}\n,", {ID_A, ID_B}),  # spaces, a newline, a trailing comma
        (f",,{ID_A},,", {ID_A}),
        (f"{ID_A.upper()}", {ID_A}),  # the case does not matter
        (f"{ID_A},{ID_A}", {ID_A}),
        (f"{ID_A},nonsense,{ID_C}", {ID_A, ID_C}),  # the bad item is skipped, the rest kept
        ("", set()),
        ("   \n  ", set()),
    ],
)
async def test_the_setting_is_split_on_commas(raw: str, expected: set[str]) -> None:
    assert parse_admin_ids(raw) == {uuid.UUID(i) for i in expected}


async def test_a_malformed_id_is_logged_without_its_text(caplog: pytest.LogCaptureFixture) -> None:
    secret_looking = "hunter2-not-a-uuid"

    with caplog.at_level(logging.WARNING, logger="app.config"):
        assert parse_admin_ids(f"{ID_B}, {secret_looking}") == {uuid.UUID(ID_B)}

    assert "ADMIN_USER_IDS item 2" in caplog.text
    assert secret_looking not in caplog.text


async def test_a_malformed_setting_does_not_stop_the_api(
    client: httpx.AsyncClient, set_admins: Callable[[str], None]
) -> None:
    set_admins("garbage,,,")

    assert (await client.get("/api/v1/projects")).status_code == 200


# --- the lists ----------------------------------------------------------------------------------


async def test_the_user_list_has_every_user_newest_first_with_counts_and_emails(
    client: httpx.AsyncClient, admin: str
) -> None:
    bob = await make_account("bob")
    carol = await make_account("carol")
    await add_project(admin, "one")
    await add_project(admin, "two")
    await add_project(await account_id(bob), "bobs")
    await bob.aclose()
    await carol.aclose()

    response = await client.get(f"{ADMIN}/users")

    assert response.status_code == 200
    users = response.json()
    assert [u["username"] for u in users] == ["carol", "bob", "ada"]
    assert [u["project_count"] for u in users] == [0, 1, 2]
    ada = users[2]
    assert set(ada) == {
        "id",
        "username",
        "display_name",
        "email",
        "created_at",
        "github_login",
        "avatar_url",
        "project_count",
    }
    assert ada["id"] == admin
    assert ada["email"] == "ada@example.com"
    assert ada["display_name"] == "Ada Author"
    assert ada["github_login"] is None
    assert users[0]["email"] == "carol@example.com"
    assert response.headers["cache-control"] == "no-store"


async def test_the_user_list_shows_each_photo_as_the_profile_does(
    client: httpx.AsyncClient, admin: str
) -> None:
    uploaded = await make_account("bob")
    github = await make_account("carol")
    async with SessionFactory() as db:
        bob = await db.scalar(select(User).where(User.username == "bob"))
        bob.avatar_key = "avatars/bob-secret-key.png"
        bob.avatar_url = "https://avatars.githubusercontent.com/u/1"  # the upload wins over it
        carol = await db.scalar(select(User).where(User.username == "carol"))
        carol.avatar_url = "https://avatars.githubusercontent.com/u/2"
        await db.commit()
    await uploaded.aclose()
    await github.aclose()

    response = await client.get(f"{ADMIN}/users")

    photos = {u["username"]: u["avatar_url"] for u in response.json()}
    assert photos == {
        "bob": "https://r2.test/download/avatars/bob-secret-key.png",
        "carol": "https://avatars.githubusercontent.com/u/2",
        "ada": None,
    }
    assert "avatar_key" not in response.text
    assert "avatars/bob-secret-key.png" in response.text  # only inside the signed link
    assert response.text.count("bob-secret-key") == 1


async def test_the_project_list_has_every_project_newest_first(
    client: httpx.AsyncClient, admin: str
) -> None:
    bob = await make_account("bob")
    old = await add_project(admin, "old", NOW - timedelta(days=2))
    new = await add_project(await account_id(bob), "new", NOW - timedelta(days=1))
    await bob.aclose()

    response = await client.get(f"{ADMIN}/projects")

    assert response.status_code == 200
    projects = response.json()
    assert [p["slug"] for p in projects] == ["new", "old"]
    assert set(projects[0]) == {"id", "slug", "name", "owner_username", "published_at", "status"}
    assert projects[0]["id"] == str(new)
    assert projects[1]["id"] == str(old)
    assert projects[0]["owner_username"] == "bob"
    assert projects[1]["owner_username"] == "ada"
    assert projects[0]["name"] == "New"
    assert projects[0]["status"] == "beta"


async def test_the_lists_are_empty_without_users_or_projects_beyond_the_admin(
    client: httpx.AsyncClient, admin: str
) -> None:
    assert (await client.get(f"{ADMIN}/projects")).json() == []
    assert len((await client.get(f"{ADMIN}/users")).json()) == 1


async def test_the_public_profile_still_never_shows_the_login_email(
    client: httpx.AsyncClient, admin: str
) -> None:
    body = (await client.get("/api/v1/users/ada")).text

    assert "ada@example.com" not in body


async def test_the_admin_routes_are_not_in_the_public_api_description(
    client: httpx.AsyncClient, admin: str
) -> None:
    response = await client.get("/openapi.json")

    paths = response.json()["paths"]
    assert "/api/v1/projects" in paths
    assert not [p for p in paths if p.startswith("/api/v1/admin")]


# --- deleting a project -------------------------------------------------------------------------


async def test_deleting_a_project_removes_the_row_and_its_files(
    client: httpx.AsyncClient, storage: FakeStorage, admin: str
) -> None:
    keys = ["videos/p/video.mp4", "posters/p/poster.jpg", "previews/p/preview.mp4"]
    store(storage, *keys, "videos/other/video.mp4")
    gone = await add_project(
        admin, "gone", video_key=keys[0], poster_key=keys[1], preview_key=keys[2]
    )
    await add_project(admin, "kept", video_key="videos/other/video.mp4")

    response = await client.delete(f"{ADMIN}/projects/{gone}")

    assert response.status_code == 204
    assert response.content == b""
    async with SessionFactory() as db:
        assert await db.scalar(select(Project.id).where(Project.id == gone)) is None
    assert await count(Project) == 1
    assert sorted(storage.deleted) == sorted(keys)
    assert list(storage.files) == ["videos/other/video.mp4"]


async def test_a_project_without_a_preview_deletes_only_the_files_it_has(
    client: httpx.AsyncClient, storage: FakeStorage, admin: str
) -> None:
    store(storage, "videos/p/video.mp4")
    project = await add_project(admin, "short", video_key="videos/p/video.mp4")

    response = await client.delete(f"{ADMIN}/projects/{project}")

    assert response.status_code == 204
    assert storage.deleted == ["videos/p/video.mp4"]


async def test_a_failed_file_clean_up_does_not_bring_the_project_back(
    client: httpx.AsyncClient, storage: FakeStorage, admin: str
) -> None:
    store(storage, "videos/p/video.mp4")
    project = await add_project(admin, "stuck", video_key="videos/p/video.mp4")
    storage.fail_deletes = True

    response = await client.delete(f"{ADMIN}/projects/{project}")

    assert response.status_code == 204
    assert await count(Project) == 0
    assert "videos/p/video.mp4" in storage.files  # left in the bucket; logged, not shown


async def test_deleting_an_unknown_project_is_a_404(client: httpx.AsyncClient, admin: str) -> None:
    response = await client.delete(f"{ADMIN}/projects/{uuid.uuid4()}")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


async def test_a_bad_project_id_is_a_validation_error_for_the_admin(
    client: httpx.AsyncClient, admin: str
) -> None:
    response = await client.delete(f"{ADMIN}/projects/not-an-id")

    assert response.status_code == 422


# --- deleting a user ----------------------------------------------------------------------------


async def test_deleting_a_user_removes_everything_of_theirs_and_frees_the_username(
    client: httpx.AsyncClient, storage: FakeStorage, admin: str
) -> None:
    bob = await make_account("bob")
    bob_id = await account_id(bob)
    first = ["videos/a/video.mp4", "posters/a/poster.jpg", "previews/a/preview.mp4"]
    second = ["videos/b/video.mp4", "posters/b/poster.jpg"]
    images = ["avatars/bob.png", "banners/bob.png"]
    store(storage, *first, *second, *images, "videos/ada/video.mp4", "avatars/ada.png")
    await add_project(
        bob_id, "first", video_key=first[0], poster_key=first[1], preview_key=first[2]
    )
    await add_project(bob_id, "second", video_key=second[0], poster_key=second[1])
    await add_project(admin, "adas", video_key="videos/ada/video.mp4")
    async with SessionFactory() as db:
        user = await db.get(User, uuid.UUID(bob_id))
        user.avatar_key, user.banner_key = images
        await db.commit()
    assert (await bob.get("/api/v1/auth/me")).status_code == 200

    response = await client.delete(f"{ADMIN}/users/{bob_id}")

    assert response.status_code == 204
    assert response.content == b""
    gone = uuid.UUID(bob_id)
    async with SessionFactory() as db:
        assert await db.scalar(select(User.id).where(User.id == gone)) is None
        assert await db.scalar(select(Project.id).where(Project.owner_id == gone)) is None
        assert await db.scalar(select(Session.user_id).where(Session.user_id == gone)) is None
        assert await db.scalar(select(Username.name).where(Username.user_id == gone)) is None
    # Only ada's account and project are left, with her files.
    assert await count(User) == 1
    assert await count(Project) == 1
    assert sorted(storage.deleted) == sorted([*first, *second, *images])
    assert sorted(storage.files) == ["avatars/ada.png", "videos/ada/video.mp4"]
    assert (await bob.get("/api/v1/auth/me")).status_code == 401  # the old login is dead
    await bob.aclose()

    # The username and the email are free again.
    again = await make_account("bob")
    assert (await again.get("/api/v1/auth/me")).json()["username"] == "bob"
    await again.aclose()


async def test_deleting_a_user_who_had_held_other_names_frees_them_all(
    client: httpx.AsyncClient, admin: str
) -> None:
    bob = await make_account("bob")
    bob_id = await account_id(bob)
    async with SessionFactory() as db:
        db.add(Username(name="old-bob", user_id=uuid.UUID(bob_id)))
        await db.commit()
    await bob.aclose()

    assert (await client.delete(f"{ADMIN}/users/{bob_id}")).status_code == 204

    async with SessionFactory() as db:
        names = set(await db.scalars(select(Username.name)))
    assert names == {"ada"}


async def test_the_admin_cannot_delete_themselves(
    client: httpx.AsyncClient, storage: FakeStorage, admin: str
) -> None:
    await add_project(admin, "mine", video_key="videos/mine/video.mp4")
    store(storage, "videos/mine/video.mp4")

    response = await client.delete(f"{ADMIN}/users/{admin}")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "cannot_delete_self"
    assert await count(User) == 1
    assert await count(Project) == 1
    assert storage.deleted == []


async def test_deleting_an_unknown_user_is_a_404(
    client: httpx.AsyncClient, storage: FakeStorage, admin: str
) -> None:
    response = await client.delete(f"{ADMIN}/users/{uuid.uuid4()}")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"
    assert await count(User) == 1
    assert storage.deleted == []


async def test_a_database_failure_deletes_nothing(
    client: httpx.AsyncClient,
    storage: FakeStorage,
    admin: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """If the commit fails the projects, the user and the files all stay."""
    bob = await make_account("bob")
    bob_id = await account_id(bob)
    await bob.aclose()
    store(storage, "videos/b/video.mp4")
    await add_project(bob_id, "bobs", video_key="videos/b/video.mp4")

    async def broken_commit(self: object) -> None:
        raise RuntimeError("database went away")

    monkeypatch.setattr("sqlalchemy.ext.asyncio.AsyncSession.commit", broken_commit)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={"Origin": "http://test"},
        cookies=client.cookies,
    ) as failing:
        response = await failing.delete(f"{ADMIN}/users/{bob_id}")
    monkeypatch.undo()

    assert response.status_code == 500
    assert await count(User) == 2
    assert await count(Project) == 1
    assert storage.deleted == []
    assert "videos/b/video.mp4" in storage.files


# --- the Origin check ---------------------------------------------------------------------------


@pytest.mark.parametrize("origin", [None, "https://evil.example", "http://test.evil.example"])
async def test_deleting_from_another_site_is_refused(
    client: httpx.AsyncClient, storage: FakeStorage, admin: str, origin: str | None
) -> None:
    bob = await make_account("bob")
    bob_id = await account_id(bob)
    await bob.aclose()
    project = await add_project(admin, "kept")
    headers = {"Origin": origin} if origin else {}
    if origin is None:
        client.headers.pop("Origin")

    user_response = await client.delete(f"{ADMIN}/users/{bob_id}", headers=headers)
    project_response = await client.delete(f"{ADMIN}/projects/{project}", headers=headers)

    for response in (user_response, project_response):
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "origin_not_allowed"
    assert await count(User) == 2
    assert await count(Project) == 1
    assert storage.deleted == []


async def test_reading_the_lists_needs_no_origin(client: httpx.AsyncClient, admin: str) -> None:
    client.headers.pop("Origin")

    assert (await client.get(f"{ADMIN}/users")).status_code == 200
    assert (await client.get(f"{ADMIN}/projects")).status_code == 200
