"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FormAlert, SubmitButton, focusFirst, readFailure } from "@/components/account/auth-forms";
import { card } from "@/components/page/parts";
import { rememberRename } from "@/components/project/back-link";
import { Field, TextAreaField, TextField } from "@/components/ui/form";
import { ApiError, type Catalog, type Me, type ProfileEdit, api } from "@/lib/api";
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

/** A section card: a title, then its fields (the Edit profile mockup's own card, no icon). On a phone it
 * runs edge to edge (the page's 16px side padding is taken back) with 16px inside. */
function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className={`${card} flex flex-col gap-[16px] p-pi max-sm:-mx-[16px] max-sm:rounded-none max-sm:border-x-0 max-sm:p-[16px]`}
    >
      <h2 id={id} className="min-h-[28px] text-h font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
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
  const pick = (id: ImageId) => (file: File) => {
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
      });
      if (!sending.current) document.getElementById(id)?.focus(); // Save is waiting: leave the focus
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
    });
    document.getElementById(id)?.focus();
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
      <div className="mt-[24px] grid grid-cols-1 items-start gap-gc max-sm:mt-[20px] max-sm:gap-gs min-[68.75rem]:grid-cols-2">
        {/* Two stacks, not one grid of rows: a short card would leave a hole under it until the
            taller card beside it ends. Below the desk breakpoint the stacks follow each other. */}
        <div className="flex min-w-0 flex-col gap-gc max-sm:gap-gs">
          <Section id="images-title" title="Photo">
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
            <Field id="name" label="Name" message={shown.name} announce={false}>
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
            <Field id="company" label="Company or work" message={shown.company} announce={false}>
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
            <Field id="location" label="Location" message={shown.location} announce={false}>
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
