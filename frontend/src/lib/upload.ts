// Browser-side helpers for the demo video: read it locally, then upload it straight to R2.

const POSTER_MAX_WIDTH = 1280;
const READ_TIMEOUT_MS = 10_000;
const REDRAW_QUALITIES = [0.92, 0.85, 0.75]; // JPEG and WebP, tried in turn; PNG ignores them
const MAX_PIXELS = 100_000_000;

/** Reads a chosen video file in the browser: its length and a JPEG of its first frame. */
export function readVideo(file: File): Promise<{ duration: number | null; poster: Blob | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.src = url;

    let done = false;
    const finish = (poster: Blob | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      // Some WebM files report an infinite length; send "unknown" instead.
      const duration = Number.isFinite(video.duration) ? video.duration : null;
      resolve({ duration, poster });
    };

    // If the browser cannot decode the file, upload it anyway, without a first frame.
    const timer = setTimeout(() => finish(null), READ_TIMEOUT_MS);
    video.onerror = () => finish(null);
    video.onloadeddata = () => {
      video.currentTime = Math.min(0.1, video.duration || 0); // a frame just after the start
    };
    video.onseeked = () => {
      const scale = Math.min(1, POSTER_MAX_WIDTH / video.videoWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => finish(blob), "image/jpeg", 0.85);
    };
  });
}

/** The picture has more pixels than the browser can be asked to draw (see MAX_PIXELS). */
export class ImageTooLargeError extends Error {}

/** The picture's size in pixels, as the browser shows it (the EXIF rotation applied). */
function readImageSize(file: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image();
    image.onload = () =>
      image.naturalWidth && image.naturalHeight
        ? resolve({ width: image.naturalWidth, height: image.naturalHeight })
        : reject(new Error("The image has no size"));
    image.onerror = () => reject(new Error("The file could not be decoded"));
    image.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/** The picture at `width` x `height`: decoded at that size when the browser can, else at full size (drawn smaller later). */
async function readBitmap(file: Blob, width: number, height: number, from: { width: number; height: number }) {
  if (width !== from.width || height !== from.height) {
    try {
      const bitmap = await createImageBitmap(file, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
      if (bitmap.width === width && bitmap.height === height) return bitmap;
      bitmap.close(); // a browser that resized before the rotation: draw the full bitmap instead
    } catch {
      // resize options not supported: fall through
    }
  }
  return createImageBitmap(file);
}

/**
 * Draws a picked image again, no larger than the box (never enlarged), and returns the new copy in
 * the same type, so the file that goes to R2 carries none of the original's metadata (where a phone
 * photo was taken, the camera). The browser applies the EXIF rotation when it decodes, so the copy
 * is upright. JPEG and WebP are encoded at a lower quality, step by step, until the copy fits
 * `maxBytes`; the last copy is returned even if it is still too big. Throws ImageTooLargeError above
 * MAX_PIXELS, and another Error when the file cannot be decoded. The copy's type can differ from
 * the file's when the browser cannot encode that type (Safari does not encode WebP and answers
 * PNG): read it from `blob.type`.
 */
export async function redrawImage(
  file: Blob,
  { maxBytes, maxWidth, maxHeight }: { maxBytes: number; maxWidth: number; maxHeight: number },
): Promise<Blob> {
  const size = await readImageSize(file);
  if (size.width * size.height > MAX_PIXELS) throw new ImageTooLargeError();
  const scale = Math.min(1, maxWidth / size.width, maxHeight / size.height);
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));

  const bitmap = await readBitmap(file, width, height, size);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No canvas");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    let blob: Blob | null = null;
    for (const quality of REDRAW_QUALITIES) {
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type, quality));
      if (!blob) throw new Error("The image could not be encoded");
      if (blob.size <= maxBytes || (blob.type !== "image/jpeg" && blob.type !== "image/webp")) break;
    }
    return blob as Blob;
  } finally {
    bitmap.close();
  }
}

/** R2 answered the upload with an error status (an expired link, a refusal), unlike a network failure. */
export class UploadRefusedError extends Error {
  constructor(readonly status: number) {
    super(`Upload failed (${status})`);
  }
}

/**
 * Uploads a file to a presigned R2 link. XMLHttpRequest instead of fetch, because only XHR
 * reports upload progress.
 */
export function putWithProgress(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadRefusedError(xhr.status));
    xhr.onerror = () => reject(new Error("Upload failed (network)"));
    xhr.send(body);
  });
}

export function formatSize(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
