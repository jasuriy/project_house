"""A YouTube video as the demo (docs/specs/2026-12-14-youtube-demo.md): reading the ID, finding it
in a README, and the oEmbed check in /repos/preview. YouTube is a MockTransport; no network."""

from collections.abc import Callable

import httpx
import pytest
from httpx import AsyncClient

from app.github import GitHub, get_github
from app.main import app
from app.youtube import pick_youtube, video_id
from tests.fakes import GitHubRoutes, repo_routes

ID = "qgG5Jhi_Els"


@pytest.mark.parametrize(
    "url",
    [
        f"https://www.youtube.com/watch?v={ID}",
        f"https://youtube.com/watch?v={ID}&t=30s",
        f"https://www.youtube.com/watch?feature=share&v={ID}",
        f"http://m.youtube.com/watch?v={ID}",
        f"https://youtu.be/{ID}",
        f"https://youtu.be/{ID}?t=10",
        f"https://www.youtube.com/embed/{ID}",
        f"https://www.youtube.com/embed/{ID}/",
        f"https://m.youtube.com/shorts/{ID}",
        f"  https://WWW.YouTube.com/watch?v={ID}  ",
    ],
)
def test_video_id_reads_every_link_form(url: str) -> None:
    assert video_id(url) == ID


@pytest.mark.parametrize(
    "url",
    [
        f"https://evil.com/watch?v={ID}",
        f"https://youtube.com.evil.com/watch?v={ID}",
        f"https://notyoutube.com/watch?v={ID}",
        f"https://youtu.be.evil.com/{ID}",
        f"ftp://youtu.be/{ID}",
        f"//youtu.be/{ID}",
        "https://www.youtube.com/watch?v=short",  # 5 characters
        f"https://www.youtube.com/watch?v={ID}x",  # 12 characters
        "https://www.youtube.com/watch?v=abc def ghi",
        "https://www.youtube.com/watch?v=abc$defghij",
        "https://www.youtube.com/watch",
        "https://www.youtube.com/playlist?list=PL1234567890",
        "https://www.youtube.com/channel/UC1234567890abc",
        f"https://www.youtube.com/embed/{ID}x",
        "https://www.youtube.com/embed/",
        "https://youtu.be/",
        "https://[broken/",
        "",
    ],
)
def test_video_id_refuses_other_hosts_forms_and_ids(url: str) -> None:
    assert video_id(url) is None


# The README lines of docs/specs/2026-12-14-youtube-demo.md section 2 (the fastapi ID is made up).
FZF = (
    '<a title="Vim universe" href="https://www.youtube.com/watch?v=qgG5Jhi_Els">'
    '<img src="https://i.ytimg.com/vi/qgG5Jhi_Els/hqdefault.jpg" width="640"></a>'
)
LAZYGIT = (
    '[<img src="https://i.imgur.com/xyz.png" >](https://youtu.be/CPLdltN7wgE)\n'
    "- [Tutorial](https://www.youtube.com/watch?v=VDXvbHZYeKY)"
)
FASTAPI = (
    '<a href="https://www.youtube.com/watch?v=mpR8ngthqiE">\n'
    '  <img src="https://fastapi.tiangolo.com/img/doc.png" alt="doc">\n</a>'
)
GITUI = "Talk at the meetup: [gitui](https://www.youtube.com/watch?v=Pb2R2vzrWbM)"
NANOGPT = (
    "Lecture: https://www.youtube.com/watch?v=kCc8FmEb1nY and [video](https://youtu.be/kCc8FmEb1nY)"
)


@pytest.mark.parametrize(
    ("readme", "expected"),
    [
        (FZF, "qgG5Jhi_Els"),
        (LAZYGIT, "CPLdltN7wgE"),
        (FASTAPI, "mpR8ngthqiE"),
        (GITUI, None),
        (NANOGPT, None),
        (f"[![demo](https://x.png)](https://youtu.be/{ID})", ID),
        (f"[ ![demo](https://x.png) ](<https://youtu.be/{ID}>)", ID),
        (f'<A HREF="https://youtu.be/{ID}" target="_blank"><IMG SRC="x.png"></A>', ID),
    ],
)
def test_pick_youtube_takes_only_a_link_around_a_picture(readme: str, expected: str | None) -> None:
    assert pick_youtube(readme) == expected


def test_pick_youtube_first_youtube_picture_link_wins_and_other_links_are_skipped() -> None:
    readme = (
        f'[![a](x.png)](https://example.com/a) <a href="https://example.com"><img src=y.png></a>\n'
        f'<a href="https://youtu.be/{ID}">text only</a> <a href="https://example.com">z</a>\n'
        f"[![b](x.png)](https://youtu.be/AAAAAAAAAAA) [![c](x.png)](https://youtu.be/BBBBBBBBBBB)"
    )

    assert pick_youtube(readme) == "AAAAAAAAAAA"


FAST_ALPR = (
    "[![ALPR Demo Animation](https://raw.githubusercontent.com/ankandrew/fast-alpr/f672fbb/"
    "assets/alpr.gif)](https://youtu.be/-TPJot7-HTs?t=652)"
)


@pytest.mark.parametrize(
    ("readme", "expected"),
    [
        (FAST_ALPR, None),
        (f"{FAST_ALPR}\n[![b](x.png)](https://youtu.be/{ID})", ID),
        (f'<a href="https://youtu.be/{ID}"><img src="x.GIF?raw=true"></a>', None),
        (f'<a href="https://youtu.be/{ID}"><img src="x.gif.png"></a>', ID),
        (f"[<img src='x.gif#top'>](https://youtu.be/{ID})", None),
        (f"[![a](<x.gif>)](https://youtu.be/{ID})", None),
    ],
)
def test_pick_youtube_skips_a_link_around_a_gif(readme: str, expected: str | None) -> None:
    assert pick_youtube(readme) == expected


def test_a_picture_after_a_closed_link_is_not_that_links_picture() -> None:
    # The <img> sits outside the </a>: the link wraps text only.
    readme = f'<a href="https://youtu.be/{ID}">watch</a> <img src="x.png">'

    assert pick_youtube(readme) is None


# --- POST /repos/preview ----------------------------------------------------------------------

README = f"intro\n[![demo](https://x.png)](https://youtu.be/{ID})\n"


def preview_with_oembed(
    github_routes: GitHubRoutes, readme: str, oembed: Callable[[httpx.Request], httpx.Response]
) -> list[httpx.Request]:
    """The fake GitHub answers its own API; every request to YouTube goes to `oembed`."""
    github_routes.update(repo_routes("o", "r", readme))
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.host == "www.youtube.com":
            seen.append(request)
            return oembed(request)
        return github_routes.get(request.url.path, httpx.Response(404))

    app.dependency_overrides[get_github] = lambda: GitHub(transport=httpx.MockTransport(answer))
    return seen


async def preview(client: AsyncClient) -> dict:
    response = await client.post("/api/v1/repos/preview", json={"url": "github.com/o/r"})
    assert response.status_code == 200, response.text
    return response.json()


async def test_preview_gives_the_youtube_id_when_oembed_answers_200(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes
) -> None:
    seen = preview_with_oembed(
        github_routes, README, lambda request: httpx.Response(200, json={"title": "t"})
    )

    assert (await preview(client))["demo_youtube"] == ID
    assert len(seen) == 1  # asked once
    assert seen[0].url.path == "/oembed"
    assert seen[0].url.params["url"] == f"https://www.youtube.com/watch?v={ID}"
    assert seen[0].url.params["format"] == "json"


@pytest.mark.parametrize("status", [400, 401, 404, 500])
async def test_preview_gives_null_when_oembed_refuses(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes, status: int
) -> None:
    preview_with_oembed(github_routes, README, lambda request: httpx.Response(status))

    assert (await preview(client))["demo_youtube"] is None


@pytest.mark.parametrize("error", [httpx.ConnectTimeout("slow"), httpx.ConnectError("down")])
async def test_preview_gives_null_when_oembed_times_out_or_is_unreachable(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes, error: httpx.HTTPError
) -> None:
    def fail(request: httpx.Request) -> httpx.Response:
        raise error

    preview_with_oembed(github_routes, README, fail)

    body = await preview(client)

    assert body["demo_youtube"] is None
    assert body["html_url"] == "https://github.com/o/r"  # the rest of the preview still works


async def test_preview_without_a_youtube_picture_link_never_calls_oembed(
    client: AsyncClient, author: dict, github_routes: GitHubRoutes
) -> None:
    seen = preview_with_oembed(
        github_routes, f"[plain](https://youtu.be/{ID})", lambda request: httpx.Response(200)
    )

    assert (await preview(client))["demo_youtube"] is None
    assert seen == []
