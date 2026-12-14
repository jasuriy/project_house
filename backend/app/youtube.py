"""A YouTube video as the demo (docs/specs/2026-12-14-youtube-demo.md, section 5).

`video_id` reads the ID out of a link; `pick_youtube` finds the link in a README (no network);
`is_embeddable` asks YouTube's oEmbed once whether the video is live. Only the checked 11-character
ID is stored, and the page builds the embed and thumbnail addresses from it.
"""

import re
from urllib.parse import parse_qs, urlsplit

import httpx

VIDEO_ID_PATTERN = r"^[A-Za-z0-9_-]{11}$"
VIDEO_ID = re.compile(VIDEO_ID_PATTERN)
HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com"}
OEMBED_SECONDS = 3

# A YouTube link wrapped around a picture: [![alt](src)](url), [<img ..>](url) or
# <a href="url"> .. <img ..> .. </a> (which may span lines). A plain text link is no demo.
PICTURE_LINK = re.compile(
    r"""\[\s*(?:!\[[^\]]*\]\([^)]*\)|<img\b[^>]*>)\s*\]\(\s*<?([^)\s>]+)
    |<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>(?:(?!</a>).)*?<img\b""",
    re.IGNORECASE | re.DOTALL | re.VERBOSE,
)


def video_id(url: str) -> str | None:
    """The ID of a watch, youtu.be, embed or shorts link; None for anything else."""
    try:
        parts = urlsplit(url.strip())
    except ValueError:  # e.g. an unclosed "[" in the host
        return None
    if parts.scheme not in ("http", "https"):
        return None
    segments = parts.path.strip("/").split("/")
    if parts.hostname == "youtu.be":
        candidate = segments[0]
    elif parts.hostname in HOSTS and segments[0] == "watch":
        candidate = parse_qs(parts.query).get("v", [""])[0]
    elif parts.hostname in HOSTS and segments[0] in ("embed", "shorts") and len(segments) > 1:
        candidate = segments[1]
    else:
        return None
    return candidate if VIDEO_ID.fullmatch(candidate) else None


def pick_youtube(readme: str) -> str | None:
    """The ID of the first YouTube link in the README that is wrapped around a picture."""
    for match in PICTURE_LINK.finditer(readme):
        if found := video_id((match.group(1) or match.group(2)).replace("&amp;", "&")):
            return found
    return None


async def is_embeddable(youtube_id: str, transport: httpx.AsyncBaseTransport | None = None) -> bool:
    """True only when oEmbed answers 200 (400, 401, 404, a timeout or no network all mean no)."""
    try:
        async with httpx.AsyncClient(transport=transport, timeout=OEMBED_SECONDS) as client:
            response = await client.get(
                "https://www.youtube.com/oembed",
                params={"url": f"https://www.youtube.com/watch?v={youtube_id}", "format": "json"},
            )
    except httpx.HTTPError:
        return False
    return response.status_code == 200
