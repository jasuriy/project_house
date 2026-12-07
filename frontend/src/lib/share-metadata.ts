import type { Metadata } from "next";

/**
 * A page's title and description, plus the link preview built from them (og and twitter tags), so a
 * link pasted into Telegram or LinkedIn shows a card. `large`: a wide image shown full width (a video
 * frame, a photo); otherwise a small square beside the text (a profile photo). A relative image path
 * is made absolute by Next (the production address on Vercel).
 */
export function shareMetadata(title: string, description?: string, image?: { url: string; large: boolean }): Metadata {
  const images = image ? [image.url] : undefined;
  return {
    title,
    description,
    openGraph: { title, description, siteName: "Prostagram", type: "website", images },
    twitter: { card: image?.large ? "summary_large_image" : "summary", title, description, images },
  };
}
