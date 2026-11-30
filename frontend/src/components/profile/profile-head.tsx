import { ArrowUpRight, Building2, CalendarDays, Mail, MapPin, Pencil } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/account/avatar";
import { BackLink } from "@/components/project/back-link";
import { GitHubIcon } from "@/components/ui/icons";
import type { Profile } from "@/lib/api";
import { monthYear } from "@/lib/catalog";

// The top of a profile page: one cover card (design: docs/design/profile-details/profile-cover.html).
// A 4:1 banner when there is one, with the photo over its bottom edge, then the band: the text column
// (name, Open to work badge, @username, headline, bio) and the details column (company, location,
// public email, GitHub and the month they joined, each only when filled in, as a list). The owner
// also gets Edit profile, beside the photo above the details. With no banner none is drawn: the
// photo sits beside the name and Edit profile tops the details column. Back is a pill on the card's
// top-left corner. The DOM order is Back, banner, photo, text, Edit profile, details; the grid
// places Edit profile beside the photo.
// On a phone (under 640px) the card runs edge to edge (negative margins cancel the page's 16px sides,
// so keep them in step), without radius or top and side borders, the photo is 80px (72px beside the
// name) and Edit profile is a 36px icon-only square; its label stays for screen readers.

const fact = "inline-flex min-h-[32px] items-center gap-[8px] text-body [&_span]:[overflow-wrap:anywhere]";
const factText = `${fact} text-muted`;
const factLink =
  "tap relative rounded-[8px] font-medium text-ink-2 underline-offset-4 outline-none transition-colors hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary";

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
  const banner = Boolean(user.banner_url);
  // The band is one grid: the text column (at most 720px, the bio's 72 characters) and the details
  // column (220 to 320px) 64px apart; under 64rem the details go under the text. Each item is placed
  // by hand because the DOM order (text, Edit profile, details) is not the visual order. Spacing is
  // margins, so an absent Edit profile leaves no gap.
  // With a banner the first row is the photo row: the section is pulled up by half the photo (plus
  // its 6px ring margin), and Edit profile sits at the bottom of that row. Without one the photo
  // spans the rows beside the text.
  const section = banner
    ? "-mt-[calc(var(--av)/2+6px)] [--av:80px] sm:[--av:128px] wide:[--av:152px] grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,720px)_minmax(220px,320px)] lg:justify-start lg:gap-x-[64px] px-[16px] sm:px-[32px] wide:px-[40px]"
    : "[--av:72px] sm:[--av:112px] grid-cols-[auto_minmax(0,1fr)] gap-x-[16px] sm:gap-x-[24px] grid-rows-[auto_auto_1fr] lg:grid-cols-[auto_minmax(0,720px)_minmax(220px,320px)] lg:grid-rows-[auto_1fr] lg:justify-start px-[16px] pt-[68px] max-sm:pt-[20px] sm:px-[32px] wide:px-[40px]";
  const place = banner
    ? {
        photo: "col-start-1 row-start-1",
        text: "col-span-2 row-start-2 mt-[12px] lg:col-span-1",
        edit: "col-start-2 row-start-1 mb-[4px] self-end justify-self-end lg:justify-self-start",
        details: "col-span-2 row-start-3 mt-[16px] lg:col-span-1 lg:col-start-2 lg:row-start-2 lg:mt-[12px]",
      }
    : {
        photo: "col-start-1 row-span-3 row-start-1 lg:row-span-2",
        text: "col-start-2 row-start-1 mt-[6px] lg:row-span-2",
        edit: "col-start-2 row-start-2 mt-[16px] justify-self-start lg:col-start-3 lg:row-start-1 lg:mt-[6px] lg:ml-[40px]",
        details: `col-start-2 ${isOwner ? "row-start-3 mt-[12px]" : "row-start-2 mt-[16px]"} lg:col-start-3 lg:ml-[40px] ${isOwner ? "lg:row-start-2 lg:mt-[12px]" : "lg:row-start-1 lg:mt-[6px]"}`,
      };
  return (
    <div className="relative overflow-hidden rounded-[16px] border border-line bg-card max-sm:-mx-[16px] max-sm:rounded-none max-sm:border-x-0 max-sm:border-t-0">
      <BackLink variant={banner ? "cover" : "cover-plain"} />
      {user.banner_url && (
        // 4:1 across the card. A plain img: a signed link to another host.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.banner_url} alt="" width={3200} height={800} className="block aspect-[4/1] h-auto w-full bg-page object-cover" />
      )}
      <section aria-labelledby="profile-name" className={`grid items-start pb-[28px] ${section}`}>
        {/* The ring is 3px of the card colour, then the halo out to 6px; the margin keeps it inside the band's padding. */}
        <Avatar
          name={user.display_name}
          src={user.avatar_url}
          size="cover"
          className={`relative m-[6px] shadow-[0_0_0_3px_var(--color-card),0_0_0_6px_#cfcbf6] ${place.photo}`}
        />
        <div className={`min-w-0 ${place.text}`}>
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
        </div>
        {isOwner && (
          <Link
            href="/settings/profile"
            aria-label="Edit profile"
            className={`tap relative inline-flex h-[40px] shrink-0 items-center gap-[8px] rounded-[8px] border border-line bg-card px-[14px] text-[13px] font-semibold text-ink outline-none transition-colors hover:border-[#a9a7c0] hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary max-sm:size-[36px] max-sm:justify-center max-sm:gap-0 max-sm:px-0 ${place.edit}`}
          >
            <Pencil size={16} strokeWidth={2} aria-hidden="true" />
            <span className="max-sm:sr-only">Edit profile</span>
          </Link>
        )}
        <ul aria-label="Details" className={`flex flex-wrap items-center gap-x-[24px] gap-y-[4px] justify-self-start lg:flex-col lg:items-start lg:gap-y-0 ${place.details}`}>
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
                className={`${fact} tap relative rounded-[8px] font-medium text-primary-strong underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary`}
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
      </section>
    </div>
  );
}
