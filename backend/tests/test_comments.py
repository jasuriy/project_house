"""Comments on project pages and their notifications (docs/specs/2026-12-17-comments.md): the
thread rules, mentions, who may delete, placeholders, deleted accounts and projects."""

import uuid
from collections.abc import Callable
from datetime import datetime

import httpx
import pytest
from sqlalchemy import delete, select

from app.accounts.models import User
from app.db import SessionFactory
from app.projects.models import Comment, Notification, Project
from tests import test_admin
from tests.test_admin import ADMIN, account_id, add_project, count
from tests.test_username_change import make_account

# The logged-in client is ada (conftest.author); she owns the project "reflex".
pytestmark = pytest.mark.usefixtures("author")
# The admin fixtures of test_admin: asking for `admin` makes ada the admin.
set_admins, admin = test_admin.set_admins, test_admin.admin

P = "/api/v1/projects/by-slug"
DASH = "\N{EM DASH}"


@pytest.fixture
async def project(client: httpx.AsyncClient) -> uuid.UUID:
    return await add_project(await account_id(client), "reflex")


async def say(
    who: httpx.AsyncClient, body: str, parent: str | None = None, slug: str = "reflex"
) -> dict:
    response = await who.post(f"{P}/{slug}/comments", json={"body": body, "parent_id": parent})
    assert response.status_code == 201, response.text
    return response.json()


async def items(who: httpx.AsyncClient, slug: str = "reflex") -> list[dict]:
    response = await who.get(f"{P}/{slug}/comments")
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def bell(who: httpx.AsyncClient) -> dict:
    return (await who.get("/api/v1/me/notifications")).json()


async def delete_comment(who: httpx.AsyncClient, comment_id: str) -> int:
    return (await who.delete(f"/api/v1/comments/{comment_id}")).status_code


def ids(thread: list[dict]) -> list[str]:
    return [c["id"] for c in thread]


async def test_a_comment_and_a_reply_with_their_notifications(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob = await make_account("bob")
    first = await say(bob, "  first!  ")
    second = await say(bob, "second")
    reply = await say(client, "welcome", first["id"])

    assert first["body"] == "first!"  # stripped
    assert first["author"]["username"] == "bob" and first["can_delete"] is True
    assert reply["parent_id"] == first["id"] and reply["mentions"] == []
    # Top comments newest first, each followed by its replies.
    assert ids(await items(client)) == [second["id"], first["id"], reply["id"]]
    # The owner is not told about a top comment; the top comment's author is told about the reply.
    assert (await bell(client))["items"] == []
    news = await bell(bob)
    assert news["unread"] == 1 and news["items"][0] == {
        "id": news["items"][0]["id"],
        "kind": "reply",
        "actor": {"username": "ada", "display_name": "Ada Author", "avatar_url": None},
        "project": {"slug": "reflex", "name": "Reflex"},
        "comment_id": reply["id"],
        "preview": "welcome",
        "created_at": news["items"][0]["created_at"],
        "read": False,
    }
    # Answering your own thread tells nobody.
    await say(bob, "thanks", first["id"])
    assert (await bell(bob))["unread"] == 1
    await bob.aclose()


async def test_a_reply_to_a_reply_or_to_another_projects_comment_is_refused(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    await add_project(await account_id(client), "other")
    bob = await make_account("bob")
    top = await say(bob, "top")
    reply = await say(bob, "reply", top["id"])
    other = await say(bob, "elsewhere", slug="other")

    refused = await bob.post(f"{P}/reflex/comments", json={"body": "x", "parent_id": reply["id"]})
    assert refused.status_code == 422
    for parent in (other["id"], str(uuid.uuid4())):
        missing = await bob.post(f"{P}/reflex/comments", json={"body": "x", "parent_id": parent})
        assert missing.status_code == 404
    assert ids(await items(client)) == [top["id"], reply["id"]]
    await bob.aclose()


async def test_a_reply_under_a_placeholder_is_accepted_and_tells_nobody(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob = await make_account("bob")
    top = await say(bob, "top")
    first = await say(client, "first reply", top["id"])
    assert await delete_comment(bob, top["id"]) == 204  # a placeholder: the reply stays
    unread = (await bell(bob))["unread"]

    late = await say(client, "still here", top["id"])
    assert late["parent_id"] == top["id"]
    assert ids(await items(client)) == [top["id"], first["id"], late["id"]]
    assert (await bell(bob))["unread"] == unread  # the placeholder's author is gone: no "reply"
    await bob.aclose()


@pytest.mark.parametrize("body", ["", "   ", "x" * 2001])
async def test_the_body_is_one_to_two_thousand_characters(
    client: httpx.AsyncClient, project: uuid.UUID, body: str
) -> None:
    response = await client.post(f"{P}/reflex/comments", json={"body": body})
    assert response.status_code == 422
    assert (await client.post(f"{P}/reflex/comments", json={"body": "x" * 2000})).status_code == 201


async def test_mentions_are_stored_and_notified_once(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob, cy = await make_account("bob"), await make_account("cy-ab")
    top = await say(client, "hello")

    # ada is told once, as the top comment's author, not again as a mention.
    mixed = await say(bob, "@Ada thanks @cy-ab, @cy-ab again, @nobody @bob", top["id"])
    assert mixed["mentions"] == ["ada", "cy-ab", "bob"]
    assert [(n["kind"], n["comment_id"]) for n in (await bell(client))["items"]] == [
        ("reply", mixed["id"])
    ]
    assert [(n["kind"], n["comment_id"]) for n in (await bell(cy))["items"]] == [
        ("mention", mixed["id"])
    ]
    assert (await bell(bob))["items"] == []  # nobody is told about their own comment

    other = await say(bob, "@ada @cy-ab hi")  # a new top comment: both are only mentioned
    for who in (client, cy):
        latest = (await bell(who))["items"][0]
        assert (latest["kind"], latest["comment_id"]) == ("mention", other["id"])
    for who in (bob, cy):
        await who.aclose()


async def test_a_mention_needs_a_word_edge_and_a_real_account(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    cy = await make_account("cy-ab")
    cases = {
        "mail me at bek@cy-ab.com": [],  # an email address
        "(@cy-ab) and @cy-ab.": ["cy-ab"],
        "@cy-ab-": ["cy-ab"],  # a trailing hyphen is not part of the name
        "@cy-abc": [],  # runs on into more letters: another name
        f"x{DASH}@cy-ab": ["cy-ab"],
    }
    for body, expected in cases.items():
        assert (await say(client, body))["mentions"] == expected, body
    await cy.aclose()


async def test_the_preview_drops_a_leading_mention_and_is_cut(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob = await make_account("bob")
    top = await say(bob, "top")
    await say(client, "@bob " + "w" * 200, top["id"])

    (item,) = (await bell(bob))["items"]
    assert item["preview"] == "w" * 140


async def test_who_may_delete_and_who_may_not(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob, cy = await make_account("bob"), await make_account("cy-ab")
    mine, adas, third = await say(bob, "bob's"), await say(client, "ada's"), await say(bob, "3")
    assert not any(c["can_delete"] for c in await items(cy))  # a stranger may delete nothing
    assert [c["can_delete"] for c in await items(bob)] == [True, False, True]
    assert all(c["can_delete"] for c in await items(client))  # the project's owner: everything

    assert await delete_comment(cy, mine["id"]) == 403
    assert await delete_comment(cy, str(uuid.uuid4())) == 404
    assert await delete_comment(bob, adas["id"]) == 403
    assert await delete_comment(bob, mine["id"]) == 204  # the author
    assert await delete_comment(bob, mine["id"]) == 404  # already gone
    assert await delete_comment(client, third["id"]) == 204  # the owner
    assert ids(await items(client)) == [adas["id"]]
    await bob.aclose()
    await cy.aclose()


async def test_the_admin_who_is_not_the_owner_may_delete(
    client: httpx.AsyncClient, set_admins: Callable[[str], None], project: uuid.UUID
) -> None:
    bob, cy = await make_account("bob"), await make_account("cy-ab")
    set_admins(await account_id(cy))
    comment = await say(bob, "mine")
    assert (await items(cy))[0]["can_delete"] is True
    assert await delete_comment(cy, comment["id"]) == 204
    await bob.aclose()
    await cy.aclose()


async def test_a_deleted_top_comment_with_replies_is_a_placeholder_until_its_last_reply_goes(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob = await make_account("bob")
    top = await say(bob, "@ada top")
    one, two = await say(client, "one", top["id"]), await say(client, "two", top["id"])
    await say(bob, "@ada ping")
    assert (await client.get(f"{P}/reflex")).json()["comment_count"] == 4

    assert await delete_comment(bob, top["id"]) == 204
    placeholder = next(c for c in await items(client) if c["id"] == top["id"])
    assert placeholder["body"] is None and placeholder["author"] is None
    assert placeholder["mentions"] == [] and placeholder["can_delete"] is False
    assert (await client.get(f"{P}/reflex")).json()["comment_count"] == 3  # text only
    # The mention of ada in the placeholder is gone from her bell; the other one stays.
    assert [n["preview"] for n in (await bell(client))["items"]] == ["ping"]

    assert await delete_comment(client, one["id"]) == 204
    assert top["id"] in ids(await items(client))
    assert await delete_comment(client, two["id"]) == 204
    assert top["id"] not in ids(await items(client))  # the empty placeholder is removed
    await bob.aclose()


async def test_a_top_comment_without_replies_is_removed_with_its_notifications(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob = await make_account("bob")
    top = await say(bob, "@ada hi")
    assert (await bell(client))["unread"] == 1
    assert await delete_comment(bob, top["id"]) == 204
    assert await items(client) == [] and (await bell(client))["items"] == []
    assert await count(Comment) == await count(Notification) == 0
    await bob.aclose()


async def test_deleting_an_account_applies_the_same_rule_to_its_comments(
    client: httpx.AsyncClient, project: uuid.UUID, admin: str
) -> None:
    bob = await make_account("bob")
    bob_id = await account_id(bob)
    bob_with_reply, bob_alone = await say(bob, "has a reply"), await say(bob, "alone")
    own_thread = await say(bob, "own")
    await say(bob, "own reply", own_thread["id"])
    ada_reply = await say(client, "ada replies", bob_with_reply["id"])
    ada_top = await say(client, "ada's top")
    bob_reply = await say(bob, "bob replies", ada_top["id"])
    emptied = await say(client, "ada's other top")
    await say(bob, "last reply", emptied["id"])
    await delete_comment(client, emptied["id"])  # a placeholder that only bob's reply holds up
    assert await count(Comment) == 9

    assert (await client.delete(f"{ADMIN}/users/{bob_id}")).status_code == 204

    left = {c["id"]: c for c in await items(client)}
    assert set(left) == {bob_with_reply["id"], ada_reply["id"], ada_top["id"]}
    assert left[bob_with_reply["id"]]["body"] is None  # a placeholder, replies kept
    assert bob_reply["id"] not in left and bob_alone["id"] not in left
    assert own_thread["id"] not in left and emptied["id"] not in left
    assert await count(Comment) == 3
    await bob.aclose()


async def test_deleting_a_project_removes_its_comments_and_notifications(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob = await make_account("bob")
    top = await say(bob, "@ada hi")
    await say(client, "hello", top["id"])
    assert await count(Comment) == 2 and await count(Notification) == 2

    async with SessionFactory() as db:
        await db.execute(delete(Project).where(Project.id == project))
        await db.commit()
    assert await count(Comment) == await count(Notification) == 0
    await bob.aclose()


async def test_a_visitor_reads_but_cannot_write_and_the_site_origin_is_required(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    top = await say(client, "hello")
    foreign = {"Origin": "https://evil.test"}
    assert (
        await client.post(f"{P}/reflex/comments", json={"body": "x"}, headers=foreign)
    ).status_code == 403
    assert (
        await client.delete(f"/api/v1/comments/{top['id']}", headers=foreign)
    ).status_code == 403
    assert (await client.post("/api/v1/me/notifications/read", headers=foreign)).status_code == 403
    client.cookies.clear()

    assert ids(await items(client)) == [top["id"]]
    assert (await items(client))[0]["can_delete"] is False
    assert (await client.post(f"{P}/reflex/comments", json={"body": "x"})).status_code == 401
    assert (await client.delete(f"/api/v1/comments/{top['id']}")).status_code == 401
    for route in ("/api/v1/me/notifications", "/api/v1/users?q=a"):
        assert (await client.get(route)).status_code == 401
    assert (await client.post("/api/v1/me/notifications/read")).status_code == 401
    assert (await client.get(f"{P}/missing/comments")).status_code == 404


async def test_the_search_route_finds_people_by_username_or_a_word_of_the_name(
    client: httpx.AsyncClient,
) -> None:
    for name in ("bob", "bobby", "carol"):
        await (await make_account(name)).aclose()
    for name in ("b01", "b02", "b03", "b04"):
        await (await make_account(name)).aclose()  # display names "B01".. start with b too

    found = await client.get("/api/v1/users", params={"q": "BO"})
    assert [p["username"] for p in found.json()] == ["bob", "bobby"]
    assert set(found.json()[0]) == {"username", "display_name", "avatar_url"}
    assert [p["username"] for p in (await client.get("/api/v1/users?q=b")).json()] == [
        "b01",
        "b02",
        "b03",
        "b04",
        "bob",
    ]  # five at most
    assert [p["username"] for p in (await client.get("/api/v1/users?q=author")).json()] == []  # ada
    assert [p["username"] for p in (await client.get("/api/v1/users?q=Ada")).json()] == []  # asker
    assert (await client.get("/api/v1/users?q=%25")).json() == []  # % is literal
    assert (await client.get("/api/v1/users")).status_code == 422
    assert (await client.get("/api/v1/users?q=" + "x" * 31)).status_code == 422
    assert (await client.get("/api/v1/users/ada")).json()["user"]["username"] == "ada"


async def test_the_search_matches_any_word_of_the_display_name(
    client: httpx.AsyncClient,
) -> None:
    async with SessionFactory() as db:
        await (await make_account("zed")).aclose()
        user = await db.scalar(select(User).where(User.username == "zed"))
        user.display_name = "Zed the Smith"
        await db.commit()
    for q in ("sm", "TH", "zed"):
        assert [
            p["username"] for p in (await client.get("/api/v1/users", params={"q": q})).json()
        ] == ["zed"]
    assert (await client.get("/api/v1/users?q=mith")).json() == []


async def test_me_tells_when_the_newest_unread_notification_was_made(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob = await make_account("bob")
    await say(bob, "@ada first")
    assert (await client.get("/api/v1/auth/me")).json()["newest_unread_at"] is not None
    seen = (await bell(client))["items"][0]["created_at"]
    assert (await client.post("/api/v1/me/notifications/read")).status_code == 204
    me = (await client.get("/api/v1/auth/me")).json()
    assert me["unread_notifications"] == 0 and me["newest_unread_at"] is None

    await say(bob, "@ada second")
    me = (await client.get("/api/v1/auth/me")).json()
    assert me["unread_notifications"] == 1  # the same count as before the read: only the time tells
    assert datetime.fromisoformat(me["newest_unread_at"]) > datetime.fromisoformat(seen)
    await bob.aclose()


async def test_notifications_are_listed_newest_first_read_and_counted_on_me(
    client: httpx.AsyncClient, project: uuid.UUID
) -> None:
    bob = await make_account("bob")
    for i in range(22):
        await say(bob, f"@ada {i}")
    assert (await client.get("/api/v1/auth/me")).json()["unread_notifications"] == 22
    news = await bell(client)
    assert news["unread"] == 22 and len(news["items"]) == 20  # unread counts all, items show 20
    assert [n["preview"] for n in news["items"]][:2] == ["21", "20"]

    assert (await client.post("/api/v1/me/notifications/read")).status_code == 204
    after = await bell(client)
    assert after["unread"] == 0 and all(n["read"] for n in after["items"])
    assert (await client.get("/api/v1/auth/me")).json()["unread_notifications"] == 0
    # Other answers that return Me leave the count at 0.
    assert (await bob.get("/api/v1/auth/me")).json()["unread_notifications"] == 0
    await bob.aclose()
