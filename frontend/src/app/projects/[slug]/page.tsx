import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccountNav } from "@/components/account/account-nav";
import { CardActions, SignedIn } from "@/components/feed/card-actions";
import { PageGrid } from "@/components/page/parts";
import { BackLink } from "@/components/project/back-link";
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
import { marksOf } from "@/lib/api";
import { fetchCatalog, fetchPublishedProject, getAccount, signedIn } from "@/lib/server-api";

// The link preview (og tags) LinkedIn, Telegram and others draw when the address is shared. Read per
// request like the page, so the poster's signed link (one hour) is fresh when the preview service fetches it.
// Those services get these tags in <head> (Next waits for metadata for known preview bots).
export async function generateMetadata({ params }: PageProps<"/projects/[slug]">): Promise<Metadata> {
  const project = await fetchPublishedProject((await params).slug);
  if (!project) return {};
  const title = `${project.name} - Prostagram`;
  const description = project.short_description ?? undefined;
  const poster = project.video?.poster_url;
  return {
    title,
    description,
    openGraph: { title, description, siteName: "Prostagram", type: "website", images: poster ? [poster] : undefined },
    twitter: { card: poster ? "summary_large_image" : "summary", title, description, images: poster ? [poster] : undefined },
  };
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

  // D7 (D29, L2): details on the left, video, story and Built with on the right; the DOM follows the phone's order (PageGrid).
  return (
    <main className="mx-auto max-w-[1920px] px-[16px] py-[16px] sm:px-[48px]">
      <BackLink />
      <PageGrid
        first={<IdentCard project={project} catalog={catalog} />}
        media={
          <>
            <VideoFrame project={project} />
            <SignedIn value={signedIn(account)}>
              <Byline
                owner={project.owner}
                link
                actions={<CardActions slug={project.slug} name={project.name ?? "this project"} marks={marksOf(project)} size="page" />}
              />
            </SignedIn>
            <StoryCard project={project} />
            <BuiltWith project={project} catalog={catalog} />
          </>
        }
        rest={[<FactsStrip key="facts" project={project} catalog={catalog} />, <RepoPreview key="repo" project={project} />]}
      />
    </main>
  );
}
