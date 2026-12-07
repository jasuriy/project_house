"""Profile photo (author details, Part D): the upload link, saving a photo on Edit profile, removing
it, a failed save, and the signed link everywhere a person is shown. The banner of Part D is gone
(migration 0012). R2 is the fake storage of tests/fakes.py: it is never touched."""

import re
import uuid
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import select

from app.accounts.models import User
from app.db import SessionFactory
from app.projects.models import Project
from tests.fakes import FakeStorage
from tests.test_profile_edit import FORM, save
from tests.test_projects import MB, upload
from tests.test_username_change import make_account

pytestmark = pytest.mark.usefixtures("author")

DOWNLOAD = "https://r2.test/download/"
GITHUB_PHOTO = "https://avatars.githubusercontent.com/u/4242"


async def columns() -> tuple[uuid.UUID, str | None, str | None]:
    """The saved user's id, avatar_key and avatar_url, read straight from the table."""
    async with SessionFactory() as db:
        user = await db.scalar(select(User).where(User.username == "ada"))
        return user.id, user.avatar_key, user.avatar_url


async def set_avatar_url(value: str) -> None:
    async with SessionFactory() as db:
        user = await db.scalar(select(User).where(User.username == "ada"))
        user.avatar_url = value
        await db.commit()


async def me(client: httpx.AsyncClient) -> dict:
    return (await client.get("/api/v1/auth/me")).json()


async def attach(client: httpx.AsyncClient, storage: FakeStorage) -> str:
    """Uploads a PNG photo and saves the form with it. Returns the temporary key."""
    key = await upload(client, storage, "avatar", "image/png", 1000)
    response = await save(client, photo_upload=key)
    assert response.status_code == 200, response.text
    return key


def lasting(storage: FakeStorage) -> list[str]:
    return [k for k in storage.files if k.startswith("avatars/")]


# --- the upload link ----------------------------------------------------------------------------


@pytest.mark.parametrize("content_type", ["image/jpeg", "image/png", "image/webp"])
async def test_the_link_is_given_for_an_allowed_image_up_to_its_limit(
    client: httpx.AsyncClient, content_type: str
) -> None:
    url = "/api/v1/uploads/avatar/url"

    ok = await client.post(url, json={"content_type": content_type, "size": 5 * MB})
    too_big = await client.post(url, json={"content_type": content_type, "size": 5 * MB + 1})

    assert ok.status_code == 200
    ticket = ok.json()
    assert re.fullmatch(r"uploads/[0-9a-f]{32}/avatar\.(jpg|png|webp)", ticket["key"])
    assert ticket["headers"] == {"Content-Type": content_type}
    assert too_big.status_code == 422
    assert too_big.json()["error"]["code"] == "upload_too_large"
    assert "5 MB" in too_big.json()["error"]["message"]


@pytest.mark.parametrize("content_type", ["image/svg+xml", "image/gif", "video/mp4"])
async def test_the_link_is_refused_for_other_types(
    client: httpx.AsyncClient, content_type: str
) -> None:
    response = await client.post(
        "/api/v1/uploads/avatar/url", json={"content_type": content_type, "size": 10}
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "upload_type_not_allowed"


async def test_there_is_no_banner_upload_any_more(client: httpx.AsyncClient) -> None:
    response = await client.post(
        "/api/v1/uploads/banner/url", json={"content_type": "image/png", "size": 10}
    )

    assert response.status_code == 422


async def test_the_first_frame_still_takes_only_a_jpeg(client: httpx.AsyncClient) -> None:
    png = await client.post(
        "/api/v1/uploads/poster/url", json={"content_type": "image/png", "size": 5}
    )
    jpeg = await client.post(
        "/api/v1/uploads/poster/url", json={"content_type": "image/jpeg", "size": 5}
    )

    assert png.status_code == 422
    assert jpeg.json()["key"].endswith("/poster.jpg")


async def test_a_visitor_cannot_ask_for_an_image_link(client: httpx.AsyncClient) -> None:
    client.cookies.clear()

    response = await client.post(
        "/api/v1/uploads/avatar/url", json={"content_type": "image/png", "size": 10}
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "not_logged_in"


async def test_the_catalog_gives_the_image_rules(client: httpx.AsyncClient) -> None:
    rules = (await client.get("/api/v1/catalog")).json()["upload_rules"]

    types = ["image/jpeg", "image/png", "image/webp"]
    assert rules["avatar"] == {"content_types": types, "max_bytes": 5 * MB}
    assert "banner" not in rules


# --- saving a photo -----------------------------------------------------------------------------


async def test_a_photo_is_copied_to_a_lasting_key(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    photo_tmp = await upload(client, storage, "avatar", "image/webp", 1000)

    response = await save(client, photo_upload=photo_tmp)

    assert response.status_code == 200, response.text
    user_id, avatar_key, _ = await columns()
    assert re.fullmatch(r"avatars/[0-9a-f]{32}\.webp", avatar_key)  # type decides ext
    # The key is public (the profile's image link): it must not carry the account's id.
    assert user_id.hex not in avatar_key
    assert str(user_id) not in avatar_key
    assert avatar_key in storage.files
    # The temporary file is left to the lifecycle rule, so a form sent again still works.
    assert photo_tmp in storage.files
    assert storage.deleted == []
    body = response.json()
    assert body["avatar_url"] == f"{DOWNLOAD}{avatar_key}"
    assert "avatar_key" not in response.text
    assert "banner_url" not in body


async def test_the_uploaded_photo_wins_over_the_stored_address(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await set_avatar_url(GITHUB_PHOTO)
    assert (await me(client))["avatar_url"] == GITHUB_PHOTO  # nothing uploaded: the address shows

    await attach(client, storage)

    _, avatar_key, avatar_url = await columns()
    assert (await me(client))["avatar_url"] == f"{DOWNLOAD}{avatar_key}"
    assert avatar_url == GITHUB_PHOTO  # kept; only Remove photo clears it


async def test_replacing_deletes_the_old_file_after_the_save(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    _, old_avatar, _ = await columns()

    await attach(client, storage)

    _, new_avatar, _ = await columns()
    assert new_avatar != old_avatar
    assert storage.deleted == [old_avatar]
    assert lasting(storage) == [new_avatar]


async def test_a_form_without_image_fields_keeps_the_photo(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    before = await columns()

    response = await client.put("/api/v1/auth/me/profile", json={**FORM, "headline": "Changed"})

    assert response.status_code == 200
    assert response.json()["headline"] == "Changed"
    assert await columns() == before
    assert storage.deleted == []
    assert response.json()["avatar_url"]


async def test_removing_the_photo_clears_it_and_deletes_the_file(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    _, avatar_key, _ = await columns()

    response = await save(client, photo_remove=True)

    assert response.status_code == 200
    assert response.json()["avatar_url"] is None
    assert (await columns())[1] is None
    assert storage.deleted == [avatar_key]


async def test_removing_the_photo_clears_a_github_photo_too(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await set_avatar_url(GITHUB_PHOTO)

    response = await save(client, photo_remove=True)

    assert response.status_code == 200
    assert response.json()["avatar_url"] is None  # the letter shows
    assert (await columns())[2] is None
    assert storage.deleted == []  # an address is not a file: nothing to delete


async def test_removing_a_photo_that_is_not_there_is_fine(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    response = await save(client, photo_remove=True)

    assert response.status_code == 200
    assert storage.deleted == []


async def test_an_upload_and_a_remove_together_are_refused(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    key = await upload(client, storage, "avatar", "image/png", 1000)

    response = await save(client, photo_upload=key, photo_remove=True)

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith("photo_upload:")
    assert lasting(storage) == []


async def test_the_old_banner_fields_are_ignored(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    before = await columns()

    # A page loaded before the banner left may still send them; unknown fields are dropped.
    response = await save(client, banner_remove=True, banner_upload="uploads/x/banner.png")

    assert response.status_code == 200
    assert await columns() == before
    assert storage.deleted == []


async def test_a_failed_to_delete_old_file_does_not_fail_the_save(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    storage.fail_deletes = True

    key = await upload(client, storage, "avatar", "image/png", 1000)
    response = await save(client, photo_upload=key)

    assert response.status_code == 200
    assert (await me(client))["avatar_url"].startswith(f"{DOWNLOAD}avatars/")


# --- refused keys -------------------------------------------------------------------------------


async def put_in_bucket(client: httpx.AsyncClient, storage: FakeStorage, case: str) -> str:
    """A temporary photo key that is wrong in the way `case` names."""
    if case == "not_ours":
        storage.put("uploads/other/avatar.png", 1000, "image/png")
        return "uploads/other/avatar.png"
    if case == "lasting_key":
        storage.put("avatars/x/y.png", 1000, "image/png")
        return "avatars/x/y.png"
    if case == "wrong_kind":
        return await upload(client, storage, "poster", "image/jpeg", 1000)
    ticket = await client.post(
        "/api/v1/uploads/avatar/url", json={"content_type": "image/png", "size": 1000}
    )
    key = ticket.json()["key"]
    if case == "never_uploaded":
        return key
    if case == "trailing_newline":  # `$` alone would let it pass
        storage.put(key + "\n", 1000, "image/png")
        return key + "\n"
    if case == "too_big":
        storage.put(key, 5 * MB + 1, "image/png")
    elif case == "wrong_type":
        storage.put(key, 1000, "image/gif")
    return key


@pytest.mark.parametrize(
    "case",
    [
        "not_ours",
        "lasting_key",
        "wrong_kind",
        "never_uploaded",
        "too_big",
        "wrong_type",
        "trailing_newline",
    ],
)
async def test_a_bad_key_is_refused_under_its_field(
    client: httpx.AsyncClient, storage: FakeStorage, case: str
) -> None:
    key = await put_in_bucket(client, storage, case)
    before, files_before = await columns(), set(storage.files)

    response = await save(client, photo_upload=key)

    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "upload_missing"
    assert error["message"].startswith("photo_upload:")
    assert await columns() == before
    assert set(storage.files) == files_before  # nothing was copied


# --- a failed save ------------------------------------------------------------------------------


async def test_a_failed_save_leaves_no_copy_and_keeps_the_old_photo(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    _, old_avatar, _ = await columns()
    await make_account("bob")  # takes the name ada now asks for
    photo = await upload(client, storage, "avatar", "image/png", 1000)

    response = await save(client, username="bob", photo_upload=photo)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "username_taken"
    assert lasting(storage) == [old_avatar]  # the new copy is gone
    assert storage.deleted and old_avatar not in storage.deleted
    assert (await columns())[1] == old_avatar
    assert photo in storage.files  # the form can be sent again

    retry = await save(client, username="ada", photo_upload=photo)
    assert retry.status_code == 200


async def test_a_failed_save_does_not_remove_the_photo(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    _, old_avatar, _ = await columns()
    await make_account("bob")

    response = await save(client, username="bob", photo_remove=True)

    assert response.status_code == 409
    assert (await columns())[1] == old_avatar
    assert old_avatar in storage.files and storage.deleted == []


# --- where the photo is shown -------------------------------------------------------------------


async def test_me_after_sign_up_and_login_has_no_photo_and_no_key(
    client: httpx.AsyncClient,
) -> None:
    body = await me(client)
    assert body["avatar_url"] is None and "banner_url" not in body

    login = await client.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "ada password"}
    )
    assert login.json()["avatar_url"] is None


async def test_login_gives_the_signed_link(client: httpx.AsyncClient, storage: FakeStorage) -> None:
    await attach(client, storage)
    _, avatar_key, _ = await columns()

    login = await client.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "ada password"}
    )

    assert login.json()["avatar_url"] == f"{DOWNLOAD}{avatar_key}"


async def add_project(slug: str) -> None:
    """A published project of ada, without files (a row is enough to show its owner)."""
    async with SessionFactory() as db:
        owner_id = await db.scalar(select(User.id).where(User.username == "ada"))
        db.add(
            Project(id=uuid.uuid4(), slug=slug, published_at=datetime.now(UTC), owner_id=owner_id)
        )
        await db.commit()


async def test_profile_feed_and_project_page_show_the_signed_photo(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    _, avatar_key, _ = await columns()
    await add_project("first")
    signed_photo = f"{DOWNLOAD}{avatar_key}"

    profile = await client.get("/api/v1/users/ada")
    feed = await client.get("/api/v1/projects")
    page = await client.get("/api/v1/projects/by-slug/first")

    body = profile.json()
    assert body["user"]["avatar_url"] == signed_photo
    assert "banner_url" not in body["user"]
    assert body["projects"][0]["owner"]["avatar_url"] == signed_photo  # profile cards
    assert feed.json()["items"][0]["owner"]["avatar_url"] == signed_photo
    assert page.json()["owner"]["avatar_url"] == signed_photo
    for response in (profile, feed, page):
        assert "avatar_key" not in response.text
        # The raw key is only ever seen inside the signed link.
        assert response.text.count(avatar_key) == response.text.count(signed_photo)


async def test_without_an_upload_the_profile_has_the_stored_photo(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await set_avatar_url(GITHUB_PHOTO)
    await add_project("first")

    body = (await client.get("/api/v1/users/ada")).json()
    feed = (await client.get("/api/v1/projects")).json()

    assert body["user"]["avatar_url"] == GITHUB_PHOTO
    assert body["projects"][0]["owner"]["avatar_url"] == GITHUB_PHOTO
    assert feed["items"][0]["owner"]["avatar_url"] == GITHUB_PHOTO


async def test_the_old_address_of_a_renamed_account_shows_its_photo(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage)
    _, avatar_key, _ = await columns()
    await save(client, username="countess")

    body = (await client.get("/api/v1/users/ada")).json()

    assert body["user"]["username"] == "countess"
    assert body["user"]["avatar_url"] == f"{DOWNLOAD}{avatar_key}"
