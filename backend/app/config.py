"""Settings read from environment variables (and backend/.env in development)."""

import logging
import uuid
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    # No defaults on purpose: a missing value must stop the app, never fall back to a
    # development database or bucket by accident.
    database_url: str
    r2_account_id: str
    r2_access_key_id: str
    r2_secret_access_key: str
    r2_bucket: str
    # The site people use, e.g. https://projecthouse-pied.vercel.app (no trailing slash). Requests
    # that change data must come from it (Origin check in main.py), and the login cookie is
    # Secure when it starts with https://.
    site_origin: str

    # Optional. Without it GitHub allows 60 requests per hour per server address; a token
    # (no scopes needed for public repos) raises that to 5,000.
    github_api_token: str = ""

    # Optional. The Google Gemini key for the README reader (drafts the project type, category and
    # story on the upload page; the free tier is enough). Empty: the AI part is off and the
    # catalog says so; the rule-based fill still works.
    gemini_api_key: str = ""

    # Optional. The GitHub OAuth App for "Continue with GitHub" (accounts step 4). Empty: GitHub
    # sign-in is off and the pages do not show the button.
    github_client_id: str = ""
    github_client_secret: str = ""

    # Optional. Account ids (UUIDs) of the admins, separated by commas; empty: nobody is admin and
    # every /api/v1/admin request answers 404. A plain string on purpose: pydantic-settings would
    # read a list from an environment variable as JSON. Read it through admin_ids().
    admin_user_ids: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()


@lru_cache
def parse_admin_ids(raw: str) -> frozenset[uuid.UUID]:
    """The admin ids in the ADMIN_USER_IDS text. Blanks and empty items are skipped; an item that
    is not a UUID is logged (its position, never its text) and skipped, so a typo in this optional
    setting can never stop the API from starting. Cached, so a bad value is logged once."""
    ids = set()
    for position, item in enumerate(raw.split(","), start=1):
        item = item.strip()
        if not item:
            continue
        try:
            ids.add(uuid.UUID(item))
        except ValueError:
            logger.warning("ADMIN_USER_IDS item %d is not a valid account id; ignored", position)
    return frozenset(ids)


def admin_ids() -> frozenset[uuid.UUID]:
    return parse_admin_ids(get_settings().admin_user_ids)
