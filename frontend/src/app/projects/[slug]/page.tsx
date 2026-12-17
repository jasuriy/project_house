import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccountNav } from "@/components/account/account-nav";
import { CardActions, SignedIn } from "@/components/feed/card-actions";
import { PageGrid } from "@/components/page/parts";
import { BackLink } from "@/components/project/back-link";
import { CommentsOpener, CommentsProvider, StoryOrComments } from "@/components/project/comments";
import {
  BuiltWith,
  Byline,
  FactsStrip,
  IdentCard,
  RepoPreview,
  SiteHeader,
  StoryCard,
  VideoFrame,
} from "@/components/project/sections";
import { marksOf, youtubeThumbnail } from "@/lib/api";
import { fetchCatalog, fetchPublishedProject, getAccount, signedIn } from "@/lib/server-api";
import { shareMetadata } from "@/lib/share-metadata";

// The link preview (og tags) LinkedIn, Telegram and others draw when the address is shared. Read per
// request like the page, so the poster's signed link (one hour) is fresh when the preview service fetches it.
// Those services get these tags in <head> (Next waits for metadata for known preview bots).
export async function generateMetadata({ params }: PageProps<"/projects/[slug]">): Promise<Metadata> {
  const project = await fetchPublishedProject((await params).slug);
  if (!project) return {};
  const poster = project.youtube_id ? youtubeThumbnail(project.youtube_id) : (project.video?.poster_url ?? project.image_url);
  return shareMetadata(
    `${project.name} - Prostagram`,
    project.short_description ?? undefined,
    poster ? { url: poster, large: true } : undefined,
  );
}

// The project is read on every request and never cached: it carries signed video links that
// expire after one hour. The address is known only per request, so the data part sits inside
// a Suspense boundary.
export default function ProjectPage({ params }: PageProps<"/projects/[slug]">) {
  return (
    <div className="min-h-screen">
      <SiteHeader
        account={
          <Suspense fallback={null}>
            <AccountNav />
          </Suspense>
        }
      />
      <Suspense fallback={<main className="px-[16px] py-[40px] text-muted sm:px-[48px]">Loading...</main>}>
        <ProjectView params={params} />
      </Suspense>
    </div>
  );
}

async function ProjectView({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [project, catalog, account] = await Promise.all([fetchPublishedProject(slug), fetchCatalog(), getAccount()]);
  if (!project) notFound();

  // Only what the comments need of the reader, not the whole account (the email stays on the server).
  const me = account.state === "in" ? { username: account.me.username, display_name: account.me.display_name, avatar_url: account.me.avatar_url } : null;

  // D7 (D29, L2): details, repository and Built with on the left, video and story on the right; the DOM follows the phone's order (PageGrid).
  // While comments are open they replace the story and Built with stops stretching to the column's end (the left column may end above the right one).
  return (
    <main className="mx-auto max-w-[1920px] px-[16px] py-[16px] sm:px-[48px] desk:[&:has(#comments-panel)_[aria-labelledby=bw]]:flex-none">
      <BackLink />
      <PageGrid
        first={<IdentCard project={project} catalog={catalog} />}
        media={
          <CommentsProvider slug={project.slug} owner={project.owner.username} count={project.comment_count} me={me}>
            <VideoFrame project={project} />
            <SignedIn value={signedIn(account)}>
              <Byline
                owner={project.owner}
                link
                actions={
                  <div className="flex items-center gap-[8px]">
                    <CommentsOpener />
                    <CardActions slug={project.slug} name={project.name ?? "this project"} marks={marksOf(project)} size="page" />
                  </div>
                }
              />
            </SignedIn>
            <CommentsOpener row />
            <StoryOrComments story={<StoryCard project={project} />} />
          </CommentsProvider>
        }
        rest={[
          <FactsStrip key="facts" project={project} catalog={catalog} />,
          <RepoPreview key="repo" project={project} />,
          <BuiltWith key="built" project={project} catalog={catalog} />,
        ]}
      />
    </main>
  );
}
