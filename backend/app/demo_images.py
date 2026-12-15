"""Demo pictures taken from a README (docs/specs/2026-12-09-image-demo.md, sections 3-5).

`pick_demo_images` chooses candidate addresses from the README text (no network). `download_first`
is the one place the server fetches an address it did not make itself, so it is the SSRF guard:
only GitHub hosts, redirects followed by hand, the type read from the file's own first bytes.
"""

import asyncio
import io
import re
import struct
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit

import httpx
from PIL import Image

from app.catalog import UPLOAD_RULES

MAX_CANDIDATES = 5
MAX_BYTES = UPLOAD_RULES["image"]["max_bytes"]
HEAD_BYTES = 64 * 1024  # enough for the type and the size of any picture we accept
MIN_WIDTH = 400
MAX_ASPECT = 3  # wider than 3:1 is a banner, not a demo
MAX_REDIRECTS = 3
TOTAL_SECONDS = 10

IMAGE_REF = re.compile(
    r"""!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']""", re.IGNORECASE
)
# A Markdown "# Title" line or an HTML <h1>..</h1>..<h6>; only the level and the text are used.
HEADING = re.compile(r"^(#{1,6})[ \t]+([^\n]+)$|<h([1-6])\b[^>]*>(.*?)</h\3>", re.I | re.M | re.S)
NOT_A_DEMO = (
    "shields.io", "badge", "travis-ci", "codecov", "circleci", "badgen",
    "/actions/workflows/", ".svg", "deepwiki", "pepy.tech", "star-history",
)  # fmt: skip
NOT_A_DEMO_NAME = ("logo", "icon", "sponsor", "avatar", "hero")

START_HOSTS = {
    "raw.githubusercontent.com",
    "github.com",
    "user-images.githubusercontent.com",
    "private-user-images.githubusercontent.com",
}
REDIRECT_HOSTS = START_HOSTS | {
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
}
ASSET_BUCKET = re.compile(r"github-production-user-asset-[a-z0-9]+\.s3\.amazonaws\.com")
GITHUB_FILE_PATH = re.compile(r"^/[^/]+/[^/]+/(raw|blob|releases/download)/|^/user-attachments/")
BLOB_LINK = re.compile(r"^https://github\.com/([^/]+/[^/]+)/blob/([^?#]+)")

TYPES = {"image/jpeg": "JPEG", "image/png": "PNG", "image/gif": "GIF", "image/webp": "WEBP"}


def is_allowed(url: str, redirect: bool = False) -> bool:
    """https, a GitHub host and no login or port in the address. A redirect may also end on the
    hosts GitHub serves files from."""
    try:
        parsed = httpx.URL(url)
    except httpx.InvalidURL:
        return False
    if parsed.scheme != "https" or parsed.userinfo or parsed.port is not None:
        return False
    if parsed.host == "github.com":  # only its file addresses, not the site's pages
        return bool(GITHUB_FILE_PATH.match(parsed.path))
    if redirect:
        return parsed.host in REDIRECT_HOSTS or bool(ASSET_BUCKET.fullmatch(parsed.host))
    return parsed.host in START_HOSTS


def _start(match: re.Match[str]) -> int:
    return match.start()


def pick_demo_images(readme: str, owner: str, repo: str) -> list[str]:
    """The first MAX_CANDIDATES README pictures that are not badges, logos, under a sponsor heading
    or off GitHub; in the README's order, as absolute addresses (spec section 5, steps 1 to 4)."""
    base = f"https://raw.githubusercontent.com/{owner}/{repo}/HEAD/"
    picked: list[str] = []
    sponsor_level = None  # the level of the "sponsor" heading whose section we are in
    for match in sorted([*HEADING.finditer(readme), *IMAGE_REF.finditer(readme)], key=_start):
        if match.re is HEADING:
            level = len(match.group(1)) if match.group(1) else int(match.group(3))
            if sponsor_level and level <= sponsor_level:
                sponsor_level = None  # the next heading of the same or a higher level ends it
            if sponsor_level is None and "sponsor" in (match.group(2) or match.group(4)).lower():
                sponsor_level = level
            continue
        if sponsor_level:
            continue
        ref = (match.group(1) or match.group(2)).replace("&amp;", "&")
        # A path starting with "/" is from the repository's root, not from the host's.
        url = urljoin(base, ref if re.match(r"(https?:)?//", ref) else ref.lstrip("/"))
        if blob := BLOB_LINK.match(url):
            url = f"https://raw.githubusercontent.com/{blob.group(1)}/{blob.group(2)}"
        file_name = urlsplit(url).path.rsplit("/", 1)[-1].lower()
        if (
            url in picked
            or any(word in url.lower() for word in NOT_A_DEMO)
            or any(word in file_name for word in NOT_A_DEMO_NAME)
            or not is_allowed(url)
        ):
            continue
        picked.append(url)
        if len(picked) == MAX_CANDIDATES:
            break
    return picked


# --- download ------------------------------------------------------------------------------------


@dataclass
class Downloaded:
    url: str
    content_type: str
    data: bytes


def _webp_size(head: bytes) -> tuple[int, int]:
    """Pillow decodes a whole WebP on open, so a first-bytes read cannot use it: read the size
    from the three WebP header layouts here."""
    kind = head[12:16]
    if kind == b"VP8X":
        return 1 + int.from_bytes(head[24:27], "little"), 1 + int.from_bytes(head[27:30], "little")
    if kind == b"VP8 ":
        width, height = struct.unpack("<HH", head[26:30])
        return width & 0x3FFF, height & 0x3FFF
    if kind == b"VP8L":
        bits = int.from_bytes(head[21:25], "little")
        return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    raise ValueError("not a WebP header")


def _sniff(head: bytes) -> str | None:
    """The content type from the first bytes alone (never the header or the name); SVG is none."""
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return None


def usable_type(head: bytes) -> str | None:
    """The content type when the first bytes are a JPEG, PNG, GIF or WebP at least MIN_WIDTH wide
    and at most MAX_ASPECT:1; otherwise None. Reads only the header, never decodes."""
    content_type = _sniff(head)
    if content_type is None:
        return None
    try:
        if content_type == "image/webp":
            width, height = _webp_size(head)
        else:
            width, height = Image.open(io.BytesIO(head), formats=[TYPES[content_type]]).size
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        return None
    return content_type if width >= MIN_WIDTH and width <= MAX_ASPECT * height else None


async def _open(client: httpx.AsyncClient, url: str) -> httpx.Response | None:
    """A streaming 200 answer, following at most MAX_REDIRECTS redirects by hand so that every hop
    is checked against the allowlist before it is requested."""
    for hop in range(MAX_REDIRECTS + 1):
        if not is_allowed(url, redirect=hop > 0):
            return None
        response = await client.send(client.build_request("GET", url), stream=True)
        if response.is_redirect:
            url = str(response.url.join(response.headers["location"]))
            await response.aclose()
            continue
        if response.status_code == 200:
            return response
        await response.aclose()
        return None
    return None


async def _download(client: httpx.AsyncClient, url: str) -> Downloaded | None:
    response = await _open(client, url)
    if response is None:
        return None
    try:
        declared = response.headers.get("content-length", "")
        if declared.isdigit() and int(declared) > MAX_BYTES:
            return None
        data = bytearray()
        content_type = None
        async for chunk in response.aiter_bytes():
            data += chunk
            if len(data) > MAX_BYTES:  # skipped, never cut: a cut picture would be broken
                return None
            if content_type is None and len(data) >= HEAD_BYTES:
                if (content_type := usable_type(bytes(data))) is None:
                    return None  # stops reading; the rest of the file is never fetched
        content_type = content_type or usable_type(bytes(data))
        return Downloaded(url, content_type, bytes(data)) if content_type else None
    finally:
        await response.aclose()


async def download_first(
    urls: list[str], transport: httpx.AsyncBaseTransport | None = None
) -> Downloaded | None:
    """The first address that is a usable picture, downloaded in full; None when there is none.
    Each candidate is read only as far as the first bytes unless it passes. A candidate that fails
    is skipped; TOTAL_SECONDS is the budget for the whole search."""
    try:
        async with asyncio.timeout(TOTAL_SECONDS), httpx.AsyncClient(transport=transport) as client:
            for url in urls[:MAX_CANDIDATES]:
                try:
                    if found := await _download(client, url):
                        return found
                except (httpx.HTTPError, httpx.InvalidURL):
                    continue
    except TimeoutError:
        pass
    return None
