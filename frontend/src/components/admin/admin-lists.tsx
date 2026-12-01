"use client";

import { LayoutGrid, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AutoHide } from "@/components/account/auto-hide";
import { Avatar } from "@/components/account/avatar";
import { GitHubNotice } from "@/components/account/github-parts";
import { card } from "@/components/page/parts";
import { type AdminProject, type AdminUser, ApiError, type Choice, api } from "@/lib/api";
import { dayMonthYear, labelOf } from "@/lib/catalog";
import { ConfirmDialog } from "./confirm-dialog";

type Target =
  | { kind: "user"; user: AdminUser; opener: HTMLElement }
  | { kind: "project"; project: AdminProject; opener: HTMLElement };

const NETWORK_ERROR = "Could not delete. Check your connection and try again.";

const focusRing = "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary";
const nameLink = `rounded-[4px] text-ink underline-offset-4 hover:underline ${focusRing}`;
const th =
  "whitespace-nowrap border-y border-line bg-[#fafafd] px-[16px] py-[10px] text-cap font-medium text-muted first:pl-pi last:pr-pi last:text-right";
const td =
  "border-b border-line px-[16px] py-[12px] align-middle text-ink-2 first:pl-pi last:pr-pi last:text-right group-hover:bg-[#fafafd] group-last:border-b-0 " +
  "max-sm:block max-sm:border-0 max-sm:p-0 max-sm:text-left max-sm:first:pl-0 max-sm:last:pr-0 max-sm:last:text-left max-sm:group-hover:bg-transparent";
// Phone rows (the table elements become blocks): the user or project and Delete share the first line,
// then the short facts flow on one muted line.
const rowPhone = "max-sm:flex max-sm:flex-wrap max-sm:items-start max-sm:gap-x-[16px] max-sm:gap-y-[2px] max-sm:border-t max-sm:border-line max-sm:px-[16px] max-sm:py-[12px]";
const cellMain = "max-sm:order-0 max-sm:min-w-0 max-sm:shrink-0 max-sm:grow max-sm:basis-[calc(100%-96px)] max-sm:break-words";
const cellFact = "max-sm:order-2 max-sm:text-cap max-sm:text-muted";
const cellAction = "max-sm:order-1 max-sm:-mt-[4px]";
// Muted at rest (a column of red words would be a wall of alarms); Alarm Red only on hover and focus.
const deleteButton =
  "inline-flex h-[36px] items-center whitespace-nowrap rounded-[8px] px-[12px] text-cap font-semibold text-muted transition-colors " +
  `tap relative hover:bg-danger-bg hover:text-danger focus-visible:bg-danger-bg focus-visible:text-danger ${focusRing}`;

/**
 * The two admin tables with their Delete flow (design: docs/design/admin/admin.html). The rows come
 * from the server; a delete removes the row here at once and router.refresh() then brings the
 * server's own lists back, so the two never drift apart.
 */
export function AdminLists({
  users: serverUsers,
  projects: serverProjects,
  statuses,
  meId,
}: {
  users: AdminUser[];
  projects: AdminProject[];
  statuses: Choice[];
  meId: string | null; // the admin's own account: marked "You", with no Delete
}) {
  const router = useRouter();
  const [users, setUsers] = useState(serverUsers);
  const [projects, setProjects] = useState(serverProjects);
  const [fromServer, setFromServer] = useState({ serverUsers, serverProjects });
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ key: number; text: string } | null>(null);
  const sending = useRef(false);

  // New lists from the server (after router.refresh()) replace what is shown.
  if (fromServer.serverUsers !== serverUsers || fromServer.serverProjects !== serverProjects) {
    setFromServer({ serverUsers, serverProjects });
    setUsers(serverUsers);
    setProjects(serverProjects);
  }

  const open = (next: Target) => {
    setError(null);
    setTarget(next);
  };

  const confirm = async () => {
    if (!target || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      if (target.kind === "user") {
        const { user } = target;
        await api.deleteAdminUser(user.id);
        setUsers((list) => list.filter((u) => u.id !== user.id));
        // Their projects went with them.
        setProjects((list) => list.filter((p) => p.owner_username !== user.username));
        setNotice({ key: Date.now(), text: `Deleted @${user.username}.` });
      } else {
        const { project } = target;
        await api.deleteAdminProject(project.id);
        setProjects((list) => list.filter((p) => p.id !== project.id));
        setNotice({ key: Date.now(), text: `Deleted ${project.name ?? project.slug}.` });
      }
      setTarget(null);
      router.refresh();
    } catch (e) {
      // The API's own words (409 cannot_delete_self, 404 no such user); no answer is a connection problem.
      setError(e instanceof ApiError && e.code !== "network_error" ? e.message : NETWORK_ERROR);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      {notice && <DeletedNotice key={notice.key} text={notice.text} />}

      <ListCard
        id="users-title"
        icon={<Users size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-primary" />}
        title="Users"
        count={users.length}
      >
        <thead className="max-sm:hidden">
          <tr>
            <th scope="col" className={`${th} text-left`}>User</th>
            <th scope="col" className={`${th} text-left`}>Login email</th>
            <th scope="col" className={`${th} text-left`}>Joined</th>
            <th scope="col" className={`${th} text-left`}>GitHub</th>
            <th scope="col" className={`${th} text-right`}>Projects</th>
            <th scope="col" className={`${th} text-left`}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {users.map((user) => (
            <tr key={user.id} className={`group ${rowPhone}`}>
              <td className={`${td} ${cellMain}`}>
                <div className="flex min-w-0 items-center gap-[12px]">
                  <Avatar
                    name={user.display_name}
                    src={user.avatar_url}
                    size={36}
                    className="shadow-[0_0_0_2px_var(--color-card),0_0_0_3px_var(--color-line)]"
                  />
                  <div className="max-sm:min-w-0">
                    <b className="block font-semibold text-ink">
                      <Link href={`/u/${user.username}`} className={nameLink}>
                        {user.display_name}
                      </Link>
                      {user.id === meId && (
                        <span className="ml-[8px] inline-flex h-[22px] items-center rounded-full bg-badge px-[8px] text-cap font-semibold text-primary-ink">
                          You
                        </span>
                      )}
                    </b>
                    <small className="block text-cap text-muted">@{user.username}</small>
                  </div>
                </div>
              </td>
              <td className={`${td} max-sm:order-2 max-sm:mt-[6px] max-sm:min-w-0 max-sm:basis-full max-sm:break-words`}>{user.email}</td>
              <td className={`${td} text-muted ${cellFact}`}>
                <span className="sm:hidden">Joined </span>
                {dayMonthYear(user.created_at)}
              </td>
              <td className={`${td} ${cellFact}`}>
                <span className="sm:hidden">GitHub: </span>
                {user.github_login ?? <span className="text-muted">Not connected</span>}
              </td>
              <td className={`${td} text-right tabular-nums ${cellFact}`}>
                {user.project_count}
                <span className="sm:hidden">{user.project_count === 1 ? " project" : " projects"}</span>
              </td>
              <td className={`${td} ${cellAction}`}>
                {user.id !== meId && (
                  <button
                    type="button"
                    aria-label={`Delete @${user.username}`}
                    onClick={(event) => open({ kind: "user", user, opener: event.currentTarget })}
                    className={deleteButton}
                  >
                    Delete
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </ListCard>

      <ListCard
        id="projects-title"
        icon={<LayoutGrid size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-primary" />}
        title="Projects"
        count={projects.length}
      >
        <thead className="max-sm:hidden">
          <tr>
            <th scope="col" className={`${th} text-left`}>Project</th>
            <th scope="col" className={`${th} text-left`}>Owner</th>
            <th scope="col" className={`${th} text-left`}>Published</th>
            <th scope="col" className={`${th} text-left`}>Status</th>
            <th scope="col" className={`${th} text-left`}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {projects.map((project) => {
            const name = project.name ?? project.slug;
            return (
              <tr key={project.id} className={`group ${rowPhone}`}>
                <td className={`${td} ${cellMain}`}>
                  <Link href={`/projects/${project.slug}`} className={`${nameLink} font-semibold`}>
                    {name}
                  </Link>
                  <div className="text-cap text-muted">/projects/{project.slug}</div>
                </td>
                <td className={`${td} ${cellFact} max-sm:mt-[6px]`}>
                  <span className="sm:hidden">By </span>
                  <Link href={`/u/${project.owner_username}`} className={`${nameLink} font-medium max-sm:text-ink`}>
                    @{project.owner_username}
                  </Link>
                </td>
                <td className={`${td} text-muted ${cellFact} max-sm:mt-[6px]`}>
                  <span className="sm:hidden">Published </span>
                  {dayMonthYear(project.published_at)}
                </td>
                <td className={`${td} ${cellFact} max-sm:mt-[6px]`}>
                  {project.status && (
                    <span className="inline-flex items-center gap-[6px] whitespace-nowrap text-cap text-muted">
                      <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full bg-primary" />
                      {labelOf(statuses, project.status)}
                    </span>
                  )}
                </td>
                <td className={`${td} ${cellAction}`}>
                  <button
                    type="button"
                    aria-label={`Delete ${name}`}
                    onClick={(event) => open({ kind: "project", project, opener: event.currentTarget })}
                    className={deleteButton}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </ListCard>

      {target?.kind === "user" && (
        <ConfirmDialog
          title={`Delete @${target.user.username}?`}
          text={`This deletes the account of ${target.user.display_name} and cannot be undone:`}
          confirmLabel="Delete account"
          busy={busy}
          error={error}
          opener={target.opener}
          onConfirm={confirm}
          onCancel={() => setTarget(null)}
        >
          <ul className="ml-[18px] mt-[8px] list-disc text-body text-ink-2">
            {target.user.project_count > 0 && (
              <li>
                {target.user.project_count}{" "}
                {target.user.project_count === 1 ? "project, with its video and images" : "projects, with their video and images"}
              </li>
            )}
            <li>the photo and the banner</li>
            <li>the username @{target.user.username} becomes free for anyone</li>
          </ul>
        </ConfirmDialog>
      )}
      {target?.kind === "project" && (
        <ConfirmDialog
          title={`Delete ${target.project.name ?? target.project.slug}?`}
          text="The project page, its video and its images are deleted. This cannot be undone."
          confirmLabel="Delete project"
          busy={busy}
          error={error}
          opener={target.opener}
          onConfirm={confirm}
          onCancel={() => setTarget(null)}
        />
      )}
    </>
  );
}

/**
 * One list in a full-width card: heading with its icon and count, then the table. On a phone the card
 * runs edge to edge (the page's 16px side padding is taken back) and the table's rows become blocks.
 */
function ListCard({ id, icon, title, count, children }: { id: string; icon: ReactNode; title: string; count: number; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={`${card} mt-[24px] overflow-hidden max-sm:-mx-[16px] max-sm:mt-[20px] max-sm:rounded-none max-sm:border-x-0`}>
      <h2 id={id} className="flex items-center gap-[8px] px-pi pb-[16px] pt-[20px] text-h font-semibold max-sm:px-[16px]">
        {icon}
        {title}
        <span className="text-body font-medium tabular-nums text-muted">{count}</span>
      </h2>
      {/* relative: the screen-reader-only header cell is absolutely placed and must not widen the page. */}
      <div className="relative overflow-x-auto max-sm:overflow-visible">
        <table className="w-full border-collapse text-body max-sm:block">{children}</table>
      </div>
    </section>
  );
}

/** "Deleted ...": the GitHubNotice ok look, gone after 4 seconds. Takes focus once: the deleted row's button is gone. */
function DeletedNotice({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <AutoHide ref={ref} tabIndex={-1} className="mt-[16px] max-w-[640px] outline-none">
      <GitHubNotice text={text} ok />
    </AutoHide>
  );
}
