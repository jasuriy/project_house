"""Where the API may send a browser after GitHub sign-in (?next=).

An allow-list of this site's page shapes, not a URL parser: Python's URL tools do not clean "."
segments, tabs and backslashes the way browsers do, so "parse and check" would be a new way
around the rule. Anything else becomes the feed.
"""

import re

# A project page may carry #comment-<id>: the link a visitor's Reply sends through login.
PAGES = re.compile(
    r"^/(?:new|settings/profile|projects/[a-z0-9-]{1,80}(?:#comment-[0-9a-f-]{36})?|u/[a-z0-9-]{1,30})?$"
)


def safe_next(raw: str | None) -> str:
    return raw if raw and PAGES.fullmatch(raw) else "/"
