"""Business rules for accounts: sign up, log in, log out, and finding who a cookie belongs to.

A session is a random token in the browser's cookie; the database keeps only its SHA-256, so a
copy of the database cannot be used to log in. Functions that change data commit themselves.
"""

import hashlib
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.accounts.github_oauth import GitHubPerson
from app.accounts.models import LoginFailure, Session, User, Username
from app.accounts.passwords import check_password, hash_password
from app.accounts.schemas import USERNAME, LogIn, Me, ProfileEdit, SignUp
from app.catalog import RESERVED_USERNAMES
from app.errors import AppError
from app.storage import Storage, StoredFile
from app.uploads import FILE_EXTENSIONS, checked_upload, delete_quietly

SESSION_LIFETIME = timedelta(days=30)
# 10 wrong passwords for one email within 15 minutes lock that email's login until the oldest of
# them is 15 minutes old (so at most 15 minutes, often less).
MAX_FAILURES = 10
FAILURE_WINDOW = timedelta(minutes=15)

# Which unique rule a sign-up broke, by the constraint's name (db.py's naming convention).
TAKEN = {
    "uq_users_username": ("username_taken", "This username is taken"),
    # A name an account held in the past: the usernames table keeps it for that account.
    "pk_usernames": ("username_taken", "This username is taken"),
    "uq_users_email": ("email_taken", "An account with this email already exists"),
}


def _token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


async def _start_session(session: AsyncSession, user_id: uuid.UUID) -> str:
    """Stores a new session and returns the token for the cookie. The caller commits."""
    token = secrets.token_urlsafe(32)
    session.add(
        Session(
            token_hash=_token_hash(token),
            user_id=user_id,
            expires_at=datetime.now(UTC) + SESSION_LIFETIME,
        )
    )
    return token


def _broken_constraint(exc: IntegrityError) -> str | None:
    driver_error = getattr(exc.orig, "driver_exception", None)  # asyncpg's own error
    return getattr(driver_error, "constraint_name", None)


async def sign_up(session: AsyncSession, data: SignUp) -> tuple[User, str]:
    """Creates the account and logs it in. The unique constraints decide whether the username
    and email are free, so two sign-ups at the same moment cannot both get one."""
    # The id is made here, not at flush, so the usernames row can point to the user.
    user = User(
        id=uuid.uuid4(),
        username=data.username,
        display_name=data.display_name,
        email=data.email,
        password_hash=await hash_password(data.password),
    )
    session.add_all([user, Username(name=data.username, user_id=user.id)])
    try:
        await session.flush()  # writes both, so the session row can point to the user
    except IntegrityError as exc:
        await session.rollback()
        taken = TAKEN.get(_broken_constraint(exc) or "")
        if taken is None:
            raise
        raise AppError(409, *taken) from exc
    token = await _start_session(session, user.id)
    await session.commit()
    await session.refresh(user)  # created_at is set by the database
    return user, token


def photo_url(user: User, storage: Storage) -> str | None:
    """The photo to show: the uploaded one (a fresh signed link, valid one hour) when there is one,
    otherwise the stored address (GitHub's or a site path), otherwise None (the page draws the
    person's letter)."""
    return storage.presign_get(user.avatar_key) if user.avatar_key else user.avatar_url


def banner_url(user: User, storage: Storage) -> str | None:
    return storage.presign_get(user.banner_key) if user.banner_key else None


def me_out(user: User, storage: Storage) -> Me:
    """The logged-in person as their own browser sees them, with signed links to their images."""
    computed = {"avatar_url", "banner_url"}
    return Me(
        **{f: getattr(user, f) for f in Me.model_fields if f not in computed},
        avatar_url=photo_url(user, storage),
        banner_url=banner_url(user, storage),
    )


IMAGE_FORM_KEYS = {"photo_upload", "photo_remove", "banner_upload", "banner_remove"}


async def _lasting_copy(
    storage: Storage,
    kind: str,
    temporary_key: str,
    stored: StoredFile,
    copies: list[str],
) -> str:
    """Copies a checked temporary file to its lasting key `<kind>s/<random>.<ext>` (the lifecycle
    rule empties only `uploads/`) and records it in `copies` for clean-up. The key is public, so it
    carries nothing of the account."""
    key = f"{kind}s/{uuid.uuid4().hex}.{FILE_EXTENSIONS[stored.content_type]}"
    await storage.copy(temporary_key, key)
    copies.append(key)
    return key


async def update_profile(
    session: AsyncSession, storage: Storage, user: User, data: ProfileEdit
) -> User:
    """Saves the whole Edit profile form on the logged-in person's own row. A changed username is
    claimed in the usernames table in the same transaction (see _change_username).

    A new photo or banner arrives as the key of a temporary upload: it is checked, copied to a
    lasting key and the key column is set. Once the save is committed the replaced or removed
    lasting files are deleted; if the save fails, the new copies are deleted instead. The
    temporary files stay (R2's lifecycle rule removes them), so the form can be sent again."""
    # Plain values: a failed flush rolls the session back, which expires `user`.
    old_avatar, old_banner = user.avatar_key, user.banner_key

    # All checked before the first copy, so a refused banner never leaves a copied photo behind.
    picked: dict[str, tuple[str, StoredFile]] = {}
    for kind, field, temporary_key in (
        ("avatar", "photo_upload", data.photo_upload),
        ("banner", "banner_upload", data.banner_upload),
    ):
        if temporary_key is None:
            continue
        stored = await checked_upload(storage, kind, temporary_key)
        if stored is None:
            raise AppError(
                422,
                "upload_missing",
                f"{field}: the image is missing or not allowed, upload it again",
            )
        picked[kind] = (temporary_key, stored)

    copies: list[str] = []
    try:
        new_keys = {
            kind: await _lasting_copy(storage, kind, key, stored, copies)
            for kind, (key, stored) in picked.items()
        }
        new_avatar, new_banner = new_keys.get("avatar"), new_keys.get("banner")

        for field, value in data.model_dump(exclude={"username", *IMAGE_FORM_KEYS}).items():
            setattr(user, field, value)
        if new_avatar:
            user.avatar_key = new_avatar
        elif data.photo_remove:
            # The GitHub photo goes too, so the letter shows, as designed.
            user.avatar_key = user.avatar_url = None
        if new_banner:
            user.banner_key = new_banner
        elif data.banner_remove:
            user.banner_key = None
        if data.username is not None and data.username != user.username:
            await _change_username(session, user, data.username)
        await session.commit()
    except Exception:
        await delete_quietly(storage, copies)  # no commit, so the copies belong to nothing
        raise

    # Only after the try: once committed, the new files must never be deleted. Only keys are
    # deleted, never avatar_url (a GitHub address).
    replaced = [old_avatar] if old_avatar and (new_avatar or data.photo_remove) else []
    replaced += [old_banner] if old_banner and (new_banner or data.banner_remove) else []
    await delete_quietly(storage, replaced)
    return user


async def _change_username(session: AsyncSession, user: User, new_name: str) -> None:
    """Moves the account to `new_name`; the caller commits. The primary key of usernames decides
    whether the name is free: a name held now or in the past by another account is refused, and
    two renames to one name at the same moment cannot both win. A name this account held before
    comes back without a new row."""
    # Plain values: a failed flush rolls the session back, which expires `user`.
    me, old_name = user.id, user.username
    # An account made before the usernames table existed has no row for its current name; without
    # one, nothing would stop another account from taking the old name after this rename.
    await session.execute(
        insert(Username).values(name=old_name, user_id=me).on_conflict_do_nothing()
    )
    already_mine = await session.scalar(
        select(Username.name).where(Username.name == new_name, Username.user_id == me)
    )
    if already_mine is None:
        session.add(Username(name=new_name, user_id=me))
    user.username = new_name
    try:
        # Flushed here, not at commit, so a clash can be turned into the "taken" answer. A name
        # held now by an account that has no row yet is refused by uq_users_username instead.
        await session.flush()
    except IntegrityError as exc:
        await session.rollback()
        taken = TAKEN.get(_broken_constraint(exc) or "")
        if taken is None or taken[0] != "username_taken":
            raise
        raise AppError(409, *taken) from exc


async def _count_attempt(session: AsyncSession, email: str) -> LoginFailure | None:
    """Records this login attempt as a failure before the password is checked, then counts.

    Recording first is what makes the limit hold for guesses sent at the same moment: each one
    is committed before it counts, so the 11th to be recorded always sees at least 11. Returns
    the recorded row, or None (and removes it again) if the email is locked.
    """
    window_start = func.now() - FAILURE_WINDOW
    # Rows older than the window no longer count, so they are removed here.
    await session.execute(
        delete(LoginFailure).where(
            LoginFailure.email == email, LoginFailure.failed_at <= window_start
        )
    )
    attempt = LoginFailure(email=email)
    session.add(attempt)
    await session.commit()
    recent = await session.scalar(
        select(func.count())
        .select_from(LoginFailure)
        .where(LoginFailure.email == email, LoginFailure.failed_at > window_start)
    )
    if recent > MAX_FAILURES:
        # A refused attempt is not counted, so it neither grows the table nor extends the lock.
        await session.delete(attempt)
        await session.commit()
        return None
    return attempt


async def log_in(session: AsyncSession, data: LogIn) -> tuple[User, str]:
    """Checks the password. An unknown email, a wrong password and a GitHub-only account all get
    the same answer, so the answer does not tell whether an email has an account."""
    if await _count_attempt(session, data.email) is None:
        raise AppError(
            429, "too_many_attempts", "Too many failed logins. Try again in a few minutes."
        )

    user = await session.scalar(select(User).where(User.email == data.email))
    if not await check_password(user.password_hash if user else None, data.password):
        raise AppError(401, "wrong_credentials", "Wrong email or password")  # the row stays
    assert user is not None  # check_password is False without a user

    # Right password: this email's failures, its own attempt included, are cleared.
    await session.execute(delete(LoginFailure).where(LoginFailure.email == data.email))
    await session.execute(
        delete(Session).where(Session.user_id == user.id, Session.expires_at <= func.now())
    )
    token = await _start_session(session, user.id)
    await session.commit()
    return user, token


async def log_out(session: AsyncSession, token: str | None) -> None:
    """Ends the session (if there is one). Logging out twice is not an error."""
    if token:
        await session.execute(delete(Session).where(Session.token_hash == _token_hash(token)))
        await session.commit()


async def user_for_token(session: AsyncSession, token: str | None) -> User | None:
    """The user a cookie belongs to, or None if it is missing, unknown or expired."""
    if not token:
        return None
    return await session.scalar(
        select(User)
        .join(Session, Session.user_id == User.id)
        .where(Session.token_hash == _token_hash(token), Session.expires_at > func.now())
    )


# --- GitHub (accounts step 4) ---------------------------------------------------------------------


class GitHubFlowError(Exception):
    """A GitHub sign-in or connect that cannot go on; `code` picks the message the page shows."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _username_candidates(login: str) -> list[str]:
    """Usernames to try for a new GitHub account: the login itself (lowercased, at most 30
    characters, no hyphen at the end, padded to 3), then the same with -2, -3, ... (the base cut
    short enough to keep the whole within 30). Reserved words are skipped."""
    clean = re.sub(r"[^a-z0-9-]", "", login.lower()).strip("-") or "dev"
    first = clean[:30].rstrip("-").ljust(3, "0")
    base = clean[:27].rstrip("-").ljust(3, "0")
    candidates = [first] + [f"{base}-{n}" for n in range(2, 100)]
    return [c for c in candidates if USERNAME.fullmatch(c) and c not in RESERVED_USERNAMES]


async def github_log_in(session: AsyncSession, person: GitHubPerson) -> tuple[User, str, bool]:
    """Logs in the account linked to this GitHub account, or creates one; the last value says
    whether the account already existed. Never links by email: emails are not confirmed (A2), so
    the address may have been registered by someone else."""
    user = await session.scalar(select(User).where(User.github_id == person.id))
    existed = user is not None
    if user is None:
        if person.email is None:
            raise GitHubFlowError("no_email")
        if await session.scalar(select(User.id).where(User.email == person.email)):
            raise GitHubFlowError("email_taken")
        user = await _create_github_user(session, person)
    else:
        user.github_login = person.login  # people rename GitHub accounts; keep the link working
    token = await _start_session(session, user.id)
    await session.commit()
    await session.refresh(user)
    return user, token, existed


async def _create_github_user(session: AsyncSession, person: GitHubPerson) -> User:
    """A new account for this GitHub account; the unique constraints decide clashes, so two
    sign-ups at the same moment cannot take the same username or email."""
    for username in _username_candidates(person.login):
        user = User(
            id=uuid.uuid4(),
            username=username,
            display_name=(person.name or person.login).strip()[:60] or person.login[:60],
            email=person.email,
            github_id=person.id,
            github_login=person.login,
            avatar_url=person.avatar_url,
        )
        session.add_all([user, Username(name=username, user_id=user.id)])
        try:
            await session.flush()
        except IntegrityError as exc:
            await session.rollback()
            broken = _broken_constraint(exc)
            if broken in ("uq_users_username", "pk_usernames"):
                continue  # taken now or held in the past: try the next one
            if broken == "uq_users_email":
                raise GitHubFlowError("email_taken") from exc
            raise GitHubFlowError("failed") from exc  # linked by someone else this instant
        return user
    raise GitHubFlowError("failed")


async def github_connect(session: AsyncSession, user: User, person: GitHubPerson) -> None:
    """Links this GitHub account to the logged-in account, so GitHub logs them in from now on."""
    owner = await session.scalar(select(User.id).where(User.github_id == person.id))
    if owner is not None and owner != user.id:
        raise GitHubFlowError("in_use")
    user.github_id = person.id
    user.github_login = person.login
    if not user.avatar_url:
        user.avatar_url = person.avatar_url
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise GitHubFlowError("in_use") from exc
