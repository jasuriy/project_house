import { cookies } from "next/headers";
import { cache } from "react";
import type { AdminProject, AdminUser, Catalog, Me, Profile, Project, ProjectCard } from "./api";

// Server components call FastAPI directly (not through the /api rewrite): the request starts on
// the server, so there is no browser and no cross-origin question.
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

/**
 * `asReader`: send the login cookie, so the answer says what this person liked and saved. Reading
 * cookies is request data: such callers must sit inside <Suspense>.
 */
async function get<T>(path: string, asReader = false): Promise<T | null> {
  const cookie = asReader ? await loginCookie() : null;
  const response = await fetch(`${API_URL}/api/v1${path}`, { cache: "no-store", headers: cookie ? { Cookie: cookie } : undefined });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`API ${path} answered ${response.status}`);
  return (await response.json()) as T;
}

/** A published project by its address, or null when there is none. */
export const fetchPublishedProject = (slug: string) =>
  get<Project>(`/projects/by-slug/${encodeURIComponent(slug)}`, true);

/** A person's profile with their projects, or null when no one has this username. */
export const fetchProfile = (username: string) => get<Profile>(`/users/${encodeURIComponent(username)}`, true);

/**
 * What the logged-in person liked or saved, newest mark first (their own profile only), or null when
 * the API could not answer: the profile then shows without that list instead of failing.
 */
export async function fetchMine(kind: "likes" | "saves"): Promise<ProjectCard[] | null> {
  try {
    return (await get<{ items: ProjectCard[] }>(`/me/${kind}`, true))?.items ?? null;
  } catch {
    return null;
  }
}

export async function fetchCatalog(): Promise<Catalog> {
  const catalog = await get<Catalog>("/catalog");
  if (!catalog) throw new Error("Catalog not found");
  return catalog;
}

/** The feed: newest first, optionally one category and a search in name, description and stack. */
export async function fetchFeed(filters: { category?: string; q?: string }): Promise<ProjectCard[]> {
  const query = new URLSearchParams();
  if (filters.category) query.set("category", filters.category);
  if (filters.q) query.set("q", filters.q);
  const feed = await get<{ items: ProjectCard[] }>(`/projects${query.size ? `?${query}` : ""}`, true);
  return feed?.items ?? [];
}

/** Who is looking at the page. "unknown" when the API could not say (never shown as logged out). */
export type Account = { state: "in"; me: Me } | { state: "out" } | { state: "unknown" };

/** For Like and Save (SignedIn): yes, no, or null when the API could not say. */
export const signedIn = (account: Account) => (account.state === "unknown" ? null : account.state === "in");

/**
 * The Cookie header that carries the login, or null when there is no usable login cookie. Only a
 * value shaped like our tokens is forwarded: the cookie arrives URL-decoded, so a crafted one could
 * otherwise put "; other=..." into the Cookie header sent to the API. Reading cookies is request
 * data (cacheComponents): callers must sit inside <Suspense>.
 */
async function loginCookie(): Promise<string | null> {
  const token = (await cookies()).get("ph_session")?.value;
  if (!token || !/^[A-Za-z0-9_-]{20,128}$/.test(token)) return null;
  return `ph_session=${token}`;
}

/**
 * The logged-in person, read once per request (React cache: the header and the page share it).
 * Only the login cookie is forwarded, and only on this GET. Callers must sit inside <Suspense>.
 */
export const getAccount = cache(async (): Promise<Account> => {
  const cookie = await loginCookie();
  if (!cookie) return { state: "out" };
  try {
    const response = await fetch(`${API_URL}/api/v1/auth/me`, { cache: "no-store", headers: { Cookie: cookie } });
    if (response.status === 200) return { state: "in", me: (await response.json()) as Me };
    if (response.status === 401) return { state: "out" };
    return { state: "unknown" };
  } catch {
    return { state: "unknown" };
  }
});

/**
 * An admin-only list, read with the login cookie. null when the person is not the admin (the API
 * answers 404 to everyone else, 401 would mean logged out) or has no login: the page then shows
 * the normal 404. Callers must sit inside <Suspense>.
 */
async function getAsAdmin<T>(path: string): Promise<T | null> {
  const cookie = await loginCookie();
  if (!cookie) return null;
  const response = await fetch(`${API_URL}/api/v1/admin${path}`, { cache: "no-store", headers: { Cookie: cookie } });
  if (response.status === 404 || response.status === 401) return null;
  if (!response.ok) throw new Error(`API /admin${path} answered ${response.status}`);
  return (await response.json()) as T;
}

/** Every user, newest first (admin only). */
export const fetchAdminUsers = () => getAsAdmin<AdminUser[]>("/users");

/** Every project, newest first (admin only). */
export const fetchAdminProjects = () => getAsAdmin<AdminProject[]>("/projects");
