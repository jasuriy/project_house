"""Temporary uploads, shared by everything that takes a file from the browser (the upload page's
video and first frame, the profile photo).

The browser asks for a signed link and sends the file straight to R2's temporary folder `uploads/`
(emptied by a bucket lifecycle rule after a day); the code that keeps the file checks the key, then
copies it to a lasting key. Nothing here writes to the database.
"""

import logging
import re
import uuid

from app.catalog import UPLOAD_RULES
from app.errors import AppError
from app.projects.schemas import UploadRequest, UploadTicket
from app.storage import Storage, StoredFile

logger = logging.getLogger(__name__)

FILE_EXTENSIONS = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
# Only keys this API handed out may be used, so a request cannot copy any other stored file.
TEMP_KEYS = {
    "video": re.compile(r"^uploads/[0-9a-f]{32}/video\.(mp4|webm)$"),
    "image": re.compile(r"^uploads/[0-9a-f]{32}/image\.(jpg|png|webp|gif)$"),
    "poster": re.compile(r"^uploads/[0-9a-f]{32}/poster\.jpg$"),
    "avatar": re.compile(r"^uploads/[0-9a-f]{32}/avatar\.(jpg|png|webp)$"),
}


def create_upload(storage: Storage, kind: str, request: UploadRequest) -> UploadTicket:
    """Checks the file and signs a one-time link into the temporary folder."""
    rules = UPLOAD_RULES[kind]
    if request.content_type not in rules["content_types"]:
        allowed = ", ".join(rules["content_types"])
        raise AppError(422, "upload_type_not_allowed", f"Allowed types: {allowed}")
    if request.size > rules["max_bytes"]:
        limit_mb = rules["max_bytes"] // (1024 * 1024)
        raise AppError(422, "upload_too_large", f"The file must be at most {limit_mb} MB")

    extension = FILE_EXTENSIONS[request.content_type]
    key = f"uploads/{uuid.uuid4().hex}/{kind}.{extension}"
    return UploadTicket(
        upload_url=storage.presign_put(key, request.content_type, request.size),
        key=key,
        headers={"Content-Type": request.content_type},
    )


async def checked_upload(storage: Storage, kind: str, key: str) -> StoredFile | None:
    """The temporary file if it is one of ours, was really uploaded and follows the rules."""
    if not TEMP_KEYS[kind].fullmatch(key):  # not match: `$` would let a trailing newline through
        return None
    stored = await storage.head(key)
    rules = UPLOAD_RULES[kind]
    if stored is None or stored.content_type not in rules["content_types"]:
        return None
    return stored if stored.size <= rules["max_bytes"] else None


async def delete_quietly(storage: Storage, keys: list[str]) -> None:
    """Clean-up only: a failure is logged, never shown to the person."""
    for key in keys:
        try:
            await storage.delete(key)
        except Exception:
            logger.exception("Could not delete %s; it is left in the bucket", key)
