"use client";

import { Check, CircleAlert, LoaderCircle, Undo } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FormAlert, SubmitButton, focusFirst, readFailure } from "@/components/account/auth-forms";
import { card } from "@/components/page/parts";
import { rememberRename } from "@/components/project/back-link";
import { Field, TextAreaField, TextField } from "@/components/ui/form";
import { GitHubIcon } from "@/components/ui/icons";
import { ApiError, type Catalog, type Me, type ProfileEdit, type ProfileSuggestions, api } from "@/lib/api";
import { type FillId, fillFields } from "@/lib/profile-fill";
import { UploadRefusedError, putWithProgress } from "@/lib/upload";
import {
  IMAGE_IDS,
  IMAGE_KIND,
  type ImageId,
  type ImageNote,
  type ImageRules,
  PhotoField,
  prepareImage,
  useImageChange,
} from "./profile-images";

// The Edit profile form (author details Parts B, C and D, design: docs/design/profile-details/edit.html).
// Four cards in two stacks: "Photo" over "Name and username" | "About you" over "Details".
// - Changes wait for Save; there is no Cancel and no warning when leaving (Back is the way out).
// - Name and Username are checked here when Save is pressed (Username with the catalog's rules and
//   the sign-up page's messages); every other answer comes from the server (one message per field,
//   the first failing one). The message sits under its field, which takes focus.
// - Username: the hint shows the profile address the typed name gives. A name the server answered
//   "taken" for is remembered, so it keeps showing as taken until it is edited.
// - Save sends the whole form (the username only when it was changed). On success the page goes to the profile at the username the server
//   returned, with router.replace, so Back does not return to a form holding the old values.
// - Photo: a picked file is checked, then drawn again in the browser (that drops its metadata) and
//   shown from memory; a spinner covers the photo while it is drawn and while it uploads. Save waits
//   for a file still being drawn, uploads the new file to R2 (the button says "Uploading photo N%",
//   then "Saving...", and the image buttons are off), then sends its temporary key
//   with the form, or photo_remove; an unchanged photo sends nothing. A file dropped on the page is
//   ignored (the browser would open it). A key stays in state, so a save refused for another reason
//   (a taken username) sends it again without uploading again; a key the server says is missing is
//   dropped, so the next Save uploads the file again.
// - Fill from GitHub: the card above the cards takes a GitHub link (Enter in its box fills, never saves).
//   Every box GitHub has a value for is replaced (never Username, Headline or Open to work); the photo
//   only when the form has none, fetched here and sent through the pick path like a chosen file. A small
//   "GitHub" chip marks each filled box until it is edited, and one Undo puts back only the boxes (and
//   the photo) still marked. A failed fill changes nothing: a bad link is shown under the box, GitHub down in a note.

type Limits = Catalog["profile_limits"];
// In the order the boxes appear on the page (the order focus follows to the first problem).
const FIELDS = ["name", "username", "headline", "bio", "company", "location", "email"] as const;
const FOCUS_ORDER = [...IMAGE_IDS, ...FIELDS];
type FieldId = (typeof FIELDS)[number];
type Values = Record<FieldId, string> & { open: boolean };
type Errors = Partial<Record<FieldId, string | null>>;

/** The form's box ids differ from the server's field names for these two. */
const FIELD_OF: Record<string, FieldId> = { display_name: "name", public_email: "email" };
const UPLOAD_FAILED = "The image did not upload. Check your connection and try again.";
const UPLOAD_REFUSED = "The image upload was refused. Try again.";
const IMAGE_MISSING = "The image did not arrive. Press Save to send it again.";
const GITHUB_DOWN = "GitHub did not answer, try again in a minute. Nothing in the form was changed.";
const NOTHING_TO_FILL = "This GitHub account had nothing new to copy into the form.";
/** What a fill did: how many boxes it set, and what Undo needs (null when it set none). `at` tells two
 * fills apart, so a repeat of the same words is announced again. */
type Filled = { at: number; count: number; undo: { before: Partial<Record<FillId, string>>; photo: boolean } | null };

const startValues = (me: Me): Values => ({
  name: me.display_name,
  username: me.username,
  headline: me.headline ?? "",
  bio: me.bio ?? "",
  company: me.company ?? "",
  location: me.location ?? "",
  email: me.public_email ?? "",
  open: me.open_to_work,
});

// The username goes only when it differs from the one the page loaded with: a form opened before a
// rename in another tab then cannot move the address back (the server keeps the name when it gets none).
const toProfile = (v: Values, loadedUsername: string): ProfileEdit => {
  const username = v.username.trim().toLowerCase();
  return {
    display_name: v.name.trim(),
    username: username === loadedUsername ? null : username,
    headline: v.headline,
    bio: v.bio,
    company: v.company,
    location: v.location,
    public_email: v.email,
    open_to_work: v.open,
  };
};

/** A section card: a title (text, or text with an icon or a chip), then its fields (the Edit profile
 * mockup's own card). On a phone it runs edge to edge (the page's 16px side padding is taken back) with 16px inside. */
function Section({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className={`${card} flex flex-col gap-[16px] p-pi max-sm:-mx-[16px] max-sm:rounded-none max-sm:border-x-0 max-sm:p-[16px]`}
    >
      <h2 id={id} className="flex min-h-[28px] items-center gap-[10px] text-h font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Marks a box (or the photo) the GitHub fill set, until it is edited. */
function GitHubChip() {
  return (
    <span className="inline-flex items-center rounded-full border border-sage-line bg-chip px-[8px] py-px text-[11px] font-semibold leading-[1.5] text-primary-ink">
      <span className="sr-only">filled from </span>
      GitHub
    </span>
  );
}

/** The picture GitHub serves for the link (its image host allows this cross-site read), or null when it
 * did not arrive in time, is not an accepted type, or the request failed: the fill goes on without it. */
async function fetchAvatar(url: string, types: string[]): Promise<File | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const blob = await response.blob();
    return response.ok && types.includes(blob.type) ? new File([blob], "github-photo", { type: blob.type }) : null;
  } catch {
    return null;
  }
}

/** What a screen reader says about a box with a limit (the text beyond it is cut as it is typed). */
function LimitNote({ id, max }: { id: string; max: number }) {
  return (
    <span id={id} className="sr-only">
      Up to {max} characters.
    </span>
  );
}

export function EditProfileForm({
  me,
  limits,
  rules,
  imageRules,
  host,
}: {
  me: Me;
  limits: Limits;
  rules: Catalog["username_rules"];
  imageRules: ImageRules;
  host: string;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(() => startValues(me));
  const [shown, setShown] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const sending = useRef(false); // set at once; `pending` is only seen after the next render
  // A pick being prepared (checked and drawn again): Save waits for it. The number says which pick
  // of an image is the latest, so an older one finishing late, or one a Remove came after, is dropped.
  const preparing = useRef<Partial<Record<ImageId, Promise<boolean>>>>({});
  const latestPick = useRef<Record<ImageId, number>>({ photo: 0 });
  const [taken, setTaken] = useState<string | null>(null); // the name the server last said was taken
  const pattern = new RegExp(rules.pattern);
  const images = { photo: useImageChange(me.avatar_url) };
  const [imageNote, setImageNote] = useState<Partial<Record<ImageId, ImageNote | null>>>({});
  const [drawing, setDrawing] = useState<Partial<Record<ImageId, boolean>>>({}); // a pick being prepared
  const [uploaded, setUploaded] = useState<number | null>(null); // the upload's fraction while Save sends a file
  const accept = imageRules.avatar.content_types.join(",");
  const [link, setLink] = useState(me.github_login ? `github.com/${me.github_login}` : "");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [fillAlert, setFillAlert] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const fillingNow = useRef(false); // set at once, as `sending`
  const [filled, setFilled] = useState<Filled | null>(null);
  const [marked, setMarked] = useState<(FillId | ImageId)[]>([]); // the boxes still marked "GitHub"

  const checkName = (name: string) => (name.trim() ? null : "Enter your name.");
  // The sign-up page's messages for a username.
  const checkUsername = (value: string, takenName = taken) => {
    const username = value.trim().toLowerCase();
    return !username
      ? "Choose a username"
      : !pattern.test(username)
        ? "Use 3-30 letters, digits or hyphens, with no hyphen at the start or end"
        : rules.reserved.includes(username) || username === takenName
          ? "This username is taken"
          : null;
  };

  const change = (field: FieldId) => (value: string) => {
    setValues({ ...values, [field]: value });
    setMarked((m) => m.filter((id) => id !== field));
    // A field that shows a problem checks again as you type (Name, Username), or clears (a server answer).
    if (shown[field]) {
      const again = field === "name" ? checkName(value) : field === "username" ? checkUsername(value) : null;
      setShown({ ...shown, [field]: again });
    }
  };

  // A file dropped on the page would open in this tab and lose every unsaved edit.
  useEffect(() => {
    const ignoreFiles = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", ignoreFiles);
    window.addEventListener("drop", ignoreFiles);
    return () => {
      window.removeEventListener("dragover", ignoreFiles);
      window.removeEventListener("drop", ignoreFiles);
    };
  }, []);

  // Picking changes the form only. The focus goes back to the field's button, which may be a new one.
  // The job answers false when the file was refused (its message is shown under the field).
  const pick = (id: ImageId) => (file: File, fromGitHub = false) => {
    if (sending.current) return; // the buttons are off while saving; this is for a dialog opened before
    const number = ++latestPick.current[id];
    const job = (async () => {
      const checked = await prepareImage(file, IMAGE_KIND[id], imageRules);
      if (number !== latestPick.current[id]) return true; // replaced meanwhile
      if ("error" in checked) {
        setImageNote((n) => ({ ...n, [id]: { text: checked.error, announce: true } }));
        return false;
      }
      flushSync(() => {
        images[id].pick(checked.blob);
        setImageNote((n) => ({ ...n, [id]: null }));
        setMarked((m) => (fromGitHub ? [...m.filter((x) => x !== id), id] : m.filter((x) => x !== id)));
      });
      // Save is waiting, or the fill keeps the focus on its own button: leave it
      if (!sending.current && !fromGitHub) document.getElementById(id)?.focus();
      return true;
    })();
    preparing.current[id] = job;
    setDrawing((d) => ({ ...d, [id]: true }));
    void job.then(() => {
      if (preparing.current[id] !== job) return; // a newer pick is still being prepared
      delete preparing.current[id];
      setDrawing((d) => ({ ...d, [id]: false }));
    });
  };
  const removeImage = (id: ImageId) => () => {
    if (sending.current) return;
    latestPick.current[id]++; // a pick still being prepared is dropped: Remove came after it
    flushSync(() => {
      images[id].remove();
      setImageNote((n) => ({ ...n, [id]: null }));
      setMarked((m) => m.filter((x) => x !== id));
    });
    document.getElementById(id)?.focus();
  };

  // The person has a photo when a picked file is shown or being drawn, or the saved one is not removed.
  const hasPhoto = () => {
    const current = images.photo.current();
    return !!preparing.current.photo || (current ? current.type === "new" : !!me.avatar_url);
  };

  // Copies what GitHub shows into the form; nothing is sent until Save. A failed request changes nothing.
  const fill = async () => {
    if (sending.current || fillingNow.current) return;
    fillingNow.current = true;
    setFilling(true);
    setLinkError(null);
    setFillAlert(null);
    try {
      let suggestions: ProfileSuggestions;
      try {
        suggestions = await api.githubUser(link.trim());
      } catch (error) {
        if (error instanceof ApiError && (error.code === "github_link_invalid" || error.code === "github_user_not_found")) {
          flushSync(() => setLinkError(error.message)); // the server's words name the account
          // As the Username box: blur first, so focusing it again reads the box with its message.
          const box = document.getElementById("github-link");
          if (document.activeElement === box) box?.blur();
          box?.focus();
        } else if (error instanceof ApiError && error.status < 500 && error.code !== "network_error") {
          setFillAlert(readFailure(error).message); // 401: logged out
        } else {
          setFillAlert(GITHUB_DOWN); // github_unavailable, any 5xx, no answer at all
        }
        return;
      }
      const types = imageRules.avatar.content_types;
      const avatar = suggestions.avatar_url && !hasPhoto() ? await fetchAvatar(suggestions.avatar_url, types) : null;
      if (sending.current) return; // Save started meanwhile and sent the form as it was
      let fields: ReturnType<typeof fillFields> = {};
      let before: Partial<Record<FillId, string>> = {};
      flushSync(() =>
        setValues((v) => {
          fields = fillFields(suggestions, v);
          before = Object.fromEntries(Object.keys(fields).map((id) => [id, v[id as FillId]]));
          return { ...v, ...fields };
        }),
      );
      const ids = Object.keys(fields) as FillId[];
      setShown((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, null])) }));
      setMarked((m) => [...new Set([...m, ...ids])]);
      let photo = false;
      if (avatar && !hasPhoto()) {
        const mine = latestPick.current.photo + 1; // the pick below takes this number
        pick("photo")(avatar, true);
        // not replaced by the person's own pick meanwhile
        photo = (await preparing.current.photo) === true && latestPick.current.photo === mine;
      }
      const count = ids.length + (photo ? 1 : 0);
      setFilled({ at: Date.now(), count, undo: count ? { before, photo } : null });
    } finally {
      fillingNow.current = false;
      setFilling(false);
    }
  };

  // Puts back only the boxes (and the photo) still marked "GitHub"; a box the person edited stays as typed.
  const undoFill = () => {
    if (sending.current || fillingNow.current || !filled?.undo) return;
    const { before, photo } = filled.undo;
    const untouched = Object.entries(before).filter(([id]) => marked.includes(id as FillId));
    setValues((v) => ({ ...v, ...Object.fromEntries(untouched) }));
    if (photo && marked.includes("photo")) removeImage("photo")(); // as the Remove button: back to before the fill
    setMarked([]);
    setFilled(null);
    document.getElementById("fill")?.focus(); // the Undo button is gone
  };

  // What one image adds to the form. A new file is uploaded here (ticket, then PUT to R2) unless an
  // earlier Save already did; unchanged sends nothing.
  const sendImage = async (id: ImageId): Promise<{ upload?: string; remove?: boolean }> => {
    const change = images[id].current(); // not the render's copy: a pick may have finished while Save waited
    if (!change) return {};
    if (change.type === "remove") return { remove: true };
    if (change.key) return { upload: change.key };
    const { blob } = change;
    setUploaded(0);
    try {
      const ticket = await api.uploadUrl(IMAGE_KIND[id], { content_type: blob.type, size: blob.size });
      await putWithProgress(ticket.upload_url, blob, ticket.headers, setUploaded);
      images[id].setKey(ticket.key);
      return { upload: ticket.key };
    } finally {
      setUploaded(null);
    }
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending.current) return;
    setAlert(null);
    // The server's earlier answers stay under their fields until those are edited.
    const problems: Errors = { ...shown, name: checkName(values.name), username: checkUsername(values.username) };
    flushSync(() => setShown(problems)); // on screen before focus moves
    if (focusFirst(FOCUS_ORDER, problems)) return;
    sending.current = true;
    setPending(true);
    setImageNote({});
    // A pick still being drawn is never lost: wait for it. A refused one has shown its message, so stop.
    const picked = await Promise.all(IMAGE_IDS.map((id) => preparing.current[id] ?? true));
    const refused = IMAGE_IDS.find((_, i) => !picked[i]);
    if (refused) {
      sending.current = false;
      setPending(false);
      document.getElementById(refused)?.focus();
      return;
    }
    let photo: Awaited<ReturnType<typeof sendImage>>;
    try {
      photo = await sendImage("photo");
    } catch (error) {
      sending.current = false;
      setPending(false);
      setAttempt((n) => n + 1);
      // R2 answered with an error (UPLOAD_REFUSED); a refusal of the link request with its own words
      // (logged out) is shown as is; no answer at all gets ours.
      setAlert(
        error instanceof UploadRefusedError
          ? UPLOAD_REFUSED
          : error instanceof ApiError && error.status < 500 && error.code !== "network_error"
            ? error.message
            : UPLOAD_FAILED,
      );
      return;
    }
    try {
      const saved = await api.saveProfile({
        ...toProfile(values, me.username),
        photo_upload: photo.upload,
        photo_remove: photo.remove,
      });
      // After a rename the old address is behind us in history and only forwards here: Back skips it.
      if (saved.username !== me.username) rememberRename(`/u/${me.username}`, `/u/${saved.username}`);
      router.replace(`/u/${saved.username}?saved=1`); // the name the server stored, not the one typed
      router.refresh(); // drops the browser's copies of pages read before the save (the old profile)
      return; // the page is leaving; the button stays busy
    } catch (error) {
      sending.current = false;
      setPending(false);
      if (error instanceof ApiError && error.code === "username_taken") {
        const name = values.username.trim().toLowerCase();
        setTaken(name);
        const again: Errors = { ...problems, username: checkUsername(name, name) };
        flushSync(() => setShown(again));
        // Enter in the Username box leaves focus there, so focusFirst moves nothing and the message is
        // not read: blur first, so the focus event fires again and the field is read with its message.
        const box = document.getElementById("username");
        if (document.activeElement === box) box?.blur();
        focusFirst(FOCUS_ORDER, again);
        return;
      }
      if (error instanceof ApiError && error.code === "upload_missing") {
        // "photo_upload: the image is missing ...": the key is no good. Drop it, so the next Save uploads the file again.
        const field = error.message.split(": ")[0];
        const id = field === "photo_upload" ? "photo" : null;
        if (id) {
          images[id].setKey(null);
          flushSync(() => setImageNote({ [id]: { text: IMAGE_MISSING, announce: false } }));
          document.getElementById(id)?.focus();
          return;
        }
      }
      const failure = readFailure(error);
      const field = failure.field && FIELD_OF[failure.field] ? FIELD_OF[failure.field] : failure.field;
      if (error instanceof ApiError && error.code === "validation_error" && FIELDS.includes(field as FieldId)) {
        const again: Errors = { [field as FieldId]: failure.message };
        flushSync(() => setShown(again));
        focusFirst(FOCUS_ORDER, again);
        return;
      }
      setAttempt((n) => n + 1);
      setAlert(failure.message); // 401, 403, no answer: one message above the button
    }
  };

  // The "GitHub" chip in a field's label row while the fill's value stands.
  const gh = (id: FillId) => (marked.includes(id) ? <GitHubChip /> : undefined);

  // The address the typed name would give (the design's words; "..." while the box is empty).
  const usernameHint = (
    <>
      Your profile address: {host}/u/<b className="font-medium text-ink-2">{values.username.trim().toLowerCase() || "..."}</b>.
      Changing the username changes this address.
    </>
  );

  return (
    // method="post": Enter before the page's script has loaded must not put the fields in the address.
    <form method="post" noValidate onSubmit={submit} aria-busy={pending || undefined}>
      <div className="mt-[24px] max-sm:mt-[20px]">
        <Section
          id="fill-title"
          title={
            <>
              <GitHubIcon size={20} />
              Fill from GitHub
            </>
          }
        >
          <p id="github-link-hint" className="text-cap text-muted">
            Paste your GitHub profile link. Name, bio, company, location, public email and photo are copied into the form.
          </p>
          <div className="flex flex-wrap items-center gap-[16px]">
            <div className="flex w-full max-w-full items-start gap-[8px] sm:w-auto">
              {/* Enter here fills; without this the form's Save button would take it. */}
              <div
                className="flex min-w-0 flex-1 flex-col gap-[6px] sm:w-[520px] sm:flex-initial"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void fill();
                  }
                }}
              >
                <label htmlFor="github-link" className="sr-only">
                  GitHub profile link
                </label>
                <TextField
                  id="github-link"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={200}
                  value={link}
                  onChange={(value) => {
                    setLink(value);
                    setLinkError(null);
                  }}
                  placeholder="github.com/username"
                  invalid={!!linkError}
                  describedBy="github-link-message"
                  hintId="github-link-hint"
                />
                {linkError && (
                  <p id="github-link-message" className="flex gap-[6px] text-cap text-danger">
                    <CircleAlert size={16} strokeWidth={2} aria-hidden="true" className="mt-px shrink-0" />
                    {linkError}
                  </p>
                )}
              </div>
              <button
                type="button"
                id="fill"
                onClick={() => void fill()}
                aria-disabled={filling || pending || undefined}
                className={`inline-flex h-[44px] shrink-0 items-center justify-center gap-[8px] rounded-[10px] bg-primary px-[16px] text-body font-semibold text-white outline-none transition-colors hover:bg-primary-strong aria-disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary ${filling ? "cursor-progress" : ""}`}
              >
                {filling && <LoaderCircle size={16} strokeWidth={2} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
                {filling ? "Filling..." : "Fill"}
              </button>
            </div>
            <p className="text-cap text-muted">
              LinkedIn does not let apps read profiles, so only GitHub can fill this form.
            </p>
          </div>
          <FormAlert message={fillAlert} />
          {/* The live region stays in the page, empty, so the text put in it is announced; a new key for
              each fill makes a repeat of the same words a new text. Undo stays outside it. */}
          <div
            className={
              filled
                ? "flex flex-col gap-[10px] rounded-[10px] border border-sage-line bg-chip px-[14px] py-[12px] text-body text-primary-ink sm:flex-row sm:items-center sm:gap-[12px] sm:py-[10px]"
                : "sr-only"
            }
          >
            <p role="status" className="flex flex-1 gap-[8px]">
              {filled && (
                <span key={filled.at} className="flex gap-[8px]">
                  <Check size={18} strokeWidth={2} aria-hidden="true" className="mt-[3px] shrink-0" />
                  {filled.undo
                    ? `Filled ${filled.count} ${filled.count === 1 ? "field" : "fields"} from GitHub. Check them before you save.`
                    : NOTHING_TO_FILL}
                </span>
              )}
            </p>
            {filled?.undo && (
              <button
                type="button"
                onClick={undoFill}
                aria-disabled={filling || pending || undefined}
                className="inline-flex h-[36px] shrink-0 items-center justify-center gap-[8px] self-start rounded-[10px] border border-field-line bg-card px-[16px] text-cap font-semibold text-ink outline-none transition-colors hover:border-field-hover hover:bg-page aria-disabled:cursor-default aria-disabled:opacity-70 aria-disabled:hover:border-field-line aria-disabled:hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary max-sm:h-[44px] max-sm:text-body"
              >
                <Undo size={16} strokeWidth={2} aria-hidden="true" />
                Undo the fill
              </button>
            )}
          </div>
        </Section>
      </div>
      <div className="mt-gc grid grid-cols-1 items-start gap-gc max-sm:mt-gs max-sm:gap-gs min-[68.75rem]:grid-cols-2">
        {/* Two stacks, not one grid of rows: a short card would leave a hole under it until the
            taller card beside it ends. Below the desk breakpoint the stacks follow each other. */}
        <div className="flex min-w-0 flex-col gap-gc max-sm:gap-gs">
          <Section
            id="images-title"
            title={
              <>
                Photo
                {marked.includes("photo") && <GitHubChip />}
              </>
            }
          >
            <PhotoField
              name={me.display_name}
              src={images.photo.src}
              busy={!!drawing.photo || uploaded !== null}
              accept={accept}
              disabled={pending}
              message={imageNote.photo ?? null}
              onFile={pick("photo")}
              onRemove={removeImage("photo")}
            />
          </Section>
          <Section id="name-card-title" title="Name and username">
            <Field id="name" label="Name" aside={gh("name")} message={shown.name} announce={false}>
              <TextField
                id="name"
                name="display_name"
                autoComplete="name"
                value={values.name}
                onChange={change("name")}
                maxLength={limits.display_name}
                invalid={!!shown.name}
                describedBy="name-message"
                hintId="name-limit"
              />
              <LimitNote id="name-limit" max={limits.display_name} />
            </Field>
            <Field id="username" label="Username" message={shown.username} hint={usernameHint} announce={false}>
              <TextField
                id="username"
                name="username"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={values.username}
                onChange={change("username")}
                maxLength={30}
                invalid={!!shown.username}
                describedBy="username-message"
                hintId="username-hint"
              />
            </Field>
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-gc max-sm:gap-gs">
          <Section id="about-title" title="About you">
            <Field
              id="headline"
              label="Headline"
              count={{ value: values.headline.length, max: limits.headline }}
              message={shown.headline}
              announce={false}
            >
              <TextField
                id="headline"
                name="headline"
                value={values.headline}
                onChange={change("headline")}
                maxLength={limits.headline}
                placeholder="e.g. Backend engineer"
                invalid={!!shown.headline}
                describedBy="headline-message"
                hintId="headline-limit"
              />
              <LimitNote id="headline-limit" max={limits.headline} />
            </Field>
            <Field
              id="bio"
              label="Bio"
              count={{ value: values.bio.length, max: limits.bio }}
              aside={gh("bio")}
              message={shown.bio}
              announce={false}
            >
              <TextAreaField
                id="bio"
                value={values.bio}
                onChange={change("bio")}
                maxLength={limits.bio}
                placeholder="A sentence or two about you and what you build"
                invalid={!!shown.bio}
                describedBy="bio-message"
                hintId="bio-limit"
                oneParagraph
                className="min-h-[96px] leading-[1.6]"
              />
              <LimitNote id="bio-limit" max={limits.bio} />
            </Field>
            {/* The whole row is the target: the label's ::after covers it, so a click on the words, the
                hint or the empty part toggles the box. The hint stays outside the label, so it
                describes the checkbox (aria-describedby) instead of becoming part of its name. */}
            <div className="relative flex min-h-[44px] items-start gap-[12px] pt-[10px]">
              <input
                id="open"
                name="open_to_work"
                type="checkbox"
                checked={values.open}
                onChange={(e) => setValues({ ...values, open: e.target.checked })}
                aria-describedby="open-hint"
                className="mt-[2px] size-[20px] shrink-0 cursor-pointer accent-primary"
              />
              <div>
                <label
                  htmlFor="open"
                  className="cursor-pointer text-body font-medium text-ink after:absolute after:inset-0 after:cursor-pointer after:content-['']"
                >
                  Open to work
                </label>
                <p id="open-hint" className="text-cap text-muted">
                  Shows an &quot;Open to work&quot; badge under your name.
                </p>
              </div>
            </div>
          </Section>
          <Section id="details-title" title="Details">
            <Field id="company" label="Company or work" aside={gh("company")} message={shown.company} announce={false}>
              <TextField
                id="company"
                name="company"
                autoComplete="organization"
                value={values.company}
                onChange={change("company")}
                maxLength={limits.company}
                placeholder="e.g. Freelance"
                invalid={!!shown.company}
                describedBy="company-message"
                hintId="company-limit"
              />
              <LimitNote id="company-limit" max={limits.company} />
            </Field>
            <Field id="location" label="Location" aside={gh("location")} message={shown.location} announce={false}>
              <TextField
                id="location"
                name="location"
                value={values.location}
                onChange={change("location")}
                maxLength={limits.location}
                placeholder="e.g. Tashkent, Uzbekistan"
                invalid={!!shown.location}
                describedBy="location-message"
                hintId="location-limit"
              />
              <LimitNote id="location-limit" max={limits.location} />
            </Field>
            <Field
              id="email"
              label="Public email"
              aside={gh("email")}
              message={shown.email}
              hint="Shown on your profile. The email you log in with stays private."
              announce={false}
            >
              <TextField
                id="email"
                name="public_email"
                type="email"
                autoComplete="off"
                value={values.email}
                onChange={change("email")}
                maxLength={limits.public_email}
                placeholder="e.g. you@example.com"
                invalid={!!shown.email}
                describedBy="email-message"
                hintId="email-hint"
              />
            </Field>
          </Section>
        </div>
      </div>

      {/* The message above the button, as on the sign-up and login forms: beside it, a phone's width
          squeezes the button and wraps its label. On a phone the pair is a bar fixed to the bottom of the
          screen, so Save is always in reach and the message (inside the bar) stays visible. */}
      <div className="mt-[24px] flex flex-col items-start gap-[12px] max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-20 max-sm:m-0 max-sm:items-stretch max-sm:bg-card max-sm:px-[16px] max-sm:pt-[12px] max-sm:pb-[calc(12px+env(safe-area-inset-bottom))] max-sm:shadow-[0_-1px_0_var(--color-line)]">
        <FormAlert key={attempt} message={alert} />
        <SubmitButton pending={pending} label="Save changes" pendingLabel={uploaded === null ? "Saving..." : `Uploading photo ${Math.round(uploaded * 100)}%`} className="w-auto px-[24px] max-sm:w-full" />
      </div>
    </form>
  );
}
