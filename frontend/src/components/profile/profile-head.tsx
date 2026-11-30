import { ArrowUpRight, Building2, CalendarDays, Mail, MapPin, Pencil } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/account/avatar";
import { GitHubIcon } from "@/components/ui/icons";
import type { Profile } from "@/lib/api";
import { monthYear } from "@/lib/catalog";

// The top of a profile page (design: docs/design/profile-page/): a short band on the page
// background, so the work under it is the hero. Photo or letter, the name, @username, and the facts
// there are data for. Author details (design: docs/design/profile-details/): the Open to work badge,
// headline and bio, then the facts company, location, public email, GitHub and the month they
// joined, each only when filled in, so an empty profile looks as it always did. The owner also gets
// Edit profile at the right end of the band. Part D: the banner above the band, when there is one.

const fact = "inline-flex min-h-[32px] items-center gap-[8px] text-body [&_span]:[overflow-wrap:anywhere]";
const factText = `${fact} text-muted`;
const factLink =
  "rounded-[8px] font-medium text-ink-2 underline-offset-4 outline-none transition-colors hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary";

/** `isOwner`: their own profile (Edit profile). `connectHref`: the owner's profile without GitHub, when GitHub sign-in is set up. */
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
    <>
      {user.banner_url && (
        // 12:1 across the frame, 16px above the band; the photo does not overlap it. A plain img: a signed link to another host.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.banner_url} alt="" width={3600} height={300} className="mb-[16px] block aspect-[12/1] h-auto w-full rounded-[16px] bg-chip object-cover" />
      )}
      <section aria-labelledby="profile-name" className="flex flex-wrap items-start gap-[24px] border-b border-line pb-[24px]">
        {/* The ring is drawn 4px outside the photo; the margin puts its outer edge on the page's 48px line. */}
        <Avatar name={user.display_name} src={user.avatar_url} size={96} className="m-[4px] shadow-[0_0_0_2px_var(--color-page),0_0_0_4px_#cfcbf6]" />
        {/* Under 160px wide (a phone), this column wraps Edit profile onto its own line. */}
        <div className="min-w-0 flex-[1_1_160px]">
          <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px]">
            <h1 id="profile-name" className="text-title font-bold tracking-[-0.02em] [overflow-wrap:anywhere] [text-wrap:balance]">
              {user.display_name}
            </h1>
            {user.open_to_work && (
              // The project type badge's colours (no new colour), plus a dot.
              <span className="inline-flex h-chip items-center gap-[6px] whitespace-nowrap rounded-full bg-badge px-[12px] text-cap font-semibold text-primary-ink">
                <span aria-hidden="true" className="size-[8px] rounded-full bg-primary" />
                Open to work
              </span>
            )}
          </div>
          <p className="mt-[4px] text-h leading-[1.5] text-muted">@{user.username}</p>
          {user.headline && (
            <p className="mt-[8px] max-w-[720px] text-h font-medium leading-[1.5] text-ink [overflow-wrap:anywhere]">{user.headline}</p>
          )}
          {user.bio && (
            <p className="mt-[4px] max-w-[720px] text-body leading-[1.6] text-ink-2 [overflow-wrap:anywhere]">{user.bio}</p>
          )}
          <ul className="mt-[8px] flex flex-wrap items-center gap-x-[24px] gap-y-[4px]">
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
                  aria-label={`${user.github_login} on GitHub (opens in a new tab)`}
                  className={`${fact} ${factLink}`}
                >
                  <GitHubIcon size={16} />
                  {user.github_login}
                  <ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" />
                </a>
              </li>
            )}
            {!user.github_login && connectHref && (
              <li>
                {/* Where the GitHub link appears once connected (Bek, 2026-11-27). Only the owner sees it. */}
                <a
                  href={connectHref}
                  className={`${fact} rounded-[8px] font-medium text-primary-strong underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary`}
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
        </div>
        {isOwner && (
          <Link
            href="/settings/profile"
            className="inline-flex h-[40px] shrink-0 items-center gap-[8px] rounded-[8px] border border-[#d3d1e0] bg-card px-[14px] text-[13px] font-semibold text-ink outline-none transition-colors hover:border-[#a9a7c0] hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
          >
            <Pencil size={16} strokeWidth={2} aria-hidden="true" />
            Edit profile
          </Link>
        )}
      </section>
    </>
  );
}
