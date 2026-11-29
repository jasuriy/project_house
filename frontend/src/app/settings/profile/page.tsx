import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountNav } from "@/components/account/account-nav";
import { EditProfileForm } from "@/components/profile/edit-profile-form";
import { BackLink } from "@/components/project/back-link";
import { SiteHeader } from "@/components/project/sections";
import { fetchCatalog, getAccount } from "@/lib/server-api";

export const metadata: Metadata = { title: "Edit profile - Prostagram" };

// Edit profile (author details Part B, design: docs/design/profile-details/edit.html). Reads the
// request, so the part that does sits inside a Suspense boundary; the header holds its place.
export default function EditProfilePage() {
  return (
    <div className="min-h-screen">
      <Suspense fallback={<SiteHeader />}>
        <EditProfile />
      </Suspense>
    </div>
  );
}

async function EditProfile() {
  const [account, catalog] = await Promise.all([getAccount(), fetchCatalog()]);
  if (account.state === "out") redirect("/login?next=%2Fsettings%2Fprofile");
  // "unknown" (the API could not say): unlike the upload page, this form cannot open empty, because
  // saving it would overwrite the person's details with blanks. The error page is the same one an
  // unreachable API gives every other page (fetchCatalog and fetchProfile throw too).
  if (account.state === "unknown") throw new Error("Could not read the account");
  const { me } = account;
  return (
    <>
      <SiteHeader
        account={
          <Suspense fallback={null}>
            <AccountNav />
          </Suspense>
        }
      />
      <main className="mx-auto max-w-[1920px] px-[16px] pb-[48px] pt-[16px] sm:px-[48px]">
        <BackLink fallback={`/u/${me.username}`} />
        <h1 className="text-title font-bold tracking-[-0.02em]">Edit profile</h1>
        <EditProfileForm me={me} limits={catalog.profile_limits} />
      </main>
    </>
  );
}
