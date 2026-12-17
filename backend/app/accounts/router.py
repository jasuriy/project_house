"""HTTP layer for accounts: the login cookie is set and cleared here; the rules live in
service.py.

The browser calls these through the site (/api/* is forwarded by Next.js), so the cookie
belongs to the site and is sent back with every later /api/* request.
"""

import base64
import json
import secrets
from dataclasses import dataclass
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Cookie, Depends, Response
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts import service
from app.accounts.dependencies import COOKIE, SessionToken, current_user
from app.accounts.github_oauth import GitHubOAuth, GitHubSignInFailed, get_github_oauth
from app.accounts.models import User
from app.accounts.paths import safe_next
from app.accounts.schemas import LogIn, Me, ProfileEdit, SignUp
from app.config import get_settings
from app.db import get_session
from app.errors import AppError
from app.projects import comments
from app.storage import Storage, get_storage

router = APIRouter(prefix="/api/v1/auth")

DbSession = Annotated[AsyncSession, Depends(get_session)]
OAuth = Annotated[GitHubOAuth, Depends(get_github_oauth)]
Files = Annotated[Storage, Depends(get_storage)]


def _cookie_rules() -> dict:
    return {
        "path": "/",
        "httponly": True,  # page scripts cannot read it
        "secure": get_settings().site_origin.startswith("https://"),
        "samesite": "lax",  # not sent on cross-site POSTs
    }


def _set_cookie(response: Response, token: str) -> None:
    max_age = int(service.SESSION_LIFETIME.total_seconds())
    response.set_cookie(COOKIE, token, max_age=max_age, **_cookie_rules())


@router.post("/signup", status_code=201)
async def sign_up(data: SignUp, session: DbSession, storage: Files, response: Response) -> Me:
    user, token = await service.sign_up(session, data)
    _set_cookie(response, token)
    return service.me_out(user, storage)


@router.post("/login")
async def log_in(data: LogIn, session: DbSession, storage: Files, response: Response) -> Me:
    user, token = await service.log_in(session, data)
    _set_cookie(response, token)
    return service.me_out(user, storage)


@router.post("/logout", status_code=204)
async def log_out(session: DbSession, response: Response, token: SessionToken = None) -> None:
    await service.log_out(session, token)
    response.delete_cookie(COOKIE, **_cookie_rules())


@router.get("/me")
async def me(
    user: Annotated[User, Depends(current_user)], session: DbSession, storage: Files
) -> Me:
    count, newest = await comments.unread(session, user.id)
    return service.me_out(user, storage).model_copy(
        update={"unread_notifications": count, "newest_unread_at": newest}
    )


@router.put("/me/profile")
async def update_profile(
    data: ProfileEdit,
    session: DbSession,
    storage: Files,
    user: Annotated[User, Depends(current_user)],
) -> Me:
    """Saves the Edit profile form: the whole form every time."""
    user = await service.update_profile(session, storage, user, data)
    return service.me_out(user, storage)


# --- GitHub (accounts step 4) ---------------------------------------------------------------------
#
# start: remembers the flow in a short cookie and sends the browser to GitHub.
# callback: GitHub sends the browser back here with a one-time code; the cookie proves this browser
# started the flow. Every redirect after the callback is a path on our own site, so the browser
# stays on the site (and the login cookie lands there), never on the API's own address.

FLOW_COOKIE = "ph_github"
FLOW_PATH = "/api/v1/auth/github"
FLOW_SECONDS = 10 * 60
CALLBACK_PATH = f"{FLOW_PATH}/callback"
Mode = Literal["login", "signup", "connect"]  # signup acts as login, but tells an existing account


@dataclass(frozen=True)
class Flow:
    state: str
    mode: Mode
    next: str
    user_id: str | None  # connect: who started it; the callback requires the same person


def _write_flow(flow: Flow) -> str:
    # URL-safe base64 without the "=" padding: only characters a cookie value takes unquoted.
    return base64.urlsafe_b64encode(json.dumps(flow.__dict__).encode()).decode().rstrip("=")


def _read_flow(raw: str | None) -> Flow | None:
    try:
        raw = raw or ""
        data = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
        flow = Flow(**data)
    except (ValueError, TypeError):
        return None
    return flow if flow.mode in ("login", "signup", "connect") and flow.state else None


def _redirect_uri() -> str:
    return f"{get_settings().site_origin}{CALLBACK_PATH}"


def _go(path: str) -> RedirectResponse:
    """A redirect to a page of this site, always clearing the flow cookie (with its own path)."""
    response = RedirectResponse(path, status_code=302)
    response.delete_cookie(FLOW_COOKIE, path=FLOW_PATH, **_flow_cookie_rules())
    return response


def _flow_cookie_rules() -> dict:
    rules = _cookie_rules()
    rules.pop("path")
    return rules


def _with_message(path: str, code: str) -> str:
    page, hash_, fragment = path.partition("#")  # the message goes before a #comment-<id>
    joiner = "&" if "?" in page else "?"
    return f"{page}{joiner}github={code}{hash_}{fragment}"


def _login_page(next_path: str, code: str) -> str:
    target = f"&next={quote(next_path, safe='')}" if next_path != "/" else ""
    return f"/login?github={code}{target}"


@router.get("/github/start")
async def github_start(
    session: DbSession,
    oauth: OAuth,
    next: str = "/",
    mode: Mode = "login",
    token: SessionToken = None,
) -> RedirectResponse:
    if not oauth.enabled:
        raise AppError(404, "github_off", "GitHub sign-in is not set up")
    target = safe_next(next)
    user_id = None
    if mode == "connect":
        user = await service.user_for_token(session, token)
        if user is None:
            return _go(f"/login?next={quote(target, safe='')}")
        user_id = str(user.id)
    flow = Flow(state=secrets.token_urlsafe(32), mode=mode, next=target, user_id=user_id)
    # The only redirect to another site, and only to GitHub's own sign-in page.
    response = RedirectResponse(oauth.authorize_url(flow.state, _redirect_uri()), status_code=302)
    response.set_cookie(
        FLOW_COOKIE, _write_flow(flow), max_age=FLOW_SECONDS, path=FLOW_PATH, **_flow_cookie_rules()
    )
    return response


@router.get("/github/callback")
async def github_callback(
    session: DbSession,
    oauth: OAuth,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    flow_cookie: Annotated[str | None, Cookie(alias=FLOW_COOKIE)] = None,
    token: SessionToken = None,
) -> RedirectResponse:
    flow = _read_flow(flow_cookie)
    # Compared as bytes: compare_digest refuses non-ASCII text, and `state` comes from the address.
    if flow is None or not state or not secrets.compare_digest(state.encode(), flow.state.encode()):
        return _go(_login_page("/", "failed"))  # not started in this browser, or expired
    target = safe_next(flow.next)  # checked again: the cookie is never trusted

    def back(message: str) -> RedirectResponse:
        if flow.mode == "connect":
            return _go(_with_message(target, message))
        return _go(_login_page(target, message))

    if error:  # "access_denied": the person pressed Cancel at GitHub
        return back("cancelled")
    if not code or not oauth.enabled:
        return back("failed")
    try:
        person = await oauth.read_person(code, _redirect_uri())
    except GitHubSignInFailed:
        return back("failed")

    try:
        if flow.mode == "connect":
            user = await service.user_for_token(session, token)
            if user is None or str(user.id) != flow.user_id:
                # Not the person who started (logged out, or someone else): the profile would not
                # show them the message, so it goes to the login page.
                return _go(_login_page(target, "session_changed"))
            await service.github_connect(session, user, person)
            return _go(_with_message(target, "connected"))
        user, new_token, existed = await service.github_log_in(session, person)
    except service.GitHubFlowError as exc:
        return back(exc.code)
    # Pressed "Continue with GitHub" on the sign-up page, but the account was already there: the
    # person is logged in all the same, and the page tells them so.
    told = _with_message(target, "existing") if flow.mode == "signup" and existed else target
    response = _go(told)
    _set_cookie(response, new_token)
    return response
