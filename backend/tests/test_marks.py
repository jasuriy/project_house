"""Likes and saves: only with an account, counted likes for everyone, saves private, and the
person's own lists (Bek, 2026-12-06)."""

import httpx
import pytest
from sqlalchemy import delete

from app.accounts.models import User
from app.db import SessionFactory
from app.projects.models import Like, Project, Save
from tests.test_admin import account_id, add_project, count
from tests.test_username_change import make_account

# The logged-in client is ada (conftest.author); she owns every project here.
pytestmark = pytest.mark.usefixtures("author")

P = "/api/v1/projects/by-slug"


def marks(body: dict) -> tuple[int, bool, bool]:
    return body["like_count"], body["liked_by_me"], body["saved_by_me"]


@pytest.fixture
async def ada_id(client: httpx.AsyncClient) -> str:
    return await account_id(client)


async def test_like_and_save_are_counted_once_and_can_be_taken_back(
    client: httpx.AsyncClient, ada_id: str
) -> None:
    await add_project(ada_id, "reflex")

    first = await client.put(f"{P}/reflex/like")
    again = await client.put(f"{P}/reflex/like")  # the author may like her own project
    assert first.status_code == again.status_code == 200
    assert again.json() == {"like_count": 1, "liked_by_me": True, "saved_by_me": False}
    saved = await client.put(f"{P}/reflex/save")
    assert saved.json() == {"like_count": 1, "liked_by_me": True, "saved_by_me": True}

    project = (await client.get(f"{P}/reflex")).json()
    assert marks(project) == (1, True, True)
    assert "save_count" not in project  # how many saved it is never shown

    unliked = await client.delete(f"{P}/reflex/like")
    unliked_again = await client.delete(f"{P}/reflex/like")
    assert unliked_again.status_code == 200
    assert unliked.json() == {"like_count": 0, "liked_by_me": False, "saved_by_me": True}
    assert await count(Like) == 0 and await count(Save) == 1


async def test_everyone_sees_the_like_count_but_only_their_own_marks(
    client: httpx.AsyncClient, ada_id: str
) -> None:
    await add_project(ada_id, "reflex")
    await client.put(f"{P}/reflex/like")
    await client.put(f"{P}/reflex/save")
    bob = await make_account("bob")
    await bob.put(f"{P}/reflex/like")
    card = (await bob.get("/api/v1/projects")).json()["items"][0]
    assert marks(card) == (2, True, False)
    await bob.aclose()

    client.cookies.clear()
    for read in (
        (await client.get("/api/v1/projects")).json()["items"][0],
        (await client.get("/api/v1/users/ada")).json()["projects"][0],
        (await client.get(f"{P}/reflex")).json(),
    ):
        assert marks(read) == (2, False, False)
        assert "save_count" not in read
    assert "liked" not in (await client.get("/api/v1/users/ada")).json()  # no lists on profiles


@pytest.mark.parametrize("kind", ["like", "save"])
async def test_a_visitor_cannot_like_or_save(
    client: httpx.AsyncClient, ada_id: str, kind: str
) -> None:
    await add_project(ada_id, "reflex")
    client.cookies.clear()

    assert (await client.put(f"{P}/reflex/{kind}")).status_code == 401
    assert (await client.delete(f"{P}/reflex/{kind}")).status_code == 401
    assert await count(Like) + await count(Save) == 0


async def test_marks_need_the_site_origin_a_real_project_and_a_known_kind(
    client: httpx.AsyncClient, ada_id: str
) -> None:
    await add_project(ada_id, "reflex")

    other_site = await client.put(f"{P}/reflex/like", headers={"Origin": "https://evil.test"})
    assert other_site.status_code == 403
    assert (await client.put(f"{P}/missing/like")).status_code == 404
    assert (await client.put(f"{P}/reflex/video")).status_code == 422
    assert await count(Like) == 0


async def test_own_lists_hold_only_the_person_s_marks_latest_first(
    client: httpx.AsyncClient, ada_id: str
) -> None:
    for slug in ("first", "second", "third"):
        await add_project(ada_id, slug)
    await client.put(f"{P}/second/like")
    await client.put(f"{P}/first/like")
    await client.put(f"{P}/third/save")
    bob = await make_account("bob")
    await bob.put(f"{P}/third/like")
    assert (await bob.get("/api/v1/me/saves")).json() == {"items": []}
    await bob.aclose()

    likes = (await client.get("/api/v1/me/likes")).json()["items"]
    assert [c["slug"] for c in likes] == ["first", "second"]  # the latest like first
    saves = (await client.get("/api/v1/me/saves")).json()["items"]
    assert [(c["slug"], c["saved_by_me"]) for c in saves] == [("third", True)]

    client.cookies.clear()
    assert (await client.get("/api/v1/me/likes")).status_code == 401
    assert (await client.get("/api/v1/me/saves")).status_code == 401


async def test_marks_go_with_their_person_and_their_project(
    client: httpx.AsyncClient, ada_id: str
) -> None:
    """The admin deletes with a plain DELETE (no ORM cascade): the database must remove marks."""
    project_id = await add_project(ada_id, "reflex")
    await client.put(f"{P}/reflex/save")
    bob = await make_account("bob")
    await bob.put(f"{P}/reflex/like")
    await bob.aclose()

    async with SessionFactory() as db:
        await db.execute(delete(User).where(User.username == "bob"))
        await db.commit()
        assert await count(Like) == 0 and await count(Save) == 1
        await db.execute(delete(Project).where(Project.id == project_id))
        await db.commit()
    assert await count(Save) == 0
