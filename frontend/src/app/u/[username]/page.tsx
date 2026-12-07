import { CirclePlay, LayoutGrid, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountNav } from "@/components/account/account-nav";
import { AutoHide } from "@/components/account/auto-hide";
import { GitHubNotice } from "@/components/account/github-parts";
import { SignedIn } from "@/components/feed/card-actions";
import { FeedHeader, ProjectCardView } from "@/components/feed/feed";
import { BackLink } from "@/components/project/back-link";
import { ProfileHead } from "@/components/profile/profile-head";
import { SavedNotice } from "@/components/profile/saved-notice";
import type { ProjectCard } from "@/lib/api";
import { card } from "@/components/page/parts";
import { githubMessage, githubStart } from "@/lib/github";
import { fetchCatalog, fetchMine, fetchProfile, getAccount, signedIn } from "@/lib/server-api";
import { shareMetadata } from "@/lib/share-metadata";

// A person's profile (/u/<username>, design: docs/design/profile-details/profile-sidebar.html). Read
// on every request (fresh signed poster links), so the part that reads it sits inside a Suspense
// boundary. From the desk breakpoint it is two columns: the identity column (320px, 360px on wide)
// and the projects, 48px apart. Row 1 is Back beside the "Projects" heading, both 32px tall, so they
// share a line; row 2 is the person beside the cards. The DOM order (notice, Back, person, heading,
// cards) is the reading order the page stacks in below desk.
// The tab title comes from here, not from a <title> in the page: Next keeps pages you left alive but
// hidden, so in-page titles pile up and the first one wins (after a tab switch it was "Prostagram").
// The page asks for the same profile, and Next makes one request of the two.
export async function generateMetadata({ params }: PageProps<"/u/[username]">): Promise<Metadata> {
  const profile = await fetchProfile((await params).username);
  if (!profile) return {};
  const { user } = profile;
  return shareMetadata(
    `${user.display_name} (@${user.username}) - Prostagram`,
    user.headline || user.bio || `Projects by ${user.display_name} on Prostagram.`,
    user.avatar_url ? { url: user.avatar_url, large: false } : undefined,
  );
}

export default function ProfilePage({ params, searchParams }: PageProps<"/u/[username]">) {
  return (
    <div className="min-h-screen">
      <Suspense fallback={<FeedHeader />}>
        <ProfileView params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProfileView({
  params,
  searchParams,
}: {
  params: PageProps<"/u/[username]">["params"];
  searchParams: PageProps<"/u/[username]">["searchParams"];
}) {
  const { username } = await params;
  const catalog = await fetchCatalog();
  // An address no username could have never reaches the API.
  if (!new RegExp(catalog.username_rules.pattern).test(username.toLowerCase())) notFound();
  // Usernames are lowercase: /u/JasurBek moves to /u/jasurbek, so a profile has one address.
  if (username !== username.toLowerCase()) permanentRedirect(`/u/${username.toLowerCase()}`);
  const [profile, account] = await Promise.all([fetchProfile(username), getAccount()]);
  if (!profile) notFound();
  // An old username forwards to the current one (author details Part C). Inside this streaming page
  // the forward arrives in the page, not as an HTTP 307 (Bek's choice, Part C spec).
  if (profile.user.username !== username.toLowerCase()) redirect(`/u/${profile.user.username}`);
  const { user, projects } = profile;
  const isOwner = account.state === "in" && account.me.username === user.username;
  // The owner's Liked and Saved lists (only theirs: the API answers 401 to anyone else). A list the
  // API could not give is null, and its link is left out.
  const [likedList, savedList] = isOwner ? await Promise.all([fetchMine("likes"), fetchMine("saves")]) : [null, null];
  const lists: Record<Tab, ProjectCard[] | null> = { projects, liked: likedList, saved: savedList };
  // After Connect GitHub the API sends the owner back here with ?github=<code>; after Save on the
  // Edit page the browser comes with ?saved=1. Visitors never see either.
  const query = await searchParams;
  const asked = TABS.find((t) => t.key === query.tab && lists[t.key])?.key;
  const tab: Tab = isOwner && asked ? asked : "projects";
  const shown = lists[tab] ?? projects;
  const saved = query.saved === "1" ? { text: "Profile saved.", ok: true } : null;
  const notice = isOwner ? (githubMessage(query.github) ?? saved) : null;
  const connectHref = isOwner && catalog.github_sign_in ? githubStart(`/u/${user.username}`, "connect") : null;
  return (
    <>
      <FeedHeader
        account={
          <Suspense fallback={null}>
            <AccountNav showMenu={!isOwner} />
          </Suspense>
        }
      />
      {/* A notice sits above the grid: when it hides itself, the page moves up as one piece. */}
      <main className="mx-auto max-w-[1920px] px-[16px] pb-[48px] pt-[16px] sm:px-[48px] sm:pt-[24px]">
        {notice &&
          (notice === saved ? (
            <SavedNotice>
              <GitHubNotice {...notice} />
            </SavedNotice>
          ) : notice.ok ? (
            <AutoHide className="mb-[16px] max-w-[640px]">
              <GitHubNotice {...notice} />
            </AutoHide>
          ) : (
            <div className="mb-[16px] max-w-[640px]">
              <GitHubNotice {...notice} />
            </div>
          ))}
        <div className="grid grid-cols-1 items-start gap-y-[16px] desk:grid-cols-[320px_minmax(0,1fr)] desk:gap-x-[48px] wide:grid-cols-[360px_minmax(0,1fr)]">
          <div className="desk:col-start-1 desk:row-start-1">
            <BackLink variant="row" />
          </div>
          {/* From desk the column stays while the cards scroll (Bek, 2026-12-07): below the 68px band
              plus 24px, with its own scroll (no scrollbar drawn) when taller than the screen. The 8px
              padding, cancelled by the margin, keeps focus outlines inside that scroll box (it would clip
              them). 124px = the 84px top + main's 48px bottom padding - the 8px margin: any taller and,
              at the end of the page, the column is pushed up under the band. */}
          <div className="desk:sticky desk:top-[84px] desk:col-start-1 desk:row-start-2 desk:-m-[8px] desk:max-h-[calc(100dvh-124px)] desk:overflow-y-auto desk:p-[8px] desk:[scrollbar-width:none]">
            <ProfileHead user={user} isOwner={isOwner} connectHref={connectHref} />
          </div>
          {isOwner ? (
            <ProfileTabs username={user.username} current={tab} lists={lists} />
          ) : (
            <h2 className="flex h-[32px] items-center gap-[8px] text-h font-semibold max-desk:mt-[16px] desk:col-start-2 desk:row-start-1">
              <LayoutGrid size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-primary" />
              Projects
              {projects.length > 0 && <span className="text-body font-medium text-muted">{countOf(projects)}</span>}
            </h2>
          )}
          <div className="min-w-0 desk:col-start-2 desk:row-start-2">
            {/* The tabs are links, not a heading: this names the list for the cards' h3s. */}
            {isOwner && <h2 className="sr-only">{TABS.find((t) => t.key === tab)?.label}</h2>}
            {shown.length === 0 ? (
              tab === "projects" ? <ProfileEmpty isOwner={isOwner} /> : <MarkedEmpty kind={tab} />
            ) : (
              <SignedIn value={signedIn(account)}>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-gc">
                  {shown.map((project) => (
                    <ProjectCardView
                      key={project.slug}
                      project={project}
                      catalog={catalog}
                      heading="h3"
                      footer={tab === "projects" ? "date" : "author"}
                    />
                  ))}
                </ul>
              </SignedIn>
            )}
          </div>
        </div>
      </main>
    </>
  );
}

// The owner's lists (Bek, 2026-12-07, docs/specs/2026-12-06-like-save.md step 3). Projects has no ?tab.
const TABS = [
  { key: "projects", label: "Projects" },
  { key: "liked", label: "Liked" },
  { key: "saved", label: "Saved" },
] as const;
type Tab = (typeof TABS)[number]["key"];

// The API sends at most 96 of a list (PROFILE_LIMIT), so a full list may hold more.
const countOf = (list: ProjectCard[]) => (list.length >= 96 ? "96+" : String(list.length));

/**
 * The owner's Projects / Liked / Saved, in place of the "Projects" heading and at its height (32px),
 * so row 1 still lines up with Back. Links with their own address: a reload or a shared link opens
 * the same list. A switch keeps the scroll position (a phone would jump back to the top). 44px touch
 * areas on a phone (`tap`).
 */
function ProfileTabs({ username, current, lists }: { username: string; current: Tab; lists: Record<Tab, ProjectCard[] | null> }) {
  return (
    <nav
      aria-label="Profile"
      className="flex h-[32px] items-stretch gap-[24px] border-b border-line max-desk:mt-[16px] max-sm:gap-[20px] desk:col-start-2 desk:row-start-1"
    >
      {TABS.map(({ key, label }) => {
        const list = lists[key];
        if (!list) return null;
        return (
          <Link
            key={key}
            href={key === "projects" ? `/u/${username}` : `/u/${username}?tab=${key}`}
            scroll={false}
            aria-current={key === current ? "page" : undefined}
            className="tap relative -mb-px inline-flex items-center gap-[8px] border-b-2 border-transparent text-h font-semibold text-muted outline-none transition-colors hover:text-ink aria-[current=page]:border-primary aria-[current=page]:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
          >
            {key === "projects" && <LayoutGrid size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />}
            {label}
            <span className="text-cap font-medium">{countOf(list)}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Nothing liked or saved yet: what fills the list, who sees it, and the way to the projects. */
function MarkedEmpty({ kind }: { kind: "liked" | "saved" }) {
  return (
    <div className={`${card} flex flex-col items-center gap-[8px] px-[24px] py-[48px] text-center`}>
      <p className="text-h font-semibold">{kind === "liked" ? "Nothing liked yet" : "Nothing saved yet"}</p>
      <p className="max-w-[420px] text-body text-balance text-muted">
        {kind === "liked" ? "Press the heart on a project to keep it here." : "Press the bookmark on a project to keep it here."} Only you
        can see this list.
      </p>
      <Link
        href="/?view=grid"
        className="-mb-[10px] inline-flex min-h-[44px] items-center rounded-[8px] px-[12px] text-body font-medium text-primary-strong underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
      >
        Browse projects
      </Link>
    </div>
  );
}

/**
 * No projects yet: a dashed box across the whole projects column (the dashed frame the upload page
 * uses for "nothing here yet"). The name is not repeated: it is beside the box. The owner's box is
 * the way to add one, worded for a first project (the header's Add project is the same action, so
 * the box is not a second "Add project" button); a visitor's says there is nothing yet and offers
 * all projects. The icon is the cards' own "no poster" mark.
 */
function ProfileEmpty({ isOwner }: { isOwner: boolean }) {
  const box = "flex w-full flex-col items-center rounded-[16px] border-2 border-dashed px-[24px] py-[56px] text-center";
  const mark = "mb-[16px] inline-flex size-[56px] items-center justify-center rounded-full bg-badge text-primary";
  if (isOwner) {
    return (
      <Link
        href="/new"
        className={`${box} border-dash bg-card outline-none transition-colors hover:border-primary hover:bg-page focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary`}
        aria-labelledby="empty-title"
        aria-describedby="empty-text"
      >
        <span aria-hidden="true" className={mark}>
          <Plus size={26} strokeWidth={2} />
        </span>
        <span id="empty-title" className="text-h font-semibold text-ink">Add your first project</span>
        <span id="empty-text" className="mt-[4px] max-w-[420px] text-body text-balance text-muted">
          A demo video, the story and the stack on one page. It shows here and in the feed.
        </span>
      </Link>
    );
  }
  return (
    <div className={`${box} border-field-line`}>
      <span aria-hidden="true" className={mark}>
        <CirclePlay size={26} strokeWidth={2} />
      </span>
      <p className="text-h font-semibold">No projects yet</p>
      <Link
        href="/?view=grid"
        className="-mb-[10px] -mt-[6px] inline-flex min-h-[44px] items-center rounded-[8px] px-[12px] text-body font-medium text-primary-strong underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
      >
        See all projects
      </Link>
    </div>
  );
}
