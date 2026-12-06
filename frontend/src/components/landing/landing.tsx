import { Play, Plus } from "lucide-react";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { LogoMark } from "@/components/ui/icons";
import { fetchCatalog } from "@/lib/server-api";
import builder from "./img/builder.jpg";
import code from "./img/code.jpg";
import hidden from "./img/hidden.jpg";
import hiring from "./img/hiring.jpg";
import make from "./img/make.jpg";
import night from "./img/night.jpg";
import pair from "./img/pair.jpg";
import see from "./img/see.jpg";
import show from "./img/show.jpg";
import stage from "./img/stage.jpg";
import students from "./img/students.jpg";
import team from "./img/team.jpg";
import words from "./img/words.jpg";

// The landing page (Bek, 2026-12-06; approved design: docs/design/landing/landing-approved.html).
// Visitors who are not logged in see it at "/" (src/proxy.ts); the feed lives at "/?view=grid" for them.

const SIGN_UP = "/signup?next=%2Fnew";
const FEED = "/?view=grid";

const wrap = "mx-auto max-w-[1920px] px-[16px] sm:px-[48px]";
// The landing's own phone boundary is 800px (50rem), as in the approved design.
const sectionPad = "py-[72px] min-[50rem]:py-[112px] wide:py-[136px]";
const columnGap = "gap-x-[clamp(48px,8vw,160px)]";
const pill =
  "press inline-flex h-[56px] items-center justify-center whitespace-nowrap rounded-full px-[28px] text-[17px] font-semibold " +
  "outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid";
/** Yellow: the main action, only on forest. */
const pillAction = `${pill} bg-action text-primary-ink hover:bg-action-hover focus-visible:outline-action`;
const pillPrimary = `${pill} bg-primary text-on-band hover:bg-primary-strong focus-visible:outline-primary`;
const pillLine = `${pill} border border-on-band/45 text-on-band hover:bg-on-band/10 focus-visible:outline-action`;
const h3 = "font-semibold leading-[1.3] tracking-[-0.01em]";

/** A heading's second line in the quieter tone of its surface. */
function Second({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return <span className={`block ${dark ? "text-sage" : "text-seg-2"}`}>{children}</span>;
}

type Photo = { src: StaticImageData; alt: string; position: string };
const photo = ({ src, alt, position }: Photo, sizes: string, preload = false) => (
  <Image src={src} alt={alt} fill sizes={sizes} preload={preload} className="object-cover" style={{ objectPosition: position }} />
);

const REMARKS = [
  { text: "How did you make this?", place: "left-0 top-[58%] rotate-3" },
  { text: "This is impressive.", place: "right-[4%] top-[30%] -rotate-3 [animation-delay:90ms]" },
  { text: "Can we talk?", place: "right-0 top-[66%] rotate-2 [animation-delay:180ms]" },
];

const PATH = [
  { photo: { src: make, alt: "A developer writing code on a laptop and two monitors", position: "70% center" }, title: "You make something real", text: "A course project, a side project, the thing you couldn't stop working on." },
  { photo: { src: show, alt: "A developer showing an app on a large screen to an audience", position: "50% center" }, title: "You put it in the open", text: "Show it running, say which problem it solves, link the code. It gets its own address." },
  { photo: { src: see, alt: "Three people smiling around a laptop", position: "70% center" }, title: "People see what you can do", text: "Send the link to anyone. They see the work first, and the person who made it." },
];

const FOR_BUILDERS = [
  ["Make the first impression yourself", "Let people see it running. A working demo says more in a minute than a page of bullet points."],
  ["Show how you think", "The problem you noticed, the way you solved it, what came of it. That story is what people remember."],
  ["Take it wherever you go", "One link for your CV, your LinkedIn or a cold email. It opens for anyone, no account needed."],
];

const FOR_HIRING = [
  ["See it before you call", "Watch the demo first. Walk into the interview with real questions."],
  ["Understand the person behind it", "Why they built it, how they approached it, and what they got out of it."],
  ["Search by what they used", "Look up a technology and find the projects that list it."],
  ["Check the code", "New projects link their public GitHub repository, so your engineers can look inside."],
];

const BELIEFS = [
  { photo: { src: team, alt: "People working side by side at one table", position: "center" }, lines: ["Talent is everywhere.", "Attention isn't."] },
  { photo: { src: code, alt: "A laptop with code on the screen", position: "40% center" }, lines: ["Anyone can claim it.", "Builders can show it."] },
  { photo: { src: night, alt: "A desk with two screens of code at night", position: "center" }, lines: ["What you made at night", "counts too."] },
  { photo: { src: students, alt: "Four students looking at a project", position: "center 30%" }, lines: ["Good work doesn't ask", "for your job title."] },
];

const QUESTIONS = [
  ["Who is Prostagram for?", "Anyone who builds software: students, self-taught developers, people changing careers and experienced engineers. And anyone who wants to see what those people can do."],
  ["How is it different from GitHub or LinkedIn?", "GitHub keeps your code. LinkedIn keeps your history. Prostagram shows what you made and why it matters, in a form people can understand without reading code."],
  ["Does my project have to be finished?", "No. You can mark it as an idea, a prototype or a beta."],
  ["What do I need to share a project?", "A short demo video, a public GitHub repository, and your own words about the problem and the result."],
  ["Do people need an account to see my work?", "No. Anyone with the link can open it."],
];

export function Landing() {
  return (
    <div className="text-[17px] leading-[1.55] text-ink-2">
      <LandingHeader />
      <main>
        <Hero />
        <section className="relative overflow-hidden bg-band">
          {photo({ src: hidden, alt: "A developer with headphones thinking in front of a laptop", position: "0% 30%" }, "100vw")}
          <div aria-hidden="true" className="absolute inset-0 bg-linear-to-r from-transparent via-ink/30 to-ink/80 max-desk:bg-linear-to-t max-desk:from-ink/90 max-desk:via-transparent max-desk:to-transparent" />
          <div className={`${wrap} relative flex min-h-[clamp(440px,48vw,860px)] items-center justify-end max-desk:min-h-[520px] max-desk:items-end max-desk:justify-start max-desk:py-[40px]`}>
            <p className="text-hero font-medium text-on-band">
              Good work
              <br />
              shouldn&apos;t
              <br />
              stay hidden.
            </p>
          </div>
        </section>
        <WhatItIs />
        <ForBuilders />
        <ForHiring />
        <Beliefs />
        <section id="fields" className="bg-mist">
          <div className={`${wrap} ${sectionPad} grid justify-items-center gap-[40px] text-center`}>
            <h2 className="text-section font-medium text-balance text-ink">
              What are you<Second>curious about?</Second>
            </h2>
            {/* The only part read from the API: the rest of the page is ready before any request. */}
            <Suspense fallback={null}>
              <CategoryPills />
            </Suspense>
            <Link href={FEED} className={pillPrimary}>
              Browse all projects
            </Link>
          </div>
        </section>
        <Questions />
        <Closing />
      </main>
      <LandingFooter />
    </div>
  );
}

/** Every catalog category as a link to the feed, except Other (the catch-all, not a field to be curious about). */
async function CategoryPills() {
  const { categories } = await fetchCatalog();
  return (
    <ul className="flex max-w-[1400px] flex-wrap justify-center gap-[12px]">
      {categories
        .filter((c) => c.id !== "other")
        .map((c) => (
          <li key={c.id}>
            <Link
              href={`/?category=${c.id}`}
              className="press inline-flex min-h-[clamp(48px,4.4vw,72px)] items-center rounded-full border border-seg-2 px-[clamp(20px,2.2vw,36px)] text-[clamp(17px,1.6vw,28px)] font-medium tracking-[-0.01em] text-ink outline-none transition-colors hover:bg-band hover:text-on-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
            >
              {c.label}
            </Link>
          </li>
        ))}
    </ul>
  );
}

/** The site's band, but with section links and a quiet Sign up: the yellow is the hero's (one main action). */
function LandingHeader() {
  const link =
    "inline-flex h-[44px] items-center rounded-full px-[16px] text-[15px] outline-none transition-colors hover:bg-on-band/10 " +
    "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-action";
  return (
    <header data-band="landing" className="sticky top-0 z-20 bg-band text-on-band">
      <div className={`${wrap} grid min-h-[68px] grid-cols-[1fr_auto_1fr] items-center gap-[16px] max-lg:grid-cols-[1fr_auto]`}>
        <Link
          href="/"
          className="inline-flex h-[44px] items-center gap-[8px] justify-self-start text-[17px] font-bold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-action"
        >
          <LogoMark />
          Prostagram
        </Link>
        <nav aria-label="Sections" className="flex gap-[4px] max-lg:hidden">
          <a href="#builders" className={`${link} font-medium`}>For builders</a>
          <a href="#hiring" className={`${link} font-medium`}>For hiring</a>
          <a href="#fields" className={`${link} font-medium`}>Projects</a>
        </nav>
        <div className="flex items-center gap-[4px] justify-self-end">
          <Link href="/login" className={`${link} font-semibold max-sm:px-[12px]`}>
            Log in
          </Link>
          <Link
            href="/signup"
            className="press inline-flex h-[44px] items-center rounded-full bg-mist px-[20px] text-[15px] font-semibold text-primary-ink outline-none transition-colors hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-action"
          >
            Sign up
          </Link>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="bg-mist bg-[radial-gradient(60%_70%_at_12%_0%,var(--color-card),transparent_70%),radial-gradient(50%_60%_at_92%_8%,var(--color-sage),transparent_72%)]">
      <div className={`${wrap} pb-[40px] pt-[56px] max-desk:pb-[32px] max-desk:pt-[48px]`}>
        <div className="relative grid justify-items-center gap-[22px] text-center max-desk:gap-[20px]">
          <h1 className="text-hero font-medium text-balance text-ink">
            Be known for<Second>what you build.</Second>
          </h1>
          <p className="max-w-[46ch] text-lede">Prostagram is the place to show real projects, and to see the real ability behind them.</p>
          {REMARKS.map(({ text, place }) => (
            <span
              key={text}
              aria-hidden="true"
              className={`absolute flex h-[52px] items-center rounded-[26px_26px_26px_6px] bg-card px-[24px] text-[16px] font-medium text-ink shadow-popover motion-safe:animate-drift max-xl:hidden ${place}`}
            >
              {text}
            </span>
          ))}
        </div>
        <div className="mt-[44px] grid grid-cols-2 gap-[20px] max-desk:mt-[40px] max-desk:grid-cols-1 max-desk:gap-[16px]">
          <Door
            dark
            preload
            who="For builders"
            title={["Let your work", "speak first."]}
            text="You learned it, built it and made it work. Now let people meet the thing you made before they meet your CV."
            action={{ href: SIGN_UP, label: "Share your work" }}
            image={{ src: builder, alt: "A developer working at a laptop", position: "86% center" }}
          />
          <Door
            who="For hiring"
            title={["See talent", "for yourself."]}
            text={`Anyone can write "experienced". Here you can watch what a person made, learn how they think, and decide with your own eyes.`}
            action={{ href: FEED, label: "See the work" }}
            image={{ src: hiring, alt: "Three people looking at software on a laptop together", position: "72% center" }}
          />
        </div>
      </div>
    </section>
  );
}

/** One of the hero's two cards: words on the left, a photo filling the right side (below on narrow screens). */
function Door({ dark = false, preload = false, who, title, text, action, image }: {
  dark?: boolean;
  /** The first card's photo is the likely largest image on a desktop screen: load it first. */
  preload?: boolean;
  who: string;
  title: [string, string];
  text: string;
  action: { href: string; label: string };
  image: Photo;
}) {
  return (
    <article
      className={`relative flex min-h-[432px] flex-col overflow-hidden rounded-[32px] px-[48px] py-[40px] max-desk:min-h-0 max-desk:rounded-[28px] max-desk:p-[28px] ${
        dark
          ? "bg-band bg-[radial-gradient(90%_90%_at_100%_0%,var(--color-primary-strong),transparent_60%)] text-sage"
          : "bg-sage bg-[radial-gradient(90%_90%_at_100%_0%,var(--color-mist),transparent_62%)]"
      }`}
    >
      <div className="flex w-[52%] flex-1 flex-col items-start gap-[18px] max-desk:w-full">
        <p className={`font-semibold ${dark ? "text-on-band" : "text-ink"}`}>{who}</p>
        <h2 className={`text-door font-medium ${dark ? "text-on-band" : "text-ink"}`}>
          {title[0]}
          <Second dark={dark}>{title[1]}</Second>
        </h2>
        <p className="max-w-[56ch]">{text}</p>
        <Link href={action.href} className={`${dark ? pillAction : pillPrimary} mt-auto max-desk:mt-[4px]`}>
          {action.label}
        </Link>
      </div>
      <div className="relative desk:absolute desk:inset-y-0 desk:right-0 desk:w-[42%] max-desk:-mx-[28px] max-desk:-mb-[28px] max-desk:mt-[26px] max-desk:aspect-[16/10]">
        {photo(image, "(min-width: 1100px) 21vw, 100vw", preload)}
      </div>
    </article>
  );
}

function WhatItIs() {
  return (
    <section className="bg-mist">
      <div className={`${wrap} ${sectionPad} grid gap-[56px]`}>
        <div className={`grid items-end gap-y-[24px] desk:grid-cols-2 ${columnGap}`}>
          <h2 className="text-section font-medium text-balance text-ink">
            Out of the folder,<Second>into the open.</Second>
          </h2>
          <p className="max-w-[52ch] text-lede">
            Prostagram is a public home for projects. You show what you made, tell the story behind it and share it with anyone. People who hire, and other builders, can see the work and meet the person who made it.
          </p>
        </div>
        <ol className="grid gap-x-[20px] gap-y-[40px] lg:grid-cols-3">
          {PATH.map((step) => (
            <li key={step.title} className="grid content-start gap-[8px]">
              <div className="relative mb-[16px] aspect-square overflow-hidden rounded-[32px] max-lg:aspect-[5/4] max-lg:rounded-[28px]">
                {photo(step.photo, "(min-width: 1024px) 33vw, 100vw")}
              </div>
              <h3 className={`${h3} text-[24px] text-ink`}>{step.title}</h3>
              <p className="max-w-[40ch]">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function ForBuilders() {
  return (
    <section id="builders" className="bg-band text-sage">
      <div className={`${wrap} ${sectionPad} grid gap-y-[56px] desk:grid-cols-2 ${columnGap}`}>
        <div className="grid content-start justify-items-start gap-[28px]">
          <h2 className="text-section font-medium text-balance text-on-band">
            Your work is<Second dark>your name.</Second>
          </h2>
          <p className="max-w-[40ch] text-lede">You don&apos;t need a famous school or a big company behind you. You need one thing you made, shown well.</p>
          <Link href={SIGN_UP} className={pillAction}>
            Share your work
          </Link>
          <div className="relative mt-[12px] aspect-[16/10] w-full overflow-hidden rounded-[28px]">
            {photo({ src: pair, alt: "Two developers looking at code on a screen", position: "center 30%" }, "(min-width: 1100px) 50vw, 100vw")}
          </div>
        </div>
        <ul className="self-center">
          {FOR_BUILDERS.map(([title, text]) => (
            <li key={title} className="grid gap-[8px] border-t border-on-band/20 py-[32px] first:border-t-0 first:pt-[8px] last:pb-0">
              <h3 className={`${h3} text-[24px] text-on-band`}>{title}</h3>
              <p className="max-w-[48ch]">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ForHiring() {
  return (
    <section id="hiring" className="bg-mist">
      <div className={`${wrap} ${sectionPad} grid gap-y-[56px] desk:grid-cols-2 ${columnGap}`}>
        <div className="grid content-start justify-items-start gap-[28px] self-center">
          <h2 className="text-section font-medium text-balance text-ink">
            Read less.<Second>See more.</Second>
          </h2>
          <p className="max-w-[40ch] text-lede">A hundred CVs can sound the same. The work behind them never does.</p>
          <Link href={FEED} className={pillPrimary}>
            See the work
          </Link>
        </div>
        <div className="relative flex min-h-[clamp(380px,36vw,680px)] items-end overflow-hidden rounded-[32px] bg-band max-desk:rounded-[28px]">
          {photo({ src: words, alt: "A robot in front of screens", position: "center" }, "(min-width: 1100px) 50vw, 100vw")}
          <div aria-hidden="true" className="absolute inset-0 bg-linear-20 from-ink/85 via-ink/35 to-ink/10" />
          <p
            aria-hidden="true"
            className="relative m-[clamp(24px,3vw,48px)] inline-flex items-center gap-[16px] rounded-full bg-card py-[10px] pl-[10px] pr-[32px] text-[clamp(18px,1.9vw,32px)] font-semibold tracking-[-0.02em] text-ink max-sm:gap-[12px] max-sm:pr-[20px] max-sm:text-[17px]"
          >
            <span className="grid aspect-square w-[clamp(44px,4vw,64px)] place-items-center rounded-full bg-band text-on-band">
              <Play size={22} fill="currentColor" strokeWidth={0} />
            </span>
            Here&apos;s what I made.
          </p>
        </div>
        <ul className={`grid sm:grid-cols-2 desk:col-span-2 ${columnGap}`}>
          {FOR_HIRING.map(([title, text]) => (
            <li key={title} className="grid content-start gap-[8px] border-t border-line py-[28px] max-sm:last:pb-0 sm:nth-[n+3]:pb-0">
              <h3 className={`${h3} text-[20px] text-ink`}>{title}</h3>
              <p className="max-w-[48ch]">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Beliefs() {
  return (
    <section className="bg-page">
      <div className={`${wrap} ${sectionPad}`}>
        <h2 className="mb-[56px] text-center text-section font-medium text-ink max-[50rem]:mb-[36px]">What we believe</h2>
        <ul className="grid grid-cols-12 gap-[20px] max-[50rem]:gap-[16px]">
          {BELIEFS.map(({ photo: image, lines }, i) => (
            <li
              key={lines[0]}
              // Wide, narrow / narrow, wide: the two rows do not line up, so the grid reads as a wall, not a table.
              className={`relative flex min-h-[clamp(320px,30vw,560px)] items-end overflow-hidden rounded-[32px] bg-band max-[50rem]:col-span-12 max-[50rem]:min-h-[300px] max-[50rem]:rounded-[28px] ${
                i === 0 || i === 3 ? "col-span-7" : "col-span-5"
              }`}
            >
              {photo(image, "(min-width: 800px) 58vw, 100vw")}
              <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-ink/90 via-ink/45 via-40% to-transparent to-75%" />
              <p className="relative p-[clamp(24px,2.6vw,44px)] text-[clamp(24px,2.4vw,42px)] font-medium leading-[1.12] tracking-[-0.025em] text-on-band">
                {lines[0]}
                <br />
                {lines[1]}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Questions() {
  return (
    <section className="bg-page">
      <div className={`${wrap} ${sectionPad} grid gap-y-[40px] desk:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] ${columnGap}`}>
        <h2 className="text-section font-medium text-ink">Good questions</h2>
        <div>
          {QUESTIONS.map(([question, answer], i) => (
            <details key={question} open={i === 0} className="group border-t border-seg-1 last:border-b">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-[24px] py-[24px] text-[20px] font-semibold tracking-[-0.01em] text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                {question}
                <Plus size={24} strokeWidth={2} aria-hidden="true" className="shrink-0 transition-transform duration-200 group-open:rotate-45" />
              </summary>
              <p className="max-w-[64ch] pb-[28px] pr-[48px]">{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="relative overflow-hidden bg-band text-sage">
      {/* Taller than the section and pinned to its top, so the audience sits below the buttons. */}
      <div className="absolute inset-x-0 top-0 h-[128%]">
        {photo({ src: stage, alt: "A full audience waiting in a dark hall", position: "center 0%" }, "100vw")}
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(0deg,var(--color-band),color-mix(in_srgb,var(--color-band)_35%,transparent)_26%,color-mix(in_srgb,var(--color-band)_70%,transparent)_60%,color-mix(in_srgb,var(--color-band)_60%,transparent))]"
      />
      <div className={`${wrap} relative grid justify-items-center gap-[28px] pb-[172px] pt-[80px] text-center min-[50rem]:pb-[268px] min-[50rem]:pt-[124px] wide:pb-[326px] wide:pt-[150px]`}>
        <h2 className="text-hero font-medium leading-none text-on-band">
          What will you<Second dark>be known for?</Second>
        </h2>
        <p className="text-lede">Start with one thing you made.</p>
        <div className="mt-[12px] flex flex-wrap justify-center gap-[12px]">
          <Link href={SIGN_UP} className={pillAction}>
            Share your work
          </Link>
          <Link href={FEED} className={pillLine}>
            See the work
          </Link>
        </div>
      </div>
    </section>
  );
}

function LandingFooter() {
  const link = "inline-flex min-h-[44px] items-center text-[15px] underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-action";
  return (
    <footer className="bg-band text-sage">
      <div className={`${wrap} pt-[40px]`}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-[96px] gap-y-[24px] border-t border-on-band/20 pb-[40px] pt-[40px] max-sm:grid-cols-2 max-sm:pt-[32px]">
          <div className="max-sm:col-span-2">
            <p className="text-[18px] font-bold text-on-band">Prostagram</p>
            <p className="mt-[8px] max-w-[40ch] text-[15px]">The place to be known for what you build.</p>
          </div>
          <nav aria-label="For builders">
            <h2 className="mb-[4px] text-[15px] font-semibold text-on-band">For builders</h2>
            <ul>
              <li><Link href="/signup" className={link}>Sign up</Link></li>
              <li><Link href="/login" className={link}>Log in</Link></li>
            </ul>
          </nav>
          <nav aria-label="For hiring">
            <h2 className="mb-[4px] text-[15px] font-semibold text-on-band">For hiring</h2>
            <ul>
              <li><Link href={FEED} className={link}>Browse all projects</Link></li>
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}
