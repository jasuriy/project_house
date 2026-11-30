"""Changing the username on Edit profile (author details, Part C): the usernames table, who may
take a name, and the old address answering with the current profile."""

import asyncio

import httpx
import pytest
from sqlalchemy import delete, func, select

from app.accounts.github_oauth import GitHubPerson
from app.accounts.models import User, Username
from app.accounts.service import _create_github_user
from app.db import SessionFactory
from app.main import app
from tests.test_profile_edit import FORM, URL, save


async def make_account(username: str) -> httpx.AsyncClient:
    """Signs up another person on their own client (so `client` stays logged in as ada)."""
    other = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers={"Origin": "http://test"},
    )
    response = await other.post(
        "/api/v1/auth/signup",
        json={
            "display_name": username.title(),
            "username": username,
            "email": f"{username}@example.com",
            "password": "some password",
        },
    )
    assert response.status_code == 201, response.text
    return other


async def held_names(username: str) -> set[str]:
    """Every name in the usernames table for the account whose current name is `username`."""
    async with SessionFactory() as db:
        user_id = await db.scalar(select(User.id).where(User.username == username))
        return set(await db.scalars(select(Username.name).where(Username.user_id == user_id)))


async def profile_username(client: httpx.AsyncClient, name: str) -> str:
    response = await client.get(f"/api/v1/users/{name}")
    assert response.status_code == 200, response.text
    return response.json()["user"]["username"]


# --- changing -----------------------------------------------------------------------------------


async def test_a_new_account_holds_its_name(client: httpx.AsyncClient, author: dict) -> None:
    assert await held_names("ada") == {"ada"}


async def test_change_the_username_and_read_it_back(
    client: httpx.AsyncClient, author: dict
) -> None:
    response = await save(client, username="countess")

    assert response.status_code == 200
    assert response.json()["username"] == "countess"
    assert (await client.get("/api/v1/auth/me")).json()["username"] == "countess"
    assert await profile_username(client, "countess") == "countess"
    assert await held_names("countess") == {"ada", "countess"}  # the old name is kept


async def test_the_username_is_trimmed_and_lowercased(
    client: httpx.AsyncClient, author: dict
) -> None:
    assert (await save(client, username="  Countess-1 ")).json()["username"] == "countess-1"


async def test_the_same_username_changes_nothing(client: httpx.AsyncClient, author: dict) -> None:
    response = await save(client, username="ada", headline="New headline")

    assert response.status_code == 200
    assert response.json()["username"] == "ada"
    assert response.json()["headline"] == "New headline"
    assert await held_names("ada") == {"ada"}


async def test_the_other_fields_are_saved_with_the_new_name(
    client: httpx.AsyncClient, author: dict
) -> None:
    response = await save(client, username="countess", bio="Notes on the engine.")

    assert response.json()["bio"] == "Notes on the engine."
    profile = (await client.get("/api/v1/users/countess")).json()
    assert profile["user"]["bio"] == "Notes on the engine."


# --- taken --------------------------------------------------------------------------------------


async def test_a_name_someone_has_now_is_refused(client: httpx.AsyncClient, author: dict) -> None:
    await make_account("bob")

    response = await save(client, username="bob", headline="Not saved")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "username_taken"
    me = (await client.get("/api/v1/auth/me")).json()
    assert (me["username"], me["headline"]) == ("ada", None)  # nothing was saved
    assert await held_names("ada") == {"ada"}


async def test_a_name_someone_held_in_the_past_is_refused(
    client: httpx.AsyncClient, author: dict
) -> None:
    bob = await make_account("bob")
    assert (await bob.put(URL, json={**FORM, "username": "robert"})).status_code == 200

    response = await save(client, username="bob")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "username_taken"
    assert (await client.get("/api/v1/auth/me")).json()["username"] == "ada"


async def test_a_name_someone_held_in_the_past_cannot_be_signed_up_with(
    client: httpx.AsyncClient, author: dict
) -> None:
    bob = await make_account("bob")
    await bob.put(URL, json={**FORM, "username": "robert"})

    response = await client.post(
        "/api/v1/auth/signup",
        json={
            "display_name": "Bob Two",
            "username": "bob",
            "email": "bob2@example.com",
            "password": "some password",
        },
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "username_taken"
    async with SessionFactory() as db:
        assert await db.scalar(select(func.count()).select_from(User)) == 2  # ada and bob


async def test_a_name_held_in_the_past_is_skipped_as_a_github_candidate(
    client: httpx.AsyncClient, author: dict
) -> None:
    other = await make_account("octo-cat")
    await other.put(URL, json={**FORM, "username": "robert"})
    person = GitHubPerson(
        id=4242, login="octo-cat", name="Octo", avatar_url=None, email="octo@example.com"
    )

    async with SessionFactory() as db:
        user = await _create_github_user(db, person)
        await db.commit()

    assert user.username == "octo-cat-2"
    assert await held_names("octo-cat-2") == {"octo-cat-2"}


async def test_a_name_held_now_by_an_account_without_a_row_is_refused(
    client: httpx.AsyncClient, author: dict
) -> None:
    # Made in the deploy window: the account exists, its usernames row does not yet.
    async with SessionFactory() as db:
        db.add(User(username="bob", display_name="Bob", email="bob@example.com"))
        await db.commit()

    response = await save(client, username="bob")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "username_taken"
    assert (await client.get("/api/v1/auth/me")).json()["username"] == "ada"


async def test_two_renames_to_one_name_at_once_give_it_to_one(
    client: httpx.AsyncClient, author: dict
) -> None:
    bob = await make_account("bob")

    first, second = await asyncio.gather(
        save(client, username="shared"), bob.put(URL, json={**FORM, "username": "shared"})
    )

    assert sorted([first.status_code, second.status_code]) == [200, 409]
    async with SessionFactory() as db:
        owners = await db.scalars(select(User.username).where(User.username == "shared"))
        assert len(list(owners)) == 1
        assert await db.scalar(select(func.count()).select_from(Username)) == 3


# --- coming back --------------------------------------------------------------------------------


async def test_the_owner_can_take_an_old_name_back(client: httpx.AsyncClient, author: dict) -> None:
    await save(client, username="countess")

    response = await save(client, username="ada")

    assert response.status_code == 200
    assert response.json()["username"] == "ada"
    assert await held_names("ada") == {"ada", "countess"}  # no new row for a name already held


async def test_a_to_b_to_a_keeps_both_names_and_nobody_else_gets_b(
    client: httpx.AsyncClient, author: dict
) -> None:
    await save(client, username="countess")
    await save(client, username="ada")
    bob = await make_account("bob")

    response = await bob.put(URL, json={**FORM, "username": "countess"})

    assert response.status_code == 409
    assert await held_names("ada") == {"ada", "countess"}
    assert await profile_username(client, "countess") == "ada"  # B now forwards to A


# --- the old address ----------------------------------------------------------------------------


async def test_the_old_address_answers_with_the_current_profile(
    client: httpx.AsyncClient, author: dict
) -> None:
    await save(client, username="countess")
    client.cookies.clear()  # a visitor

    response = await client.get("/api/v1/users/ada")

    assert response.status_code == 200
    assert response.json()["user"]["username"] == "countess"
    assert response.json()["user"]["display_name"] == "Ada Lovelace"


async def test_the_old_address_is_found_whatever_its_case(
    client: httpx.AsyncClient, author: dict
) -> None:
    await save(client, username="countess")

    assert await profile_username(client, "ADA") == "countess"


async def test_a_name_nobody_held_is_still_not_found(
    client: httpx.AsyncClient, author: dict
) -> None:
    await save(client, username="countess")

    response = await client.get("/api/v1/users/nobody")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "user_not_found"


# --- the deploy window --------------------------------------------------------------------------


async def test_an_account_without_a_row_keeps_its_old_name_after_a_rename(
    client: httpx.AsyncClient, author: dict
) -> None:
    async with SessionFactory() as db:
        await db.execute(delete(Username))  # as if made before the usernames table existed
        await db.commit()

    assert (await save(client, username="countess")).status_code == 200

    assert await held_names("countess") == {"ada", "countess"}
    bob = await make_account("bob")
    taken = await bob.put(URL, json={**FORM, "username": "ada"})
    assert taken.status_code == 409
    assert await profile_username(client, "ada") == "countess"


# --- refused shapes and callers -----------------------------------------------------------------


@pytest.mark.parametrize(
    "bad",
    ["ab", "a" * 31, "-ada", "ada-", "ada_k", "has space", "ünder", "", "login", "Admin", "api"],
)
async def test_a_reserved_or_badly_shaped_username_is_refused(
    client: httpx.AsyncClient, author: dict, bad: str
) -> None:
    response = await save(client, username=bad)

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith("username:")
    assert (await client.get("/api/v1/auth/me")).json()["username"] == "ada"


async def test_a_missing_username_keeps_the_current_name(
    client: httpx.AsyncClient, author: dict
) -> None:
    form = {k: v for k, v in FORM.items() if k != "username"}

    response = await client.put(URL, json={**form, "headline": "No username sent"})

    assert response.status_code == 200
    assert response.json()["username"] == "ada"
    assert response.json()["headline"] == "No username sent"
    assert await held_names("ada") == {"ada"}


async def test_a_null_username_keeps_the_current_name(
    client: httpx.AsyncClient, author: dict
) -> None:
    response = await save(client, username=None, headline="Null username")

    assert response.status_code == 200
    assert response.json()["username"] == "ada"
    assert response.json()["headline"] == "Null username"
    assert await held_names("ada") == {"ada"}


async def test_a_form_without_username_after_a_rename_elsewhere_keeps_the_new_name(
    client: httpx.AsyncClient, author: dict
) -> None:
    # Two tabs: one renames ada to countess; the other, opened before that, saves a form that
    # sends no username (it did not change it), and must not move the address back.
    await save(client, username="countess")
    form = {k: v for k, v in FORM.items() if k != "username"}

    response = await client.put(URL, json={**form, "bio": "Saved from the stale tab."})

    assert response.status_code == 200
    assert response.json()["username"] == "countess"
    assert response.json()["bio"] == "Saved from the stale tab."
    assert (await client.get("/api/v1/auth/me")).json()["username"] == "countess"
    assert await held_names("countess") == {"ada", "countess"}


async def test_a_rename_from_another_site_saves_nothing(
    client: httpx.AsyncClient, author: dict
) -> None:
    response = await client.put(
        URL, json={**FORM, "username": "countess"}, headers={"Origin": "https://evil.example"}
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "origin_not_allowed"
    assert (await client.get("/api/v1/auth/me")).json()["username"] == "ada"
    assert await held_names("ada") == {"ada"}
    assert (await client.get("/api/v1/users/countess")).status_code == 404


async def test_a_logged_out_rename_is_refused(client: httpx.AsyncClient) -> None:
    response = await save(client, username="countess")

    assert response.status_code == 401
