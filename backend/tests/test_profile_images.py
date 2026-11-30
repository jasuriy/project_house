"""Profile photo and banner (author details, Part D): the upload links, saving a photo or banner on
Edit profile, removing them, a failed save, and the signed links everywhere a person is shown.
R2 is the fake storage of tests/fakes.py: it is never touched."""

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
# What each image's field in the form is called, and its kind of upload.
FIELDS = {"avatar": "photo_upload", "banner": "banner_upload"}


async def columns() -> tuple[uuid.UUID, str | None, str | None, str | None]:
    """The saved user's id, avatar_key, banner_key and avatar_url, read straight from the table."""
    async with SessionFactory() as db:
        user = await db.scalar(select(User).where(User.username == "ada"))
        return user.id, user.avatar_key, user.banner_key, user.avatar_url


async def set_avatar_url(value: str) -> None:
    async with SessionFactory() as db:
        user = await db.scalar(select(User).where(User.username == "ada"))
        user.avatar_url = value
        await db.commit()


async def me(client: httpx.AsyncClient) -> dict:
    return (await client.get("/api/v1/auth/me")).json()


async def attach(client: httpx.AsyncClient, storage: FakeStorage, kind: str) -> str:
    """Uploads a PNG as `kind` and saves the form with it. Returns the temporary key."""
    key = await upload(client, storage, kind, "image/png", 1000)
    response = await save(client, **{FIELDS[kind]: key})
    assert response.status_code == 200, response.text
    return key


def lasting(storage: FakeStorage, folder: str) -> list[str]:
    return [k for k in storage.files if k.startswith(f"{folder}/")]


# --- the upload link ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("kind", "content_type", "limit_mb"),
    [
        ("avatar", "image/jpeg", 5),
        ("avatar", "image/png", 5),
        ("avatar", "image/webp", 5),
        ("banner", "image/jpeg", 10),
        ("banner", "image/png", 10),
        ("banner", "image/webp", 10),
    ],
)
async def test_the_link_is_given_for_an_allowed_image_up_to_its_limit(
    client: httpx.AsyncClient, kind: str, content_type: str, limit_mb: int
) -> None:
    url = f"/api/v1/uploads/{kind}/url"

    ok = await client.post(url, json={"content_type": content_type, "size": limit_mb * MB})
    too_big = await client.post(url, json={"content_type": content_type, "size": limit_mb * MB + 1})

    assert ok.status_code == 200
    ticket = ok.json()
    assert re.fullmatch(rf"uploads/[0-9a-f]{{32}}/{kind}\.(jpg|png|webp)", ticket["key"])
    assert ticket["headers"] == {"Content-Type": content_type}
    assert too_big.status_code == 422
    assert too_big.json()["error"]["code"] == "upload_too_large"
    assert f"{limit_mb} MB" in too_big.json()["error"]["message"]


@pytest.mark.parametrize("kind", ["avatar", "banner"])
@pytest.mark.parametrize("content_type", ["image/svg+xml", "image/gif", "video/mp4"])
async def test_the_link_is_refused_for_other_types(
    client: httpx.AsyncClient, kind: str, content_type: str
) -> None:
    response = await client.post(
        f"/api/v1/uploads/{kind}/url", json={"content_type": content_type, "size": 10}
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "upload_type_not_allowed"


async def test_the_first_frame_still_takes_only_a_jpeg(client: httpx.AsyncClient) -> None:
    png = await client.post(
        "/api/v1/uploads/poster/url", json={"content_type": "image/png", "size": 5}
    )
    jpeg = await client.post(
        "/api/v1/uploads/poster/url", json={"content_type": "image/jpeg", "size": 5}
    )

    assert png.status_code == 422
    assert jpeg.json()["key"].endswith("/poster.jpg")


@pytest.mark.parametrize("kind", ["avatar", "banner"])
async def test_a_visitor_cannot_ask_for_an_image_link(client: httpx.AsyncClient, kind: str) -> None:
    client.cookies.clear()

    response = await client.post(
        f"/api/v1/uploads/{kind}/url", json={"content_type": "image/png", "size": 10}
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "not_logged_in"


async def test_the_catalog_gives_the_image_rules(client: httpx.AsyncClient) -> None:
    rules = (await client.get("/api/v1/catalog")).json()["upload_rules"]

    types = ["image/jpeg", "image/png", "image/webp"]
    assert rules["avatar"] == {"content_types": types, "max_bytes": 5 * MB}
    assert rules["banner"] == {"content_types": types, "max_bytes": 10 * MB}


# --- saving an image ----------------------------------------------------------------------------


async def test_a_photo_and_a_banner_are_copied_to_lasting_keys(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    photo_tmp = await upload(client, storage, "avatar", "image/png", 1000)
    banner_tmp = await upload(client, storage, "banner", "image/webp", 2000)

    response = await save(client, photo_upload=photo_tmp, banner_upload=banner_tmp)

    assert response.status_code == 200, response.text
    user_id, avatar_key, banner_key, _ = await columns()
    assert re.fullmatch(r"avatars/[0-9a-f]{32}\.png", avatar_key)
    assert re.fullmatch(r"banners/[0-9a-f]{32}\.webp", banner_key)  # type decides ext
    # The key is public (the profile's image link): it must not carry the account's id.
    assert user_id.hex not in avatar_key + banner_key
    assert str(user_id) not in avatar_key + banner_key
    assert avatar_key in storage.files and banner_key in storage.files
    # The temporary files are left to the lifecycle rule, so a form sent again still works.
    assert photo_tmp in storage.files and banner_tmp in storage.files
    assert storage.deleted == []
    body = response.json()
    assert body["avatar_url"] == f"{DOWNLOAD}{avatar_key}"
    assert body["banner_url"] == f"{DOWNLOAD}{banner_key}"
    assert "avatar_key" not in response.text and "banner_key" not in response.text


async def test_the_uploaded_photo_wins_over_the_stored_address(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await set_avatar_url(GITHUB_PHOTO)
    assert (await me(client))["avatar_url"] == GITHUB_PHOTO  # nothing uploaded: the address shows

    await attach(client, storage, "avatar")

    _, avatar_key, _, avatar_url = await columns()
    assert (await me(client))["avatar_url"] == f"{DOWNLOAD}{avatar_key}"
    assert avatar_url == GITHUB_PHOTO  # kept; only Remove photo clears it


async def test_replacing_deletes_the_old_files_after_the_save(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "avatar")
    await attach(client, storage, "banner")
    _, old_avatar, old_banner, _ = await columns()

    await attach(client, storage, "avatar")
    await attach(client, storage, "banner")

    _, new_avatar, new_banner, _ = await columns()
    assert new_avatar != old_avatar and new_banner != old_banner
    assert storage.deleted == [old_avatar, old_banner]
    assert lasting(storage, "avatars") == [new_avatar]
    assert lasting(storage, "banners") == [new_banner]


async def test_saving_with_a_new_photo_keeps_the_banner(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "banner")
    _, _, banner_key, _ = await columns()

    await attach(client, storage, "avatar")

    assert (await columns())[2] == banner_key
    assert banner_key not in storage.deleted


async def test_a_form_without_image_fields_keeps_both_images(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "avatar")
    await attach(client, storage, "banner")
    before = await columns()

    response = await client.put("/api/v1/auth/me/profile", json={**FORM, "headline": "Changed"})

    assert response.status_code == 200
    assert response.json()["headline"] == "Changed"
    assert await columns() == before
    assert storage.deleted == []
    assert response.json()["avatar_url"] and response.json()["banner_url"]


async def test_removing_the_photo_clears_it_and_deletes_the_file(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "avatar")
    await attach(client, storage, "banner")
    _, avatar_key, banner_key, _ = await columns()

    response = await save(client, photo_remove=True)

    assert response.status_code == 200
    assert response.json()["avatar_url"] is None
    assert response.json()["banner_url"] == f"{DOWNLOAD}{banner_key}"  # the banner stays
    assert (await columns())[1:3] == (None, banner_key)
    assert storage.deleted == [avatar_key]


async def test_removing_the_banner_clears_it_and_deletes_the_file(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "banner")
    _, _, banner_key, _ = await columns()

    response = await save(client, banner_remove=True)

    assert response.status_code == 200
    assert response.json()["banner_url"] is None
    assert (await columns())[2] is None
    assert storage.deleted == [banner_key]


async def test_removing_the_photo_clears_a_github_photo_too(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await set_avatar_url(GITHUB_PHOTO)

    response = await save(client, photo_remove=True)

    assert response.status_code == 200
    assert response.json()["avatar_url"] is None  # the letter shows
    assert (await columns())[3] is None
    assert storage.deleted == []  # an address is not a file: nothing to delete


async def test_removing_an_image_that_is_not_there_is_fine(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    response = await save(client, photo_remove=True, banner_remove=True)

    assert response.status_code == 200
    assert storage.deleted == []


@pytest.mark.parametrize("kind", ["avatar", "banner"])
async def test_an_upload_and_a_remove_together_are_refused(
    client: httpx.AsyncClient, storage: FakeStorage, kind: str
) -> None:
    key = await upload(client, storage, kind, "image/png", 1000)
    remove = "photo_remove" if kind == "avatar" else "banner_remove"

    response = await save(client, **{FIELDS[kind]: key, remove: True})

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith(f"{FIELDS[kind]}:")
    assert lasting(storage, "avatars") == lasting(storage, "banners") == []


async def test_a_failed_to_delete_old_file_does_not_fail_the_save(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "avatar")
    storage.fail_deletes = True

    key = await upload(client, storage, "avatar", "image/png", 1000)
    response = await save(client, photo_upload=key)

    assert response.status_code == 200
    assert (await me(client))["avatar_url"].startswith(f"{DOWNLOAD}avatars/")


# --- refused keys -------------------------------------------------------------------------------


async def put_in_bucket(
    client: httpx.AsyncClient, storage: FakeStorage, case: str, kind: str
) -> str:
    """A temporary key for `kind` that is wrong in the way `case` names."""
    if case == "not_ours":
        storage.put("uploads/other/avatar.png", 1000, "image/png")
        return "uploads/other/avatar.png"
    if case == "lasting_key":
        storage.put(f"{kind}s/x/y.png", 1000, "image/png")
        return f"{kind}s/x/y.png"
    if case == "wrong_kind":
        other = "banner" if kind == "avatar" else "avatar"
        return await upload(client, storage, other, "image/png", 1000)
    ticket = await client.post(
        f"/api/v1/uploads/{kind}/url", json={"content_type": "image/png", "size": 1000}
    )
    key = ticket.json()["key"]
    if case == "never_uploaded":
        return key
    if case == "trailing_newline":  # `$` alone would let it pass
        storage.put(key + "\n", 1000, "image/png")
        return key + "\n"
    if case == "too_big":
        limit = 5 * MB if kind == "avatar" else 10 * MB
        storage.put(key, limit + 1, "image/png")
    elif case == "wrong_type":
        storage.put(key, 1000, "image/gif")
    return key


@pytest.mark.parametrize("kind", ["avatar", "banner"])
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
    client: httpx.AsyncClient, storage: FakeStorage, kind: str, case: str
) -> None:
    key = await put_in_bucket(client, storage, case, kind)
    before, files_before = await columns(), set(storage.files)

    response = await save(client, **{FIELDS[kind]: key})

    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "upload_missing"
    assert error["message"].startswith(f"{FIELDS[kind]}:")
    assert await columns() == before
    assert set(storage.files) == files_before  # nothing was copied


async def test_a_refused_banner_leaves_no_copy_of_the_photo(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    photo = await upload(client, storage, "avatar", "image/png", 1000)
    banner = await put_in_bucket(client, storage, "never_uploaded", "banner")

    response = await save(client, photo_upload=photo, banner_upload=banner)

    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith("banner_upload:")
    assert lasting(storage, "avatars") == []  # the photo was never copied
    assert (await columns())[1] is None


# --- a failed save ------------------------------------------------------------------------------


async def test_a_failed_save_leaves_no_copy_and_keeps_the_old_images(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "avatar")
    await attach(client, storage, "banner")
    _, old_avatar, old_banner, _ = await columns()
    await make_account("bob")  # takes the name ada now asks for
    photo = await upload(client, storage, "avatar", "image/png", 1000)
    banner = await upload(client, storage, "banner", "image/png", 1000)

    response = await save(client, username="bob", photo_upload=photo, banner_upload=banner)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "username_taken"
    assert lasting(storage, "avatars") == [old_avatar]  # the new copies are gone
    assert lasting(storage, "banners") == [old_banner]
    assert storage.deleted and old_avatar not in storage.deleted
    assert old_banner not in storage.deleted
    assert (await columns())[1:3] == (old_avatar, old_banner)
    assert photo in storage.files and banner in storage.files  # the form can be sent again

    retry = await save(client, username="ada", photo_upload=photo, banner_upload=banner)
    assert retry.status_code == 200


async def test_a_failed_save_does_not_remove_an_image(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "avatar")
    _, old_avatar, _, _ = await columns()
    await make_account("bob")

    response = await save(client, username="bob", photo_remove=True)

    assert response.status_code == 409
    assert (await columns())[1] == old_avatar
    assert old_avatar in storage.files and storage.deleted == []


# --- where an image is shown --------------------------------------------------------------------


async def test_me_after_sign_up_and_login_has_no_banner_and_no_key(
    client: httpx.AsyncClient,
) -> None:
    body = await me(client)
    assert body["avatar_url"] is None and body["banner_url"] is None

    login = await client.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "ada password"}
    )
    assert login.json()["banner_url"] is None


async def test_login_gives_the_signed_links(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "avatar")
    await attach(client, storage, "banner")
    _, avatar_key, banner_key, _ = await columns()

    login = await client.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "ada password"}
    )

    assert login.json()["avatar_url"] == f"{DOWNLOAD}{avatar_key}"
    assert login.json()["banner_url"] == f"{DOWNLOAD}{banner_key}"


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
    await attach(client, storage, "avatar")
    await attach(client, storage, "banner")
    _, avatar_key, banner_key, _ = await columns()
    await add_project("first")
    signed_photo = f"{DOWNLOAD}{avatar_key}"

    profile = await client.get("/api/v1/users/ada")
    feed = await client.get("/api/v1/projects")
    page = await client.get("/api/v1/projects/by-slug/first")

    body = profile.json()
    assert body["user"]["avatar_url"] == signed_photo
    assert body["user"]["banner_url"] == f"{DOWNLOAD}{banner_key}"
    assert body["projects"][0]["owner"]["avatar_url"] == signed_photo  # profile cards
    assert feed.json()["items"][0]["owner"]["avatar_url"] == signed_photo
    assert page.json()["owner"]["avatar_url"] == signed_photo
    assert "banner_url" not in page.json()["owner"]  # the owner gets the photo only
    for response in (profile, feed, page):
        assert "avatar_key" not in response.text and "banner_key" not in response.text
        # The raw key is only ever seen inside the signed link.
        assert response.text.count(avatar_key) == response.text.count(signed_photo)


async def test_without_images_the_profile_has_the_stored_photo_and_no_banner(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await set_avatar_url(GITHUB_PHOTO)
    await add_project("first")

    body = (await client.get("/api/v1/users/ada")).json()
    feed = (await client.get("/api/v1/projects")).json()

    assert body["user"]["avatar_url"] == GITHUB_PHOTO
    assert body["user"]["banner_url"] is None
    assert body["projects"][0]["owner"]["avatar_url"] == GITHUB_PHOTO
    assert feed["items"][0]["owner"]["avatar_url"] == GITHUB_PHOTO


async def test_the_old_address_of_a_renamed_account_shows_its_banner(
    client: httpx.AsyncClient, storage: FakeStorage
) -> None:
    await attach(client, storage, "banner")
    _, _, banner_key, _ = await columns()
    await save(client, username="countess")

    body = (await client.get("/api/v1/users/ada")).json()

    assert body["user"]["username"] == "countess"
    assert body["user"]["banner_url"] == f"{DOWNLOAD}{banner_key}"
