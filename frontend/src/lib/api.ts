// Types and calls for the backend API. The browser calls /api/* on this site; Next.js forwards
// it to FastAPI (see next.config.ts).

export type Choice = { id: string; label: string };
export type UploadKind = "video" | "image" | "poster" | "avatar";

export type Catalog = {
  project_types: Choice[];
  categories: Choice[];
  statuses: Choice[];
  deliverables: Choice[];
  licenses: Choice[];
  text_limits: Record<string, number>;
  max_tech_name: number;
  max_languages: number;
  max_tools: number;
  upload_rules: Record<UploadKind, { content_types: string[]; max_bytes: number }>;
  // What Render needs: form field names, plus "video". The server checks the same list.
  required_fields: string[];
  tech: { name: string; group: string; icon: string | null }[];
  // The server's username rules, so the sign-up page checks with exactly the same ones.
  username_rules: { pattern: string; reserved: string[] };
  github_sign_in: boolean; // "Continue with GitHub" is set up on the server
  ai_drafts: boolean; // the AI draft of type, category and story (Fill) is set up on the server
  // The longest each profile text may be (name, headline, bio, company, location, public email):
  // the Edit profile page's maxlength and counters.
  profile_limits: Record<"display_name" | "headline" | "bio" | "company" | "location" | "public_email", number>;
};

// The fields a person edits in the form (sent with POST /projects on Render).
export type ProjectForm = {
  name: string | null;
  short_description: string | null;
  project_type: string | null;
  category: string | null;
  problem: string | null;
  outcome: string | null;
  languages: string[];
  tools: string[];
  deliverables: string[];
  license: string | null;
  status: string | null;
  how_it_works: string | null;
  started_on: string | null;
  finished_on: string | null;
  ongoing: boolean;
};
export type FormField = keyof ProjectForm;

export type RepoSnapshot = {
  full_name: string;
  html_url: string;
  description: string | null;
  default_branch: string;
  entries: { name: string; type: "dir" | "file" }[];
  readme_lines: string[];
  fetched_at: string;
};

/** What GitHub knows about a repository, in the upload form's own values; null or empty when it knows nothing
 * (POST /repos/preview). `status` is "archived" or null. */
export type RepoSuggestions = {
  name: string | null;
  short_description: string | null;
  license: string | null;
  status: string | null;
  languages: string[];
  tools: string[];
  deliverables: string[];
  started_on: string | null;
};

/** The AI's draft from the README (POST /autofill/repo-story); an empty string or null means the README does not say. */
export type RepoStory = {
  project_type: string | null;
  category: string | null;
  problem: string | null;
  how_it_works: string | null;
  outcome: string | null;
  short_description: string | null;
  tools: string[]; // catalog names only
  readme_cut: boolean; // only the first part of a long README was read
};

/** A README picture the server put in the temporary folder (POST /repos/demo-image); `url` is a signed link to show it. */
export type DemoImage = { key: string; url: string; content_type: string; size: number; file_name: string };

/** YouTube's still for a video ID (480x360 with black bars: show it with object-cover in a 16:9 frame). */
export const youtubeThumbnail = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

export type Video = {
  url: string;
  poster_url: string | null;
  file_name: string | null;
  content_type: string | null;
  size: number | null;
  duration_seconds: number | null;
};

/** Likes on a project (counted for everyone) and whether the reader liked or saved it (false for a visitor). */
export type Marks = { like_count: number; liked_by_me: boolean; saved_by_me: boolean };
/** Only the marks of a card or project: what a client component is handed, not the whole object. */
export const marksOf = ({ like_count, liked_by_me, saved_by_me }: Marks): Marks => ({ like_count, liked_by_me, saved_by_me });

/** Who published a project, as everyone sees them (no email). */
export type Owner = { username: string; display_name: string; avatar_url: string | null };

export type Project = ProjectForm & Marks & {
  id: string;
  slug: string;
  published_at: string;
  video: Video | null;
  image_url: string | null; // the demo image (signed link) when the demo is not a video
  youtube_id: string | null; // the demo when it is a YouTube video (video and image_url are null then)
  repo_url: string | null;
  repo: RepoSnapshot | null;
  owner: Owner;
  comment_count: number; // comments with text, replies included
  created_at: string;
  updated_at: string;
};

/** One comment (GET /projects/by-slug/<slug>/comments). A placeholder ("Comment deleted") has no author and no body. */
export type ProjectComment = {
  id: string;
  parent_id: string | null; // the top comment of its thread; null for a top comment
  author: Owner | null;
  body: string | null;
  mentions: string[]; // usernames in the body that belong to accounts
  created_at: string;
  can_delete: boolean; // for the reader
};

/** One project in the feed (GET /projects): what its card shows. */
export type ProjectCard = Marks & {
  slug: string;
  name: string | null;
  short_description: string | null;
  project_type: string | null;
  category: string | null;
  status: string | null;
  languages: string[];
  tools: string[];
  demo_type: "video" | "image" | "youtube"; // image, youtube: the card shows poster_url itself
  poster_url: string | null;
  preview_url: string | null; // the short, silent copy the card plays (D34); null until it is made
  published_at: string;
  owner: Owner;
};

/** The optional "about" fields of a person (empty ones are null; open_to_work is never null). */
export type ProfileDetails = {
  headline: string | null;
  bio: string | null;
  company: string | null;
  location: string | null;
  public_email: string | null;
  open_to_work: boolean;
};

/** The logged-in person, as GET /auth/me returns them (their own email included). */
export type Me = {
  id: string;
  username: string;
  display_name: string;
  email: string;
  github_login: string | null;
  avatar_url: string | null;
  created_at: string;
  unread_notifications: number; // only GET /auth/me counts them; other answers leave 0
  newest_unread_at: string | null; // when the newest of them was made (the same: only GET /auth/me)
} & ProfileDetails;

/** One row of the bell (GET /me/notifications): someone replied to your comment, or mentioned you. */
export type AppNotification = {
  id: string;
  kind: "reply" | "mention";
  actor: Owner;
  project: { slug: string; name: string | null };
  comment_id: string;
  preview: string;
  created_at: string;
  read: boolean;
};

/** What GitHub shows for an account, each null when it shows nothing (POST /autofill/github-user). */
export type ProfileSuggestions = {
  display_name: string | null;
  bio: string | null;
  company: string | null;
  location: string | null;
  public_email: string | null;
  avatar_url: string | null;
};

/** The Edit profile form, sent whole on every save (empty text is stored as nothing). */
export type ProfileEdit = {
  display_name: string;
  username?: string | null;
  headline: string;
  bio: string;
  company: string;
  location: string;
  public_email: string;
  open_to_work: boolean;
  // The photo (author details Part D). Absent = keep it. `photo_upload` is the temporary key an
  // upload link gave; `photo_remove` clears the photo. Never both.
  photo_upload?: string;
  photo_remove?: boolean;
};

export type SignUp = { display_name: string; username: string; email: string; password: string };

/** A profile page (/u/<username>): the person and their projects, newest first. */
export type Profile = {
  user: Owner & ProfileDetails & { github_login: string | null; joined: string }; // joined: "2026-03"
  projects: ProjectCard[];
};

/** One row of the admin Users table (GET /admin/users): the login email is only ever sent to the admin. */
export type AdminUser = {
  id: string;
  username: string;
  display_name: string;
  email: string;
  created_at: string;
  github_login: string | null;
  avatar_url: string | null; // the photo link, or null (the Avatar then shows the first letter)
  project_count: number;
};

/** One row of the admin Projects table (GET /admin/projects). */
export type AdminProject = {
  id: string;
  slug: string;
  name: string | null;
  owner_username: string;
  published_at: string;
  status: string | null; // a catalog status id
};

export type UploadTicket = { upload_url: string; key: string; headers: Record<string, string> };

/** Everything sent on Render: the form plus the temporary file keys and the repository link. */
export type NewProject = ProjectForm & {
  video: { key: string; file_name: string; duration_seconds: number | null } | null;
  image: { key: string; file_name: string } | null;
  youtube_id: string | null; // the demo is exactly one of video, image or youtube_id
  poster_key: string | null;
  repo_url: string | null;
};

export const EMPTY_FORM: ProjectForm = {
  name: null,
  short_description: null,
  project_type: null,
  category: null,
  problem: null,
  outcome: null,
  languages: [],
  tools: [],
  deliverables: [],
  license: null,
  status: null,
  how_it_works: null,
  started_on: null,
  finished_on: null,
  ongoing: false,
};

/** An error answered by the API: {"error": {"code", "message"}}. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body?.error ?? {};
    throw new ApiError(response.status, error.code ?? "network_error", error.message ?? "Request failed");
  }
  return body as T;
}

const json = (data: unknown) => JSON.stringify(data);

export const api = {
  catalog: () => request<Catalog>("/catalog"),
  // Before Render: nothing is stored on the server.
  uploadUrl: (kind: UploadKind, file: { content_type: string; size: number }) =>
    request<UploadTicket>(`/uploads/${kind}/url`, { method: "POST", body: json(file) }),
  // `suggestions` is optional: a server that predates the Fill button does not send it.
  previewRepo: (url: string) =>
    request<RepoSnapshot & { suggestions?: RepoSuggestions; demo_images?: string[]; demo_youtube?: string | null }>("/repos/preview", { method: "POST", body: json({ url }) }),
  // The first usable README picture, or null (204) when none is; the signal lets Undo stop the wait.
  demoImage: (urls: string[], signal: AbortSignal) =>
    request<DemoImage | null>("/repos/demo-image", { method: "POST", body: json({ urls }), signal }),
  // Takes 4-13 s; the signal lets Undo stop the wait.
  repoStory: (url: string, signal: AbortSignal) =>
    request<RepoStory>("/autofill/repo-story", { method: "POST", body: json({ url }), signal }),
  // Render: the one request that creates the project.
  createProject: (project: NewProject) => request<Project>("/projects", { method: "POST", body: json(project) }),
  // Accounts: always from the browser, so the login cookie the answer sets reaches the browser.
  signUp: (data: SignUp) => request<Me>("/auth/signup", { method: "POST", body: json(data) }),
  logIn: (email: string, password: string) => request<Me>("/auth/login", { method: "POST", body: json({ email, password }) }),
  saveProfile: (form: ProfileEdit) => request<Me>("/auth/me/profile", { method: "PUT", body: json(form) }),
  // Edit profile: what GitHub shows for the link; nothing is stored.
  githubUser: (link: string) => request<ProfileSuggestions>("/autofill/github-user", { method: "POST", body: json({ link }) }),
  logOut: () => request<null>("/auth/logout", { method: "POST" }),
  // Admin page: from the browser, so the API's Origin check sees this site.
  deleteAdminUser: (id: string) => request<null>(`/admin/users/${id}`, { method: "DELETE" }),
  deleteAdminProject: (id: string) => request<null>(`/admin/projects/${id}`, { method: "DELETE" }),
  // Like or Save (on), or take it back; the answer is the project's marks after the change.
  mark: (slug: string, kind: "like" | "save", on: boolean) =>
    request<Marks>(`/projects/by-slug/${encodeURIComponent(slug)}/${kind}`, { method: on ? "PUT" : "DELETE" }),
  // Comments: threads in the server's order (see groupThreads); a reply's parent is the thread's top comment.
  comments: (slug: string) => request<{ items: ProjectComment[] }>(`/projects/by-slug/${encodeURIComponent(slug)}/comments`),
  addComment: (slug: string, body: string, parentId: string | null) =>
    request<ProjectComment>(`/projects/by-slug/${encodeURIComponent(slug)}/comments`, {
      method: "POST",
      body: json({ body, parent_id: parentId }),
    }),
  deleteComment: (id: string) => request<null>(`/comments/${id}`, { method: "DELETE" }),
  // The bell: the newest rows with their read state, and "mark everything read" (204).
  notifications: () => request<{ unread: number; items: AppNotification[] }>("/me/notifications"),
  readNotifications: () => request<null>("/me/notifications/read", { method: "POST" }),
  // The @ list: up to five people whose username or name starts with q (never the asker).
  searchUsers: (q: string) => request<Owner[]>(`/users?q=${encodeURIComponent(q)}`),
};
