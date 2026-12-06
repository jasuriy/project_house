import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LogInForm } from "@/components/account/auth-forms";
import { AuthShell, SwitchLine } from "@/components/account/auth-shell";
import photo from "@/components/account/img/login.jpg";
import { safeNext, withNext } from "@/lib/next-path";
import { githubMessage, githubStart } from "@/lib/github";
import { fetchCatalog, getAccount } from "@/lib/server-api";

export const metadata: Metadata = { title: "Log in - Prostagram" };

// As /signup: the title is static, the part that reads the request streams in.
export default function LogInPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthShell title="Log in" photo={photo}>
      <Suspense fallback={null}>
        <LogIn searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function LogIn({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const next = safeNext(Array.isArray(params.next) ? params.next[0] : params.next);
  const [account, catalog] = await Promise.all([getAccount(), fetchCatalog()]);
  if (account.state === "in") redirect(next); // already logged in
  return (
    <>
      <SwitchLine question="New to Prostagram?" href={withNext("/signup", next)} label="Sign up" />
      <LogInForm next={next} github={catalog.github_sign_in ? githubStart(next) : null} notice={githubMessage(params.github)} />
    </>
  );
}
