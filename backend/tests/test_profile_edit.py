"""Edit profile (PUT /api/v1/auth/me/profile): saving, cleaning, limits, the public email's shape,
who may save, and what the public profile shows."""

import httpx
import pytest
from sqlalchemy import select

from app.accounts.models import User
from app.db import SessionFactory

URL = "/api/v1/auth/me/profile"

FORM = {
    "display_name": "Ada Lovelace",
    "headline": "Backend engineer",
    "bio": "I write small services.",
    "company": "Analytical Engines",
    "location": "London",
    "public_email": "Ada.Work+hi@Example.com",
    "open_to_work": True,
}
EMPTY = {
    "headline": None,
    "bio": None,
    "company": None,
    "location": None,
    "public_email": None,
    "open_to_work": False,
}


async def save(client: httpx.AsyncClient, **changes: object) -> httpx.Response:
    return await client.put(URL, json={**FORM, **changes})


# --- saving and reading back --------------------------------------------------------------------


async def test_a_new_account_has_no_details(client: httpx.AsyncClient, author: dict) -> None:
    me = (await client.get("/api/v1/auth/me")).json()

    assert {k: me[k] for k in EMPTY} == EMPTY


async def test_save_returns_me_and_reads_back(client: httpx.AsyncClient, author: dict) -> None:
    response = await save(client)

    assert response.status_code == 200
    body = response.json()
    assert {k: body[k] for k in FORM} == FORM  # public email keeps the case it was typed in
    assert body["username"] == "ada" and body["email"] == "ada@example.com"

    me = (await client.get("/api/v1/auth/me")).json()
    assert {k: me[k] for k in FORM} == FORM
    async with SessionFactory() as db:
        user = await db.scalar(select(User))
        assert (user.headline, user.open_to_work) == ("Backend engineer", True)


async def test_saving_again_replaces_every_field(client: httpx.AsyncClient, author: dict) -> None:
    await save(client)

    response = await save(client, **{**EMPTY, "bio": "Only a bio now."})

    body = response.json()
    assert {k: body[k] for k in EMPTY} == {**EMPTY, "bio": "Only a bio now."}


async def test_every_field_must_be_sent(client: httpx.AsyncClient, author: dict) -> None:
    form = {k: v for k, v in FORM.items() if k != "headline"}

    response = await client.put(URL, json=form)

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith("headline:")


async def test_the_username_and_login_email_cannot_be_changed_here(
    client: httpx.AsyncClient, author: dict
) -> None:
    response = await save(client, username="someone-else", email="other@example.com")

    body = response.json()
    assert (body["username"], body["email"]) == ("ada", "ada@example.com")


# --- cleaning -----------------------------------------------------------------------------------


@pytest.mark.parametrize("field", ["headline", "bio", "company", "location"])
async def test_text_is_cleaned(client: httpx.AsyncClient, author: dict, field: str) -> None:
    messy = "  one \n\n two\t\tthree\r\nfour\x00 \x07five\x1b  "

    response = await save(client, **{field: messy})

    assert response.status_code == 200
    assert response.json()[field] == "one two three four five"


@pytest.mark.parametrize("empty", ["", "   ", "\n\t \r\n", None])
@pytest.mark.parametrize("field", ["headline", "bio", "company", "location", "public_email"])
async def test_nothing_left_is_stored_as_null(
    client: httpx.AsyncClient, author: dict, field: str, empty: str | None
) -> None:
    response = await save(client, **{field: empty})

    assert response.status_code == 200
    assert response.json()[field] is None


async def test_a_text_of_only_control_characters_is_stored_as_null(
    client: httpx.AsyncClient, author: dict
) -> None:
    assert (await save(client, bio="\x00\x07")).json()["bio"] is None


async def test_limits_count_the_cleaned_text(client: httpx.AsyncClient, author: dict) -> None:
    ok = "a" * 39 + "  \n " + "b" * 40  # 80 once the run of white space is one space
    too_long = "a" * 40 + "  \n " + "b" * 40  # 81

    assert (await save(client, headline=ok)).json()["headline"] == "a" * 39 + " " + "b" * 40
    assert (await save(client, headline=too_long)).status_code == 422
    assert (await save(client, headline="a\x00" * 80)).status_code == 200  # 80 once cleaned


# --- limits -------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("field", "limit"),
    [("display_name", 60), ("headline", 80), ("bio", 160), ("company", 60), ("location", 60)],
)
async def test_each_limit_at_n_and_n_plus_1(
    client: httpx.AsyncClient, author: dict, field: str, limit: int
) -> None:
    assert (await save(client, **{field: "x" * limit})).status_code == 200

    response = await save(client, **{field: "x" * (limit + 1)})

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith(f"{field}:")


async def test_public_email_limit_at_254_and_255(client: httpx.AsyncClient, author: dict) -> None:
    tail = "@example.com"
    at_limit = "a" * (254 - len(tail)) + tail
    assert (await save(client, public_email=at_limit)).status_code == 200

    response = await save(client, public_email="a" + at_limit)

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith("public_email:")


async def test_the_name_cannot_be_empty(client: httpx.AsyncClient, author: dict) -> None:
    response = await save(client, display_name="   ")

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith("display_name:")


async def test_the_name_is_trimmed(client: httpx.AsyncClient, author: dict) -> None:
    assert (await save(client, display_name="  Ada L  ")).json()["display_name"] == "Ada L"


# --- the public email ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "address",
    [
        "me@x.io?bcc=evil@x.io&body=hi",
        "me@x.io?subject=hi",
        "me@x.io&body=hi",
        "me@x.io,evil@x.io",
        "me@x.io;evil@x.io",
        "me@x.io%0Abcc=evil@x.io",
        "me%40x.io",
        "me@x.io#top",
        "me@x.io\nBcc: evil@x.io",
        "me@x.io evil@x.io",
        "<me>@x.io",
        '"me"@x.io',
        "me'@x.io",
        "me@@x.io",
        "me@x",
        "me@x..io",
        "me@.io",
        "me@x.io.",
        "@x.io",
        "me.x.io",
        "m e@x.io",
        "me@x_y.io",
        "me@examplé.io",
        "\x00me@x.io",
        ".me@x.io",
        "me.@x.io",
        "m..e@x.io",
        ".@-.-",
        "me@-x.io",
        "me@x-.io",
    ],
)
async def test_a_public_email_that_could_change_the_mailto_link_is_refused(
    client: httpx.AsyncClient, author: dict, address: str
) -> None:
    response = await save(client, public_email=address)

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith("public_email:")


@pytest.mark.parametrize(
    "address",
    ["me@x.io", "A.b_c+tag-1@Sub-Domain.Example.co.uk", "first.last@x.io", "  me@x.io  "],
)
async def test_a_plain_public_email_is_kept_as_typed(
    client: httpx.AsyncClient, author: dict, address: str
) -> None:
    response = await save(client, public_email=address)

    assert response.status_code == 200
    assert response.json()["public_email"] == address.strip()


# --- who may save -------------------------------------------------------------------------------


async def test_logged_out_is_refused(client: httpx.AsyncClient) -> None:
    response = await save(client)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "not_logged_in"


@pytest.mark.parametrize("origin", [None, "https://evil.example", "http://test.evil.example"])
async def test_a_save_from_another_site_is_refused(
    client: httpx.AsyncClient, author: dict, origin: str | None
) -> None:
    if origin is None:
        client.headers.pop("Origin")

    response = await client.put(URL, json=FORM, headers={"Origin": origin} if origin else {})

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "origin_not_allowed"
    client.headers["Origin"] = "http://test"
    assert (await client.get("/api/v1/auth/me")).json()["headline"] is None  # nothing was saved


async def test_it_only_changes_the_logged_in_persons_row(
    client: httpx.AsyncClient, author: dict
) -> None:
    async with SessionFactory() as db:
        db.add(User(username="bob", display_name="Bob", email="bob@example.com"))
        await db.commit()

    await save(client)

    async with SessionFactory() as db:
        bob = await db.scalar(select(User).where(User.username == "bob"))
        assert (bob.headline, bob.open_to_work, bob.display_name) == (None, False, "Bob")


# --- the public profile -------------------------------------------------------------------------


async def test_the_public_profile_shows_the_details_and_never_the_login_email(
    client: httpx.AsyncClient, author: dict
) -> None:
    await save(client)
    client.cookies.clear()  # a visitor

    response = await client.get("/api/v1/users/ada")

    user = response.json()["user"]
    assert {k: user[k] for k in FORM} == FORM
    assert "ada@example.com" not in response.text
    assert "email" not in user and "id" not in user


async def test_the_public_profile_without_details(client: httpx.AsyncClient, author: dict) -> None:
    user = (await client.get("/api/v1/users/ada")).json()["user"]

    assert {k: user[k] for k in EMPTY} == EMPTY
