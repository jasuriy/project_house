import { ArrowUpRight, Building2, CalendarDays, Mail, MapPin } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/account/avatar";
import { LogOutButton } from "@/components/account/log-out";
import { GitHubIcon } from "@/components/ui/icons";
import type { Profile } from "@/lib/api";
import { monthYear } from "@/lib/catalog";

// The identity column of a profile page (design: docs/design/profile-details/profile-sidebar.html):
// the photo, the name, @username, Open to work, the headline, the bio, then the details (company,
// location, public email, GitHub and the month they joined, each only when filled in, as a list:
// one under another from desk, a wrapping row below it).
// The owner also gets Edit profile and Log out under a hairline (the header has no account menu on
// your own profile). No card and no banner: the column sits on the page beside the projects; below
// the desk breakpoint it stacks above them.

// A fact that wraps keeps its icon on the first line (items-start; the 16px icon is nudged to the
// middle of that line). On a phone every fact, text or link, is a 44px row (10px padding), so the
// wrapping row has one even pitch and the tap areas of two links never overlap (the shared `tap`
// growth would).
const fact =
  "inline-flex min-h-[32px] items-start gap-[8px] py-[4px] text-body max-sm:min-h-[44px] max-sm:py-[10px] [&>svg]:mt-[4px] [&_span]:[overflow-wrap:anywhere]";
const factText = `${fact} text-muted`;
const factLink =
  `relative rounded-[8px] font-medium text-ink-2 underline-offset-4 outline-none transition-colors hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary`;

/** `isOwner`: their own profile (Edit profile, Log out). `connectHref`: the owner's profile without GitHub, when GitHub sign-in is set up. */
export function ProfileHead({
  user,
  isOwner = false,
  connectHref,
}: {
  user: Profile["user"];
  isOwner?: boolean;
  connectHref?: string | null;
}) {
  return (
    <section aria-labelledby="profile-name" className="flex min-w-0 flex-col items-start gap-[16px]">
      {/* Below desk the photo sits beside the name (72px, 96px on tablets), so the projects start
          sooner; from desk it is above it (140px, 152px on wide). The ring is 3px of the page colour,
          then the halo out to 6px; the 6px margin keeps the ring's outer edge on the column's edges, so
          it lines up with Back and with the card tops. A name whose longest word does not fit beside
          the photo drops under it (flex-wrap; break-word keeps the word's full width as its minimum),
          instead of breaking mid-word. */}
      <div className="flex w-full min-w-0 flex-wrap items-center gap-[16px] desk:flex-col desk:items-start">
        <Avatar
          name={user.display_name}
          src={user.avatar_url}
          size="cover"
          className="m-[6px] shrink-0 [--av:72px] shadow-[0_0_0_3px_var(--color-page),0_0_0_6px_var(--color-sage-line)] sm:[--av:96px] desk:[--av:140px] wide:[--av:152px]"
        />
        <div className="max-w-full">
          <h1 id="profile-name" className="text-name font-bold tracking-[-0.02em] hyphens-auto [overflow-wrap:break-word] [text-wrap:balance]">
            {user.display_name}
          </h1>
          <p className="mt-[4px] text-h leading-[1.5] text-muted [overflow-wrap:anywhere]">@{user.username}</p>
        </div>
      </div>
      {user.open_to_work && (
        // The project type badge's colours (no new colour), plus a dot.
        <span className="inline-flex h-chip items-center gap-[6px] whitespace-nowrap rounded-full bg-badge px-[12px] text-cap font-semibold text-primary-ink">
          <span aria-hidden="true" className="size-[8px] rounded-full bg-primary" />
          Open to work
        </span>
      )}
      {user.headline && <p className="max-w-[720px] text-h font-medium leading-[1.5] text-ink [overflow-wrap:anywhere]">{user.headline}</p>}
      {user.bio && <p className="max-w-[720px] text-body leading-[1.6] text-ink-2 [overflow-wrap:anywhere]">{user.bio}</p>}
      <ul aria-label="Details" className="flex flex-wrap items-start gap-x-[24px] desk:flex-col desk:gap-x-0">
        {user.company && (
          <li>
            <span className={factText}>
              <Building2 size={16} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
              <span>{user.company}</span>
            </span>
          </li>
        )}
        {user.location && (
          <li>
            <span className={factText}>
              <MapPin size={16} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
              <span>{user.location}</span>
            </span>
          </li>
        )}
        {user.public_email && (
          <li>
            <a href={`mailto:${user.public_email}`} className={`${fact} ${factLink}`}>
              <Mail size={16} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
              <span>{user.public_email}</span>
            </a>
          </li>
        )}
        {user.github_login && (
          <li>
            <a
              href={`https://github.com/${encodeURIComponent(user.github_login)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`github.com/${user.github_login} (opens in a new tab)`}
              className={`${fact} ${factLink}`}
            >
              <GitHubIcon size={16} />
              <span>
                github.com/{user.github_login}
                <ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" className="ml-[4px] inline align-[-1px]" />
              </span>
            </a>
          </li>
        )}
        {!user.github_login && connectHref && (
          <li>
            {/* Where the GitHub link appears once connected (Bek, 2026-11-27). Only the owner sees it. */}
            <a
              href={connectHref}
              className={`${fact} relative rounded-[8px] font-medium text-primary-strong underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary`}
            >
              <GitHubIcon size={16} />
              Connect GitHub
            </a>
          </li>
        )}
        <li>
          <span className={factText}>
            <CalendarDays size={16} strokeWidth={1.8} aria-hidden="true" />
            Joined {monthYear(`${user.joined}-01`)}
          </span>
        </li>
      </ul>
      {isOwner && (
        <div className="flex w-full items-center gap-[8px] border-t desk:max-w-[360px] border-line pt-[16px]">
          <Link
            href="/settings/profile"
            className="tap relative inline-flex h-[40px] shrink-0 items-center rounded-[8px] border border-field-line bg-card px-[16px] text-cap font-semibold text-ink outline-none transition-colors hover:border-field-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
          >
            Edit profile
          </Link>
          <LogOutButton />
        </div>
      )}
    </section>
  );
}
