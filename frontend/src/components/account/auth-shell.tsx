import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/project/sections";

// The frame of the sign-up and login pages: the logo-only header, then one centred column (400px,
// 464px on wide screens where the card padding grows) with the title on the page background and the
// form in a card under it. Narrow on purpose: the form is the only thing on these pages (Bek,
// 2026-11-27).
// Phone (below 640px, design B, Bek 2026-12-06): a photo under the header carries the title, and the
// column becomes a white sheet that overlaps the photo's bottom by 24px.

export function AuthShell({ title, line, photo, children }: { title: string; line?: string; photo: StaticImageData; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="flex justify-center px-[16px] py-[64px] sm:px-[48px] max-sm:block max-sm:min-h-[calc(100dvh-52px)] max-sm:bg-card max-sm:p-0">
        {/* Phone only. Hidden (display: none) on wider screens, so the lazy image is never fetched there. */}
        <div className="relative h-[210px] overflow-hidden sm:hidden">
          <Image src={photo} alt="" fill sizes="100vw" className="object-cover" />
          <div className="absolute inset-0 bg-linear-to-t from-ink/90 via-ink/60 via-60% to-ink/20" />
        </div>
        <div className="flex w-full max-w-[400px] flex-col wide:max-w-[464px] max-sm:relative max-sm:-mt-[24px] max-sm:max-w-none max-sm:rounded-t-[24px] max-sm:bg-card max-sm:px-[16px] max-sm:py-[24px]">
          {/* Phone: lifted onto the photo, its bottom 20px above the sheet. */}
          <div className="max-sm:absolute max-sm:inset-x-[16px] max-sm:bottom-[calc(100%+20px)]">
            <h1 className="text-title font-bold tracking-[-0.02em] max-sm:text-door max-sm:font-medium max-sm:text-on-band">{title}</h1>
            {line && <p className="mt-[6px] text-body text-sage sm:hidden">{line}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

/** "Already have an account? Log in" under the title, keeping where to go afterwards. Phone: under the form, centred. */
export function SwitchLine({ question, href, label }: { question: string; href: string; label: string }) {
  return (
    <p className="mt-[8px] text-body text-muted max-sm:order-last max-sm:mt-[20px] max-sm:text-center">
      {question}{" "}
      <Link
        href={href}
        className="tap relative font-medium text-primary-strong underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
      >
        {label}
      </Link>
    </p>
  );
}
