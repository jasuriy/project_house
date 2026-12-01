"use client";

import { Upload } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/account/avatar";
import type { Catalog } from "@/lib/api";
import { ImageTooLargeError, redrawImage } from "@/lib/upload";

// The "Photo and banner" card's two fields on Edit profile (author details Part D, design:
// docs/design/profile-details/edit.html). Picking, dropping or removing an image only changes the
// form; nothing is sent until Save (the form does the upload).

export const IMAGE_IDS = ["photo", "banner"] as const;
export type ImageId = (typeof IMAGE_IDS)[number];
/** The upload kind (and catalog rule) of each image. */
export const IMAGE_KIND = { photo: "avatar", banner: "banner" } as const;
export type ImageKind = (typeof IMAGE_KIND)[ImageId];
export type ImageRules = Pick<Catalog["upload_rules"], ImageKind>;
/** A message under an image field; `announce`: read it out as it appears (focus does not move there). */
export type ImageNote = { text: string; announce: boolean };

const MB = 1024 * 1024;
const NOT_READABLE = "This file could not be read as an image.";
const TOO_MANY_PIXELS = "This image is too large. Choose one under 100 megapixels.";
/** The box each kind of image is drawn into before upload (never enlarged): a photo shows at 24 to 96 px. */
const IMAGE_FIT = {
  avatar: { maxWidth: 1024, maxHeight: 1024 },
  banner: { maxWidth: 3600, maxHeight: Infinity },
} as const;
const tooBig = (size: number, max: number) => `This image is ${Math.ceil(size / MB)} MB. Choose one up to ${max / MB} MB.`;

/**
 * Checks a picked file against the catalog's rules, then draws it again, smaller, to remove its
 * metadata. The first size message names the person's own file; the redrawn copy is the one that
 * gets uploaded, so it is checked too, and only a copy still over the limit after every quality
 * step is named by its own size.
 */
export async function prepareImage(
  file: File,
  kind: ImageKind,
  imageRules: ImageRules,
): Promise<{ blob: Blob } | { error: string }> {
  const rules = imageRules[kind];
  if (!rules.content_types.includes(file.type)) return { error: "Choose a JPG, PNG or WebP image." };
  if (file.size > rules.max_bytes) return { error: tooBig(file.size, rules.max_bytes) };
  let blob: Blob;
  try {
    blob = await redrawImage(file, { maxBytes: rules.max_bytes, ...IMAGE_FIT[kind] });
  } catch (error) {
    return { error: error instanceof ImageTooLargeError ? TOO_MANY_PIXELS : NOT_READABLE };
  }
  if (!rules.content_types.includes(blob.type)) return { error: NOT_READABLE };
  if (blob.size > rules.max_bytes) return { error: tooBig(blob.size, rules.max_bytes) };
  return { blob };
}

/** What the person did to one image since the page loaded. `key`: the temporary key once uploaded. */
export type ImageChange = { type: "remove" } | { type: "new"; blob: Blob; preview: string; key: string | null };

/**
 * One image's pending change. `saved` is the picture the server has now. The browser's copy of a
 * picked file is shown from an object URL, revoked when it is replaced and when the form goes.
 */
export function useImageChange(saved: string | null) {
  const [change, setChange] = useState<ImageChange | null>(null);
  const latest = useRef<ImageChange | null>(null); // the change an async pick must not read stale
  const revoke = (old: ImageChange | null, next: ImageChange | null) => {
    if (old?.type === "new" && !(next?.type === "new" && next.preview === old.preview)) URL.revokeObjectURL(old.preview);
  };
  const put = (next: ImageChange | null) => {
    revoke(latest.current, next);
    latest.current = next;
    setChange(next);
  };
  useEffect(() => () => revoke(latest.current, null), []);

  return {
    change,
    /** The picture to draw: the picked file, nothing after Remove, else the saved one. */
    src: change ? (change.type === "new" ? change.preview : null) : saved,
    /** The change as it is now (the `change` of a render may be older than an awaited pick). */
    current: () => latest.current,
    pick: (blob: Blob) => put({ type: "new", blob, preview: URL.createObjectURL(blob), key: null }),
    // Nothing to remove when the server has no picture: dropping the pick is enough.
    remove: () => put(saved ? { type: "remove" } : null),
    /** Remembers the temporary key a picked file was uploaded under (null: upload it again). */
    setKey: (key: string | null) => {
      if (latest.current?.type === "new") put({ ...latest.current, key });
    },
  };
}

const focusRing =
  "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary";
// While the form is saving the buttons stay in the tab order (aria-disabled, as Save does) and look off.
const off = "aria-disabled:cursor-default aria-disabled:opacity-70";
// The GitHub button's look at 40px / 13px, and the plain "Remove" beside it (not drawn as a delete).
// `tap relative`: on a phone the touch area grows to 44px; the drawing stays 40px.
const quietButton = `tap relative inline-flex h-[40px] items-center gap-[8px] whitespace-nowrap rounded-[8px] border border-[#d3d1e0] bg-card px-[14px] text-[13px] font-semibold text-ink transition-colors hover:border-[#a9a7c0] hover:bg-page aria-disabled:hover:border-[#d3d1e0] aria-disabled:hover:bg-card ${off} ${focusRing}`;
const textButton = `tap relative inline-flex h-[40px] items-center rounded-[8px] px-[10px] text-[13px] font-semibold text-muted transition-colors hover:bg-page hover:text-ink aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted ${off} ${focusRing}`;

type FieldProps = {
  accept: string;
  /** The form is saving: the buttons and the drop frame do nothing. */
  disabled: boolean;
  message: ImageNote | null;
  onFile: (file: File) => void;
  onRemove: () => void;
};

/**
 * The hint under a field, or the message that replaces it. The message's live region is always in
 * the page, empty (out of the layout, but not hidden from a screen reader), so the text added to it
 * is announced.
 */
function Note({ id, hint, message, className = "" }: { id: ImageId; hint: string; message: ImageNote | null; className?: string }) {
  return (
    <>
      {!message && (
        <p id={`${id}-hint`} className={`text-cap text-muted ${className}`}>
          {hint}
        </p>
      )}
      <p
        id={`${id}-message`}
        role="status"
        aria-live={message && !message.announce ? "off" : "polite"}
        className={message ? `text-cap text-danger ${className}` : "sr-only"}
      >
        {message?.text}
      </p>
    </>
  );
}

/** The hidden file box a button opens (as the upload page's video slot does). */
function FileInput({ inputRef, accept, onFile }: { inputRef: RefObject<HTMLInputElement | null>; accept: string; onFile: (file: File) => void }) {
  return (
    <input
      ref={inputRef}
      type="file"
      tabIndex={-1}
      aria-hidden="true"
      accept={accept}
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = ""; // the same file can be chosen again
        if (file) onFile(file);
      }}
    />
  );
}

/** A label above the control, as the form kit's fields have (the control is not one input, so a group). */
function Group({ id, label, children }: { id: ImageId; label: string; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex min-w-0 flex-col gap-[6px]">
      <span id={`${id}-label`} className="flex min-h-[20px] items-center text-cap font-medium text-ink">
        {label}
      </span>
      {children}
    </div>
  );
}

const describedBy = (id: ImageId, message: ImageNote | null) => `${id}-${message ? "message" : "hint"}`;
const UploadIcon = () => <Upload size={16} strokeWidth={2} aria-hidden="true" />;

/** The 72px photo (or the letter), Change / Upload photo, and Remove while there is a photo. */
export function PhotoField({ name, src, accept, disabled, message, onFile, onRemove }: FieldProps & { name: string; src: string | null }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Group id="photo" label="Photo">
      <FileInput inputRef={inputRef} accept={accept} onFile={onFile} />
      <div className="flex items-center gap-[16px] max-sm:gap-[12px]">
        {/* The ring is drawn 4px outside the photo; the margin keeps it inside the card. */}
        <Avatar name={name} src={src} size={72} className="m-[4px] shadow-[0_0_0_2px_var(--color-card),0_0_0_4px_#cfcbf6]" />
        <div className="min-w-0">
          {/* One line on a phone (343px holds both buttons). */}
          <div className="flex flex-wrap items-center gap-[8px] max-sm:flex-nowrap">
            <button
              type="button"
              id="photo"
              onClick={() => !disabled && inputRef.current?.click()}
              aria-disabled={disabled || undefined}
              aria-describedby={describedBy("photo", message)}
              className={quietButton}
            >
              <UploadIcon />
              {src ? "Change photo" : "Upload photo"}
            </button>
            {src && (
              <button type="button" aria-label="Remove photo" onClick={onRemove} aria-disabled={disabled || undefined} className={textButton}>
                Remove
              </button>
            )}
          </div>
          <Note id="photo" hint="JPG, PNG or WebP, up to 5 MB. A square photo works best." message={message} className="mt-[6px]" />
        </div>
      </div>
    </Group>
  );
}

/** The 4:1 banner, Change banner and Remove; with none, the dashed frame is the upload button (click, Enter, or drop). */
export function BannerField({ src, accept, disabled, message, onFile, onRemove }: FieldProps & { src: string | null }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const choose = () => !disabled && inputRef.current?.click();
  return (
    <Group id="banner" label="Banner">
      <FileInput inputRef={inputRef} accept={accept} onFile={onFile} />
      {src ? (
        <>
          <div className="aspect-[4/1] w-full overflow-hidden rounded-[16px] bg-chip">
            {/* A plain img: a saved banner is a signed link to another host; a picked one is an object URL. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="Your banner" className="block h-full w-full object-cover" />
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <button
              type="button"
              id="banner"
              onClick={choose}
              aria-disabled={disabled || undefined}
              aria-describedby={describedBy("banner", message)}
              className={quietButton}
            >
              <UploadIcon />
              Change banner
            </button>
            <button type="button" aria-label="Remove banner" onClick={onRemove} aria-disabled={disabled || undefined} className={textButton}>
              Remove
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          id="banner"
          onClick={choose}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(!disabled);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files[0];
            if (file && !disabled) onFile(file);
          }}
          aria-disabled={disabled || undefined}
          aria-describedby={describedBy("banner", message)}
          className={`flex min-h-[72px] w-full cursor-pointer items-center justify-center gap-[8px] rounded-[16px] border border-dashed px-[16px] py-[12px] text-cap font-semibold text-primary-strong transition-colors hover:border-primary hover:bg-badge aria-disabled:hover:border-[#a9a7c0] aria-disabled:hover:bg-transparent ${off} ${focusRing} ${
            dragging ? "border-primary bg-badge" : "border-[#a9a7c0]"
          }`}
        >
          <UploadIcon />
          Upload a banner, or drop an image here
        </button>
      )}
      <Note id="banner" hint="JPG, PNG or WebP, up to 10 MB. Best at 3200 x 800. Keep text away from the bottom-left (photo) and top-left (Back)." message={message} />
    </Group>
  );
}
