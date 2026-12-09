import { CirclePlay } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/account/avatar";
import { card, Chip, TypeBadge } from "@/components/page/parts";
import { type Catalog, marksOf, type ProjectCard } from "@/lib/api";
import { labelOf } from "@/lib/catalog";
import { CardActions } from "./card-actions";

// The feed's List view (Bek, 2026-12-01): the same projects as the grid, newest first, one row each,
// in two groups by publish date. A row is first frame | name, status, description, tags, author |
// the stack | Like and Save. The name's link covers the whole row (a stretched link), so the row
// opens the project; the author link and the buttons sit above it. The first frame stays still here
// (the grid plays the short previews): a list is for scanning.

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// Technologies named in the stack column before "+N".
const STACK_SHOWN = 4;

/** Projects published in the last 7 days, then the rest; a group with nothing in it is left out. */
export function FeedList({ projects, catalog, now }: { projects: ProjectCard[]; catalog: Catalog; now: number }) {
  const recent = (p: ProjectCard) => now - Date.parse(p.published_at) < WEEK_MS;
  const groups = [
    { id: "this-week", title: "This week", items: projects.filter(recent) },
    { id: "earlier", title: "Earlier", items: projects.filter((p) => !recent(p)) },
  ].filter((g) => g.items.length > 0);
  return (
    <div className="flex flex-col gap-[24px]">
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`group-${group.id}`}>
          <h2 id={`group-${group.id}`} className="mb-[8px] text-cap font-semibold text-muted">
            {group.title}
          </h2>
          <ul className={`${card} divide-y divide-line px-[16px] sm:px-[20px]`}>
            {group.items.map((project) => (
              <ProjectRow key={project.slug} project={project} catalog={catalog} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ProjectRow({ project, catalog }: { project: ProjectCard; catalog: Catalog }) {
  const stack = [...project.languages, ...project.tools];
  const shown = stack.slice(0, STACK_SHOWN);
  const extra = stack.length - shown.length;
  return (
    <li className="group relative grid grid-cols-[112px_minmax(0,1fr)] items-center gap-x-[16px] py-[16px] sm:grid-cols-[200px_minmax(0,1fr)_auto] sm:gap-x-[24px] desk:grid-cols-[220px_minmax(0,1fr)_minmax(0,240px)_auto] wide:grid-cols-[240px_minmax(0,1fr)_minmax(0,280px)_auto]">
      <div className="relative aspect-video self-start overflow-hidden rounded-[10px] bg-video-dark sm:self-center">
        {project.poster_url ? (
          // A signed R2 link that changes on every request: a plain img, not the image optimizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={project.poster_url}
            alt=""
            loading="lazy"
            className={`h-full w-full object-cover ${project.demo_type === "image" ? "object-top" : ""} transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none`}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-video-icon">
            <CirclePlay size={28} strokeWidth={1.5} aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-[6px]">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-[10px] gap-y-[2px]">
          <h3 className="min-w-0 text-h font-semibold leading-[1.3] [overflow-wrap:anywhere]">
            <Link
              href={`/projects/${project.slug}`}
              className="outline-none after:absolute after:inset-0 after:rounded-[12px] group-hover:underline group-hover:underline-offset-4 focus-visible:after:outline-2 focus-visible:after:outline-solid focus-visible:after:outline-primary"
            >
              {project.name}
            </Link>
          </h3>
          {project.status && (
            <span className="inline-flex shrink-0 items-center gap-[6px] text-cap text-muted">
              <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full bg-primary" />
              {labelOf(catalog.statuses, project.status)}
            </span>
          )}
        </div>
        <p className="line-clamp-2 text-body text-muted sm:line-clamp-1">{project.short_description}</p>
        <div className="mt-[2px] flex flex-wrap items-center gap-[8px] max-sm:hidden">
          {project.project_type && <TypeBadge>{labelOf(catalog.project_types, project.project_type)}</TypeBadge>}
          {project.category && <Chip>{labelOf(catalog.categories, project.category)}</Chip>}
          <Link
            href={`/u/${project.owner.username}`}
            className="relative z-10 ml-[4px] flex min-w-0 items-center gap-[8px] rounded-[8px] text-cap text-muted outline-none transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
          >
            <Avatar name={project.owner.display_name} src={project.owner.avatar_url} size={24} />
            <span className="truncate">{project.owner.display_name}</span>
          </Link>
        </div>
      </div>
      {stack.length > 0 && (
        <p className="hidden text-cap leading-[1.6] text-ink-2 desk:block">
          <span className="sr-only">Built with </span>
          {shown.slice(0, -1).map((name) => `${name}, `)}
          {/* The last name and "+N" never part: "+1" alone on a line reads as a stray. */}
          <span className="whitespace-nowrap">
            {shown.at(-1)}
            {extra > 0 && (
              <span className="text-muted">
                {" "}
                +{extra}
                <span className="sr-only"> more: {stack.slice(STACK_SHOWN).join(", ")}</span>
              </span>
            )}
          </span>
        </p>
      )}
      {/* Phone: under the text, its heart lined up with the text's left edge (Bek, 2026-12-07). */}
      <div className="relative z-10 max-sm:col-start-2 max-sm:-ml-[8px]">
        <CardActions slug={project.slug} name={project.name ?? "this project"} marks={marksOf(project)} />
      </div>
    </li>
  );
}
