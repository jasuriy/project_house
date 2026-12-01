import { CirclePlay, LayoutGrid, Plus } from "lucide-react";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountNav } from "@/components/account/account-nav";
import { AutoHide } from "@/components/account/auto-hide";
import { GitHubNotice } from "@/components/account/github-parts";
import { FeedHeader, ProjectCardView } from "@/components/feed/feed";
import { BackLink } from "@/components/project/back-link";
import { ProfileHead } from "@/components/profile/profile-head";
import { SavedNotice } from "@/components/profile/saved-notice";
import { githubMessage, githubStart } from "@/lib/github";
import { fetchCatalog, fetchProfile, getAccount } from "@/lib/server-api";

// A person's profile (/u/<username>, design: docs/design/profile-details/profile-sidebar.html). Read
// on every request (fresh signed poster links), so the part that reads it sits inside a Suspense
// boundary. From the desk breakpoint it is two columns: the identity column (320px, 360px on wide)
// and the projects, 48px apart. Row 1 is Back beside the "Projects" heading, both 32px tall, so they
// share a line; row 2 is the person beside the cards. The DOM order (notice, Back, person, heading,
// cards) is the reading order the page stacks in below desk.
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
  // After Connect GitHub the API sends the owner back here with ?github=<code>; after Save on the
  // Edit page the browser comes with ?saved=1. Visitors never see either.
  const query = await searchParams;
  const saved = query.saved === "1" ? { text: "Profile saved.", ok: true } : null;
  const notice = isOwner ? (githubMessage(query.github) ?? saved) : null;
  const connectHref = isOwner && catalog.github_sign_in ? githubStart(`/u/${user.username}`, "connect") : null;
  return (
    <>
      <title>{`${user.display_name} (@${user.username}) - Prostagram`}</title>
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
          <div className="desk:col-start-1 desk:row-start-2">
            <ProfileHead user={user} isOwner={isOwner} connectHref={connectHref} />
          </div>
          <h2 className="flex h-[32px] items-center gap-[8px] text-h font-semibold max-desk:mt-[16px] desk:col-start-2 desk:row-start-1">
            <LayoutGrid size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-primary" />
            Projects
            {projects.length > 0 && <span className="text-body font-medium text-muted">{projects.length}</span>}
          </h2>
          <div className="min-w-0 desk:col-start-2 desk:row-start-2">
            {projects.length === 0 ? (
              <ProfileEmpty isOwner={isOwner} />
            ) : (
              <ul className={cardGrid}>
                {projects.map((project) => (
                  <ProjectCardView key={project.slug} project={project} catalog={catalog} heading="h3" footer="date" />
                ))}
              </ul>
            )}
          </div>
        </div>
      </main>
    </>
  );
}

/** The cards' columns: the empty state's tile takes the first one, so it is a card's width. */
const cardGrid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-gc";

/**
 * No projects yet: one dashed tile in the first card slot (the dashed frame the upload page uses for
 * "nothing here yet"), so it reads as an empty slot, not a broken box. The name is not repeated: it is
 * beside the tile. The owner's tile is the way to add one, worded for a first project (the header's
 * Add project is the same action, so the tile is not a second "Add project" button); a visitor's says
 * there is nothing yet and offers all projects. The icon is the cards' own "no poster" mark.
 */
function ProfileEmpty({ isOwner }: { isOwner: boolean }) {
  const tile = "flex flex-col items-center rounded-[16px] border-2 border-dashed px-[24px] pb-[24px] text-center";
  const mark = "inline-flex size-[56px] items-center justify-center rounded-full bg-badge text-primary";
  if (isOwner) {
    return (
      <div className={cardGrid}>
        <Link
          href="/new"
          className={`${tile} border-[#c9c5f5] bg-card outline-none transition-colors hover:border-primary hover:bg-page focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary`}
          aria-labelledby="empty-title"
          aria-describedby="empty-text"
        >
          <span className="flex aspect-video w-full items-center justify-center">
            <span aria-hidden="true" className={mark}>
              <Plus size={26} strokeWidth={2} />
            </span>
          </span>
          <span id="empty-title" className="text-h font-semibold text-ink">Add your first project</span>
          <span id="empty-text" className="mt-[4px] max-w-[320px] text-body text-muted">
            A demo video, the story and the stack on one page. It shows here and in the feed.
          </span>
        </Link>
      </div>
    );
  }
  return (
    <div className={cardGrid}>
      <div className={`${tile} border-[#d3d1e0]`}>
        <span className="flex aspect-video w-full items-center justify-center">
          <span aria-hidden="true" className={mark}>
            <CirclePlay size={26} strokeWidth={2} />
          </span>
        </span>
        <p className="text-h font-semibold">No projects yet</p>
        <Link
          href="/"
          className="-mb-[10px] -mt-[6px] inline-flex min-h-[44px] items-center rounded-[8px] px-[12px] text-body font-medium text-primary-strong underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
        >
          See all projects
        </Link>
      </div>
    </div>
  );
}
