import { Suspense } from "react";
import { AccountNav } from "@/components/account/account-nav";
import { FeedEmpty, FeedHeader, FeedToolbar, type FeedView, ProjectCardView } from "@/components/feed/feed";
import { SignedIn } from "@/components/feed/card-actions";
import { FeedList } from "@/components/feed/feed-list";
import { fetchCatalog, fetchFeed, getAccount, signedIn } from "@/lib/server-api";

// Home: the feed of published projects (Bek, 2026-11-25). It is read on every request (new projects
// and fresh signed image links), so the data part sits inside a Suspense boundary; the header is in
// it too, because its search box shows the current search.
export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <div className="min-h-screen">
      <Suspense fallback={<FeedHeader />}>
        <Feed searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

// The moment of this request: the List view groups projects by it ("This week"). The page is read
// on every request, so it is never a moment cached from an earlier one.
const requestTime = () => Date.now();

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

async function Feed({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const params = await searchParams;
  // Started now, read only if the feed is empty (the header's group gets the same answer: cache()).
  const account = getAccount();
  const catalog = await fetchCatalog();
  // An unknown category in the address is ignored rather than turned into an error page.
  const category = catalog.categories.some((c) => c.id === one(params.category)) ? one(params.category) : "";
  const q = one(params.q).slice(0, 80);
  // Grid unless the address asks for the list; anything else in `view` is ignored.
  const view: FeedView = one(params.view) === "list" ? "list" : "grid";
  const projects = await fetchFeed({ category, q });
  return (
    <>
      <FeedHeader
        category={category}
        q={q}
        view={view}
        toolbar={<FeedToolbar catalog={catalog} category={category} q={q} view={view} />}
        account={
          <Suspense fallback={null}>
            <AccountNav />
          </Suspense>
        }
      />
      {/* pt-[24px]: the gap that used to sit between the toolbar (now in the band) and the list. */}
      <SignedIn value={signedIn(await account)}>
      <main className="mx-auto flex max-w-[1920px] flex-col gap-[24px] px-[16px] pb-[48px] pt-[24px] sm:px-[48px]">
        <h1 className="sr-only">Projects</h1>
        {projects.length === 0 ? (
          <FeedEmpty
            filtered={!!(category || q)}
            addHref={(await account).state === "out" ? "/signup?next=%2Fnew" : "/new"}
          />
        ) : view === "list" ? (
          <FeedList projects={projects} catalog={catalog} now={requestTime()} />
        ) : (
          <ul aria-label="Projects" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-gc">
            {projects.map((project) => (
              <ProjectCardView key={project.slug} project={project} catalog={catalog} />
            ))}
          </ul>
        )}
      </main>
      </SignedIn>
    </>
  );
}
