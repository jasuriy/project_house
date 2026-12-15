"""README pictures as the demo (docs/specs/2026-12-09-image-demo.md): the pick rule, the download
guard and the two endpoints that use them. GitHub's file hosts are a MockTransport; no network."""

import io
from collections.abc import AsyncIterator, Iterator

import httpx
import pytest
from httpx import AsyncClient
from PIL import Image

from app.demo_images import is_allowed, pick_demo_images, usable_type
from app.github import GitHub, get_github
from app.main import app
from tests.fakes import FakeStorage, GitHubRoutes, repo_routes

MB = 1024 * 1024
RAW = "https://raw.githubusercontent.com/o/r/HEAD/"
URL = "/api/v1/repos/demo-image"


def picture(fmt: str, size: tuple[int, int] = (900, 500), **options: object) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, "red").save(out, fmt, **options)
    return out.getvalue()


# --- the pick rule: no network -----------------------------------------------------------------

README = """
[![CI](https://github.com/o/r/actions/workflows/ci.yml/badge.svg)](x)
![logo](https://raw.githubusercontent.com/o/r/main/img/logo.png)
<img src="docs/shot.png" width="300">
![two](/assets/two.gif "a title")
![three](https://github.com/o/r/blob/main/img/three.png?raw=true)
![four](https://github.com/user-attachments/assets/abc-123)
![off](https://example.com/off.png)
![sponsor](https://raw.githubusercontent.com/o/r/main/sponsor.png)
![five](https://user-images.githubusercontent.com/1/five.jpg)
![six](https://user-images.githubusercontent.com/1/six.jpg)
"""


def test_pick_rule_skips_badges_logos_and_other_hosts_and_resolves_paths() -> None:
    assert pick_demo_images(README, "o", "r") == [
        f"{RAW}docs/shot.png",  # relative path, an <img> tag
        f"{RAW}assets/two.gif",  # a path from the repository root
        "https://raw.githubusercontent.com/o/r/main/img/three.png",  # blob became raw
        "https://github.com/user-attachments/assets/abc-123",
        "https://user-images.githubusercontent.com/1/five.jpg",  # the sixth is not kept
    ]


def test_a_sponsor_section_is_skipped_until_the_next_heading_of_its_level() -> None:
    readme = f"""
![before]({RAW}before.png)
## Our Sponsors
![gold]({RAW}gold.png)
### Platinum
<img src="{RAW}platinum.png">
<h3>Silver</h3> <img src="{RAW}silver.png">
## Usage
![after]({RAW}after.png)
<h2>Sponsored by</h2> <img src="{RAW}html.png">
<h1>Docs</h1> ![last]({RAW}last.png)
"""

    assert pick_demo_images(readme, "o", "r") == [
        RAW + "before.png",
        RAW + "after.png",
        RAW + "last.png",
    ]


def test_a_hero_file_name_is_skipped() -> None:
    assert pick_demo_images(f"![a]({RAW}hero-banner.png) ![b]({RAW}shot.png)", "o", "r") == [
        RAW + "shot.png"
    ]


def test_a_release_asset_picture_is_picked() -> None:
    url = "https://github.com/o/r/releases/download/v1/demo.gif"

    assert pick_demo_images(f"![Intro]({url})", "o", "r") == [url]


def test_a_readme_without_a_usable_picture_gives_none() -> None:
    readme = "![b](https://img.shields.io/x.png) ![s](docs/diagram.svg) just text"

    assert pick_demo_images(readme, "o", "r") == []


@pytest.mark.parametrize(
    ("url", "redirect", "ok"),
    [
        ("https://raw.githubusercontent.com/o/r/HEAD/a.png", False, True),
        ("https://github.com/o/r/raw/main/a.png", False, True),
        ("https://github.com/user-attachments/assets/1", False, True),
        ("https://github.com/o/r/releases/download/v1/a.gif", False, True),  # a release asset
        ("https://github.com/o/r/releases", False, False),  # the releases page, not a file
        ("https://github.com/o/r/issues/1", False, False),  # a page of the site, not a file
        ("http://raw.githubusercontent.com/o/r/HEAD/a.png", False, False),  # https only
        ("https://raw.githubusercontent.com:8443/a.png", False, False),
        ("https://user@raw.githubusercontent.com/a.png", False, False),
        ("https://raw.githubusercontent.com.evil.com/a.png", False, False),
        ("https://evil.com/a.png", False, False),
        ("https://objects.githubusercontent.com/x", False, False),  # only after a redirect
        ("https://objects.githubusercontent.com/x", True, True),
        ("https://release-assets.githubusercontent.com/x", False, False),  # only after a redirect
        ("https://release-assets.githubusercontent.com/x", True, True),
        ("https://github-production-user-asset-6210df.s3.amazonaws.com/1/2", True, True),
        ("https://other-bucket.s3.amazonaws.com/1", True, False),
    ],
)
def test_allowlist(url: str, redirect: bool, ok: bool) -> None:
    assert is_allowed(url, redirect) is ok


def test_type_comes_from_the_first_bytes_and_the_size_from_the_header() -> None:
    wide = (900, 500)
    kinds = {
        "image/jpeg": picture("JPEG", wide),
        "image/png": picture("PNG", wide),
        "image/gif": picture("GIF", wide),
        "image/webp": picture("WEBP", wide),
    }
    for content_type, data in kinds.items():
        assert usable_type(data) == content_type
    assert usable_type(picture("WEBP", wide, lossless=True)) == "image/webp"
    # Pillow cannot open a cut WebP, so its size is read by hand: a cut file still passes.
    assert usable_type(picture("WEBP", wide)[:40]) == "image/webp"
    assert usable_type(picture("PNG", (399, 300))) is None  # under 400 px wide
    assert usable_type(picture("PNG", (1500, 400))) is None  # wider than 3:1
    assert (
        usable_type(b"<svg xmlns='http://www.w3.org/2000/svg' width='900' height='500'/>") is None
    )


# --- POST /repos/demo-image --------------------------------------------------------------------


class Hosts:
    """What GitHub's file hosts answer: `answers` maps an address to its response."""

    def __init__(self) -> None:
        self.answers: dict[str, httpx.Response] = {}
        self.requested: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requested.append(str(request.url))
        return self.answers.get(str(request.url), httpx.Response(404))


@pytest.fixture
def hosts() -> Iterator[Hosts]:
    fake = Hosts()
    app.dependency_overrides[get_github] = lambda: GitHub(transport=httpx.MockTransport(fake))
    yield fake
    app.dependency_overrides.pop(get_github, None)


async def test_the_first_usable_picture_is_stored_like_an_upload(
    client: AsyncClient, author: dict, storage: FakeStorage, hosts: Hosts
) -> None:
    png = picture("PNG")
    # The type is the file's own: the header says HTML, the name says .jpg.
    hosts.answers[RAW + "small.png"] = httpx.Response(200, content=picture("PNG", (300, 300)))
    hosts.answers[RAW + "shot%20one.jpg"] = httpx.Response(
        200, content=png, headers={"content-type": "text/html"}
    )

    response = await client.post(URL, json={"urls": [RAW + "small.png", RAW + "shot%20one.jpg"]})

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["content_type"] == "image/png" and body["size"] == len(png)
    assert body["file_name"] == "shot one.jpg"
    assert body["key"].startswith("uploads/") and body["key"].endswith("/image.png")
    assert body["url"] == f"https://r2.test/download/{body['key']}"
    assert storage.uploaded[body["key"]] == png
    assert storage.files[body["key"]].content_type == "image/png"
    assert len(storage.uploaded) == 1  # the small one was skipped, not stored


async def test_no_usable_candidate_is_204(
    client: AsyncClient, author: dict, storage: FakeStorage, hosts: Hosts
) -> None:
    svg = b"<svg xmlns='http://www.w3.org/2000/svg' width='900' height='500'/>"
    hosts.answers[RAW + "a.png"] = httpx.Response(200, content=svg)  # SVG named .png
    hosts.answers[RAW + "gone.png"] = httpx.Response(500)

    for urls in ([], [RAW + "a.png", RAW + "gone.png", RAW + "missing.png"]):
        response = await client.post(URL, json={"urls": urls})

        assert response.status_code == 204 and response.content == b""
    assert storage.uploaded == {}


async def test_a_picture_over_10_mb_is_skipped_never_cut(
    client: AsyncClient, author: dict, hosts: Hosts
) -> None:
    png = picture("PNG")

    async def endless() -> AsyncIterator[bytes]:  # no length announced: caught while streaming
        yield png
        for _ in range(11):
            yield b"\x00" * MB

    hosts.answers[RAW + "streamed.png"] = httpx.Response(200, content=endless())
    hosts.answers[RAW + "announced.png"] = httpx.Response(
        200, content=png, headers={"content-length": str(10 * MB + 1)}
    )
    hosts.answers[RAW + "ok.png"] = httpx.Response(200, content=png)

    response = await client.post(
        URL, json={"urls": [RAW + "streamed.png", RAW + "announced.png", RAW + "ok.png"]}
    )

    assert response.json()["file_name"] == "ok.png"
    assert response.json()["size"] == len(png)  # the whole file


async def test_addresses_off_the_allowlist_are_never_requested(
    client: AsyncClient, author: dict, hosts: Hosts
) -> None:
    urls = ["https://evil.com/a.png", "http://raw.githubusercontent.com/o/r/HEAD/a.png"]

    response = await client.post(URL, json={"urls": urls})

    assert response.status_code == 204
    assert hosts.requested == []


async def test_a_redirect_is_followed_by_hand_and_each_hop_is_checked(
    client: AsyncClient, author: dict, hosts: Hosts
) -> None:
    def to(location: str) -> httpx.Response:
        return httpx.Response(302, headers={"location": location})

    hosts.answers[RAW + "ok.png"] = to("https://objects.githubusercontent.com/real")
    hosts.answers["https://objects.githubusercontent.com/real"] = httpx.Response(
        200, content=picture("PNG")
    )
    hosts.answers[RAW + "evil.png"] = to("https://evil.com/a.png")
    hosts.answers[RAW + "loop.png"] = to(RAW + "loop.png")

    ok = await client.post(URL, json={"urls": [RAW + "ok.png"]})
    evil = await client.post(URL, json={"urls": [RAW + "evil.png"]})
    hosts.requested.clear()
    loop = await client.post(URL, json={"urls": [RAW + "loop.png"]})

    assert ok.status_code == 200
    assert evil.status_code == 204
    assert "https://evil.com/a.png" not in hosts.requested
    assert loop.status_code == 204
    assert len(hosts.requested) == 4  # the address and three redirects, then it gives up


async def test_at_most_five_addresses_are_taken(client: AsyncClient, author: dict) -> None:
    response = await client.post(URL, json={"urls": [RAW + "a.png"] * 6})

    assert response.status_code == 422


async def test_a_visitor_cannot_ask_the_server_to_download(client: AsyncClient) -> None:
    response = await client.post(URL, json={"urls": [RAW + "a.png"]})

    assert response.status_code == 401


# --- POST /repos/preview ----------------------------------------------------------------------


async def test_repo_preview_lists_the_demo_images_without_an_extra_github_call(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes
) -> None:
    github_routes.update(repo_routes("o", "r", README))
    requested: list[str] = []
    seen = GitHub(
        transport=httpx.MockTransport(
            lambda request: requested.append(str(request.url)) or github_routes[request.url.path]
        )
    )
    app.dependency_overrides[get_github] = lambda: seen

    response = await client.post("/api/v1/repos/preview", json={"url": "github.com/o/r"})

    assert response.status_code == 200, response.text
    assert response.json()["demo_images"] == pick_demo_images(README, "o", "r")
    assert len(response.json()["demo_images"]) == 5
    # Only the repository's own four API calls: nothing to a picture's host.
    assert {url.split("/")[2] for url in requested} == {"api.github.com"}
    assert len(requested) == 4
