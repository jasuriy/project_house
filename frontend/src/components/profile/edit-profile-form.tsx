"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FormAlert, SubmitButton, focusFirst, readFailure } from "@/components/account/auth-forms";
import { card } from "@/components/page/parts";
import { Field, TextAreaField, TextField } from "@/components/ui/form";
import { ApiError, type Catalog, type Me, type ProfileEdit, api } from "@/lib/api";

// The Edit profile form (author details Part B, design: docs/design/profile-details/edit.html, the
// #part-b states). Two cards side by side: About you | Details.
// - Changes wait for Save; there is no Cancel and no warning when leaving (Back is the way out).
// - Name is checked here when Save is pressed; every other answer comes from the server (one
//   message per field, the first failing one). The message sits under its field, which takes focus.
// - Save sends the whole form. On success the page goes to the profile with router.replace, so Back
//   does not return to a form holding the old values.

type Limits = Catalog["profile_limits"];
const FIELDS = ["name", "headline", "bio", "company", "location", "email"] as const;
type FieldId = (typeof FIELDS)[number];
type Values = Record<FieldId, string> & { open: boolean };
type Errors = Partial<Record<FieldId, string | null>>;

/** The form's box ids differ from the server's field names for these two. */
const FIELD_OF: Record<string, FieldId> = { display_name: "name", public_email: "email" };

const startValues = (me: Me): Values => ({
  name: me.display_name,
  headline: me.headline ?? "",
  bio: me.bio ?? "",
  company: me.company ?? "",
  location: me.location ?? "",
  email: me.public_email ?? "",
  open: me.open_to_work,
});

const toProfile = (v: Values): ProfileEdit => ({
  display_name: v.name.trim(),
  headline: v.headline,
  bio: v.bio,
  company: v.company,
  location: v.location,
  public_email: v.email,
  open_to_work: v.open,
});

/** A section card: a title, then its fields (the Edit profile mockup's own card, no icon). */
function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={`${card} flex flex-col gap-[16px] p-pi`}>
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

export function EditProfileForm({ me, limits }: { me: Me; limits: Limits }) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(() => startValues(me));
  const [shown, setShown] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const sending = useRef(false); // set at once; `pending` is only seen after the next render

  const checkName = (name: string) => (name.trim() ? null : "Enter your name.");

  const change = (field: FieldId) => (value: string) => {
    setValues({ ...values, [field]: value });
    // A field that shows a problem checks again as you type (Name), or clears (a server answer).
    if (shown[field]) setShown({ ...shown, [field]: field === "name" ? checkName(value) : null });
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending.current) return;
    setAlert(null);
    // The server's earlier answers stay under their fields until those are edited.
    const problems: Errors = { ...shown, name: checkName(values.name) };
    flushSync(() => setShown(problems)); // on screen before focus moves
    if (focusFirst(["name"], problems)) return;
    sending.current = true;
    setPending(true);
    try {
      await api.saveProfile(toProfile(values));
      router.replace(`/u/${me.username}?saved=1`);
      router.refresh(); // drops the browser's copies of pages read before the save (the old profile)
      return; // the page is leaving; the button stays busy
    } catch (error) {
      sending.current = false;
      setPending(false);
      const failure = readFailure(error);
      const field = failure.field && FIELD_OF[failure.field] ? FIELD_OF[failure.field] : failure.field;
      if (error instanceof ApiError && error.code === "validation_error" && FIELDS.includes(field as FieldId)) {
        const again: Errors = { [field as FieldId]: failure.message };
        flushSync(() => setShown(again));
        focusFirst(FIELDS, again);
        return;
      }
      setAttempt((n) => n + 1);
      setAlert(failure.message); // 401, 403, no answer: one message above the button
    }
  };

  return (
    // method="post": Enter before the page's script has loaded must not put the fields in the address.
    <form method="post" noValidate onSubmit={submit} aria-busy={pending || undefined}>
      <div className="mt-[24px] grid grid-cols-1 items-start gap-gc min-[68.75rem]:grid-cols-2">
        <Section id="about-title" title="About you">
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
              placeholder="e.g. Computer vision engineer"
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
                Shows an &quot;Open to work&quot; badge next to your name.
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
              placeholder="e.g. Techsphere"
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

      {/* The message above the button, as on the sign-up and login forms: beside it, a phone's width
          squeezes the button and wraps its label. */}
      <div className="mt-[24px] flex flex-col items-start gap-[12px]">
        <FormAlert key={attempt} message={alert} />
        <SubmitButton pending={pending} label="Save changes" pendingLabel="Saving..." className="w-auto px-[24px]" />
      </div>
    </form>
  );
}
