"use client";

import { CloudUpload, ImageIcon, LoaderCircle, TriangleAlert } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { ApiError, type Catalog, api } from "@/lib/api";
import { formatSize, putWithProgress, readVideo } from "@/lib/upload";
import type { ProjectFormState } from "@/lib/use-project-form";
import { GitHubChip } from "@/components/ui/fill-chips";
import { FormSection } from "@/components/ui/form";

const megabytes = (bytes: number) => formatSize(bytes).replace(".0", "");

type Job = { fileName: string; size: number; phase: "preparing" | "uploading" | "finishing"; progress: number };

// One box for the empty slot, the progress and the picked video, so choosing a video never changes the
// page height. From the desktop width it takes the height the column has left (at least 200px, at most
// 16:9 of its width: 100cqw is the card's content width, see the card's container-type below); on
// narrower screens it is 16:9.
const frame = "relative aspect-video w-full overflow-hidden rounded-[12px] desk:aspect-auto desk:min-h-[200px] desk:flex-1 desk:max-h-[calc(100cqw*9/16)]";

/**
 * The demo (a video or an image) in the project page's demo frame: a dashed slot while empty, progress
 * while uploading, then the person's own file (a video with the browser's controls). The file goes from the
 * browser straight to R2's temporary folder; the server only signs the link. Nothing is saved
 * until Render.
 */
export function VideoSlot({ state, catalog, error: requiredError }: { state: ProjectFormState; catalog: Catalog; error: string | null }) {
  const { video } = state;
  const { video: videoRules, image: imageRules } = catalog.upload_rules;
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // False once the page is left: an upload that finishes later must not fill the emptied form.
  const visibleRef = useRef(true);

  useLayoutEffect(() => {
    visibleRef.current = true;
    return () => {
      visibleRef.current = false;
      setJob(null);
      setError(null);
    };
  }, []);

  async function upload(file: File) {
    setError(null);
    const isImage = imageRules.content_types.includes(file.type);
    const rules = isImage ? imageRules : videoRules;
    if (!isImage && !videoRules.content_types.includes(file.type)) return setError("Use an MP4 or WebM video, or a JPEG, PNG, WebP or GIF image.");
    if (file.size > rules.max_bytes) return setError(`The ${isImage ? "image" : "video"} must be at most ${megabytes(rules.max_bytes)}.`);

    setJob({ fileName: file.name, size: file.size, phase: "preparing", progress: 0 });
    state.setUploading(true);
    try {
      const { duration, poster } = isImage ? { duration: null, poster: null } : await readVideo(file);
      // 1. ask for a signed link, 2. upload straight to R2
      const ticket = await api.uploadUrl(isImage ? "image" : "video", { content_type: file.type, size: file.size });
      setJob((j) => j && { ...j, phase: "uploading" });
      await putWithProgress(ticket.upload_url, file, ticket.headers, (p) => setJob((j) => j && { ...j, progress: p }));
      setJob((j) => j && { ...j, phase: "finishing", progress: 1 });
      // The video counts as uploaded only after its first frame is done (or failed), so Render
      // never runs between the two and saves the project without its still image.
      const posterKey = poster ? await uploadPoster(poster) : null;
      if (!visibleRef.current) return;
      state.setVideo({
        kind: isImage ? "image" : "video",
        key: ticket.key,
        posterKey,
        fileName: file.name,
        size: file.size,
        duration,
        previewUrl: URL.createObjectURL(file),
        posterPreviewUrl: poster && posterKey ? URL.createObjectURL(poster) : null,
      });
    } catch (e) {
      if (visibleRef.current) setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Upload failed");
    } finally {
      state.setUploading(false);
      if (visibleRef.current) setJob(null);
    }
  }

  // The first frame is a nice-to-have: if it fails, the video is kept without it.
  async function uploadPoster(poster: Blob): Promise<string | null> {
    try {
      const ticket = await api.uploadUrl("poster", { content_type: "image/jpeg", size: poster.size });
      await putWithProgress(ticket.upload_url, poster, ticket.headers, () => undefined);
      return ticket.key;
    } catch {
      return null;
    }
  }

  const choose = () => inputRef.current?.click();
  const shownError = error ?? (video ? null : requiredError);

  const missing = !!requiredError && !video && !error;
  return (
    <FormSection
      id="video-title"
      icon={ImageIcon}
      title="Demo"
      className="desk:flex-1 [container-type:inline-size]"
      aside={
        missing ? (
          <span id="video-error" className="inline-flex items-center gap-[4px] text-cap text-danger">
            <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
            Missing
          </span>
        ) : state.demoFromGitHub ? (
          <GitHubChip />
        ) : null
      }
    >
      <input
        ref={inputRef}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept={[...videoRules.content_types, ...imageRules.content_types].join(",")}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file);
        }}
      />

      {job ? (
        <Progress job={job} />
      ) : video ? (
        <div className={`${frame} border border-line bg-video-dark`}>
          {/* The person's own file from memory (an object URL): nothing is downloaded. A GIF plays in the img. */}
          {video.kind === "youtube" ? (
            <>
              {/* YouTube's still is 4:3 with black bars above and below its 16:9 picture: that picture fills the slot's height (the slot is never narrower than 16:9), the bars fall outside the clip. */}
              <div className="absolute inset-y-0 left-1/2 aspect-video -translate-x-1/2 overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={video.previewUrl} alt="Demo preview from YouTube" className="absolute left-0 top-1/2 w-full -translate-y-1/2" />
              </div>
              <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 inline-flex h-[56px] w-[56px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[rgba(0,0,0,.62)]">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
                  <path d="M8 5.5v13l11-6.5z" />
                </svg>
              </span>
            </>
          ) : video.kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={video.previewUrl} alt="Demo image preview" className="absolute inset-0 h-full w-full object-contain" />
          ) : (
            <video
              src={video.previewUrl}
              poster={video.posterPreviewUrl ?? undefined}
              preload="metadata"
              playsInline
              controls
              onEnded={(e) => e.currentTarget.load()}
              className="absolute inset-0 h-full w-full object-contain"
              aria-label="Demo video preview"
            />
          )}
          <button
            type="button"
            onClick={choose}
            className="tap absolute right-[12px] top-[12px] inline-flex h-[36px] items-center rounded-[10px] border border-line bg-card px-[12px] text-[13px] font-semibold text-ink outline-none hover:bg-page focus-visible:shadow-halo-strong"
          >
            Replace
          </button>
        </div>
      ) : (
        <button
          type="button"
          id="video"
          onClick={choose}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files[0];
            if (file) void upload(file);
          }}
          aria-describedby={error ? "video-message" : missing ? "video-error" : undefined}
          className={`${frame} flex flex-col items-center justify-center gap-[8px] px-[16px] max-desk:aspect-auto max-desk:py-[24px] min-h-[240px]! border-2 border-dashed text-center outline-none transition-colors focus-visible:shadow-halo ${
            dragging
              ? "border-primary bg-badge/40"
              : shownError
                ? "border-danger bg-card"
                : "border-dash bg-card hover:border-primary hover:bg-page"
          }`}
        >
          <span aria-hidden="true" className="mb-[6px] inline-flex h-[64px] w-[64px] shrink-0 items-center justify-center rounded-full bg-mist text-primary">
            <CloudUpload size={28} strokeWidth={2} />
          </span>
          <span className="text-h font-semibold text-ink">Select a video or an image</span>
          <span className="flex flex-col text-cap leading-[20px] text-muted">
            <span>Video: MP4 or WebM, up to {megabytes(videoRules.max_bytes)}</span>
            <span>Image: JPEG, PNG, WebP or GIF, up to {megabytes(imageRules.max_bytes)}</span>
          </span>
          <span aria-hidden="true" className="mt-[10px] inline-flex h-[40px] shrink-0 items-center rounded-[10px] bg-card px-[16px] text-[13px] font-semibold text-primary-ink shadow-[inset_0_0_0_1px_var(--color-primary)]">
            Choose file
          </span>
        </button>
      )}
      {error && (
        <p id="video-message" role="status" className="text-cap text-danger">
          {error}
        </p>
      )}
    </FormSection>
  );
}

function Progress({ job }: { job: Job }) {
  const percent = Math.round(job.progress * 100);
  const label = job.phase === "preparing" ? "Preparing..." : job.phase === "finishing" ? "Finishing..." : `Uploading ${percent}%`;
  return (
    <div className={`${frame} flex flex-col items-center justify-center gap-[12px] border border-line bg-card px-[15%]`}>
      <p className="flex w-full items-center gap-[10px]">
        <LoaderCircle size={18} className="shrink-0 animate-spin text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">{job.fileName}</span>
        <span className="text-cap text-muted">{formatSize(job.size)}</span>
      </p>
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Upload progress"
        className="h-[6px] w-full overflow-hidden rounded-full bg-track"
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <span className="self-start text-cap text-muted">{label}</span>
    </div>
  );
}
