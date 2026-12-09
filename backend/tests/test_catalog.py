from httpx import AsyncClient

from app.accounts.schemas import USERNAME
from app.catalog import RESERVED_USERNAMES


async def test_catalog_lists_choices_limits_and_tech(client: AsyncClient) -> None:
    response = await client.get("/api/v1/catalog")

    assert response.status_code == 200
    body = response.json()
    assert {"id": "mobile_app", "label": "Mobile app"} in body["project_types"]
    assert "post_languages" not in body  # removed with Get it running (D29)
    assert body["required_fields"] == [
        "name",
        "short_description",
        "project_type",
        "category",
        "problem",
        "outcome",
        "license",
        "status",
        "languages",
        "tools",
        "deliverables",
        "repo_url",
        "video",
    ]
    assert body["text_limits"]["name"] == 80

    assert (body["max_languages"], body["max_tools"]) == (7, 5)
    assert body["upload_rules"]["video"]["max_bytes"] == 300 * 1024 * 1024
    assert body["upload_rules"]["image"] == {
        "content_types": ["image/jpeg", "image/png", "image/webp", "image/gif"],
        "max_bytes": 10 * 1024 * 1024,
    }
    tech = {t["name"]: t for t in body["tech"]}
    assert tech["Next.js"] == {"name": "Next.js", "group": "Frontend", "icon": "nextdotjs"}
    assert tech["pyannote.audio"]["icon"] is None  # no logo in simple-icons: letter badge
    # every technology of the reflex sample is in the catalog
    for name in ["Python", "TypeScript", "JavaScript", "Starlette", "Granian", "Socket.IO"]:
        assert name in tech


async def test_catalog_gives_the_username_rules_the_server_uses(client: AsyncClient) -> None:
    rules = (await client.get("/api/v1/catalog")).json()["username_rules"]

    assert rules["pattern"] == USERNAME.pattern
    assert set(rules["reserved"]) == set(RESERVED_USERNAMES)
    # The same pattern works in the browser: no Python-only syntax.
    assert "(?P" not in rules["pattern"] and r"\A" not in rules["pattern"]


async def test_catalog_gives_the_profile_limits_the_server_uses(client: AsyncClient) -> None:
    limits = (await client.get("/api/v1/catalog")).json()["profile_limits"]

    assert limits == {
        "display_name": 60,
        "headline": 80,
        "bio": 160,
        "company": 60,
        "location": 60,
        "public_email": 254,
    }


async def test_catalog_says_whether_github_sign_in_is_set_up(client: AsyncClient) -> None:
    body = (await client.get("/api/v1/catalog")).json()

    assert body["github_sign_in"] is True  # the tests set both OAuth settings
    assert "test-client-secret" not in str(body)
